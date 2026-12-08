import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser, client_ip
from app.core.config import get_settings
from app.core.ratelimit import check_rate_limit
from app.core.security import (
    create_access_token,
    hash_password,
    hash_token,
    new_refresh_token,
    verify_password,
)
from app.models import ApiKey, Invitation, Membership, Organization, RefreshToken, Subscription, User

router = APIRouter(prefix="/auth", tags=["auth"])


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=200)
    name: str = Field(min_length=1, max_length=200)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class RefreshIn(BaseModel):
    refresh_token: str


class UserOut(BaseModel):
    id: uuid.UUID
    email: str
    name: str
    created_at: datetime


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


def user_out(u: User) -> UserOut:
    return UserOut(id=u.id, email=u.email, name=u.name, created_at=u.created_at)


def issue_tokens(db, user: User) -> TokenPair:
    access, expires_in = create_access_token(user.id)
    refresh = new_refresh_token()
    db.add(RefreshToken(
        user_id=user.id, token_hash=hash_token(refresh),
        expires_at=datetime.now(timezone.utc) + timedelta(days=get_settings().refresh_token_days),
    ))
    db.commit()
    return TokenPair(access_token=access, refresh_token=refresh, expires_in=expires_in, user=user_out(user))


def create_org_for(db, user: User, name: str, role: str = "owner") -> Organization:
    org = Organization(name=name)
    db.add(org)
    db.flush()
    db.add(Membership(user_id=user.id, organization_id=org.id, role=role))
    db.add(Subscription(organization_id=org.id))
    return org


@router.post("/register", response_model=TokenPair, status_code=201)
def register(body: RegisterIn, db: DB, request: Request) -> TokenPair:
    check_rate_limit(f"auth:{client_ip(request)}", get_settings().rate_limit_auth_per_minute)
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(email=email, name=body.name.strip(), password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    invites = list(db.scalars(select(Invitation).where(Invitation.email == email)))
    for inv in invites:
        db.add(Membership(user_id=user.id, organization_id=inv.organization_id, role=inv.role))
        db.delete(inv)
    if not invites:
        create_org_for(db, user, f"{user.name}'s Org")
    db.commit()
    return issue_tokens(db, user)


@router.post("/login", response_model=TokenPair)
def login(body: LoginIn, db: DB, request: Request) -> TokenPair:
    check_rate_limit(f"auth:{client_ip(request)}", get_settings().rate_limit_auth_per_minute)
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user or not verify_password(body.password, user.password_hash) or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return issue_tokens(db, user)


@router.post("/refresh", response_model=TokenPair)
def refresh(body: RefreshIn, db: DB) -> TokenPair:
    rt = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(body.refresh_token)))
    now = datetime.now(timezone.utc)
    if rt is None or rt.revoked_at is not None or rt.expires_at < now:
        if rt is not None and rt.revoked_at is not None:
            # Reuse of a rotated token: revoke the whole family for safety.
            for t in db.scalars(select(RefreshToken).where(RefreshToken.user_id == rt.user_id, RefreshToken.revoked_at.is_(None))):
                t.revoked_at = now
            db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid refresh token")
    rt.revoked_at = now
    user = db.get(User, rt.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid refresh token")
    return issue_tokens(db, user)


@router.post("/logout", status_code=204)
def logout(body: RefreshIn, db: DB) -> Response:
    rt = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(body.refresh_token)))
    if rt and rt.revoked_at is None:
        rt.revoked_at = datetime.now(timezone.utc)
        db.commit()
    return Response(status_code=204)


@router.get("/me")
def me(user: CurrentUser, db: DB) -> dict:
    rows = db.execute(
        select(Organization, Membership.role).join(Membership).where(Membership.user_id == user.id).order_by(Organization.created_at)
    ).all()
    return {"user": user_out(user), "organizations": [{"id": o.id, "name": o.name, "role": r} for o, r in rows]}


class MePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    password: str | None = Field(default=None, min_length=8, max_length=200)
    current_password: str | None = None


@router.patch("/me", response_model=UserOut)
def update_me(body: MePatch, user: CurrentUser, db: DB) -> UserOut:
    if body.name:
        user.name = body.name.strip()
    if body.password:
        if not body.current_password or not verify_password(body.current_password, user.password_hash):
            raise HTTPException(400, "Current password is incorrect")
        user.password_hash = hash_password(body.password)
        for t in db.scalars(select(RefreshToken).where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))):
            t.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return user_out(user)


# ---- personal API keys (programmatic access to the analytics API)


class ApiKeyIn(BaseModel):
    label: str = Field(min_length=1, max_length=200)


@router.get("/api-keys")
def list_keys(user: CurrentUser, db: DB) -> list[dict]:
    keys = db.scalars(select(ApiKey).where(ApiKey.user_id == user.id, ApiKey.revoked_at.is_(None)).order_by(ApiKey.created_at))
    return [{"id": k.id, "label": k.label, "prefix": k.prefix, "created_at": k.created_at, "last_used_at": k.last_used_at} for k in keys]


@router.post("/api-keys", status_code=201)
def create_key(body: ApiKeyIn, user: CurrentUser, db: DB) -> dict:
    raw = "ifk_" + secrets.token_urlsafe(32)
    key = ApiKey(user_id=user.id, label=body.label, prefix=raw[:10], key_hash=hash_token(raw))
    db.add(key)
    db.commit()
    return {"id": key.id, "label": key.label, "prefix": key.prefix, "key": raw, "note": "Store this key now; it is not shown again."}


@router.delete("/api-keys/{key_id}", status_code=204)
def revoke_key(key_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    key = db.get(ApiKey, key_id)
    if key is None or key.user_id != user.id:
        raise HTTPException(404, "API key not found")
    key.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return Response(status_code=204)
