import uuid
from datetime import datetime

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from app.api.deps import DB, CurrentUser, require_org_role
from app.api.routes.auth import create_org_for
from app.db.redis import get_redis
from app.models import ROLES, Invitation, Membership, Organization, Subscription, User, role_rank
from app.services.ingest import month_key

router = APIRouter(prefix="/organizations", tags=["organizations"])


class OrgIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class MemberIn(BaseModel):
    email: EmailStr
    role: str = "member"


class RoleIn(BaseModel):
    role: str


def _check_role(role: str) -> None:
    if role not in ROLES:
        raise HTTPException(422, f"role must be one of {list(ROLES)}")


def _subscription(db, org_id: uuid.UUID) -> dict:
    sub = db.scalar(select(Subscription).where(Subscription.organization_id == org_id))
    try:
        used = int(get_redis().get(month_key(str(org_id))) or 0)
    except Exception:  # noqa: BLE001
        used = None
    if sub is None:
        return {"plan": "free", "status": "active", "monthly_event_quota": 1_000_000, "events_this_month": used,
                "billing_provider": None, "current_period_end": None}
    return {
        "plan": sub.plan, "status": sub.status, "monthly_event_quota": sub.monthly_event_quota, "events_this_month": used,
        "billing_provider": sub.billing_provider, "current_period_end": sub.current_period_end,
    }


@router.get("")
def list_orgs(user: CurrentUser, db: DB) -> list[dict]:
    rows = db.execute(
        select(Organization, Membership.role).join(Membership).where(Membership.user_id == user.id).order_by(Organization.created_at)
    ).all()
    return [{"id": o.id, "name": o.name, "role": r, "created_at": o.created_at} for o, r in rows]


@router.post("", status_code=201)
def create_org(body: OrgIn, user: CurrentUser, db: DB) -> dict:
    org = create_org_for(db, user, body.name.strip())
    db.commit()
    return {"id": org.id, "name": org.name, "role": "owner", "created_at": org.created_at}


@router.get("/{org_id}")
def get_org(org_id: uuid.UUID, user: CurrentUser, db: DB) -> dict:
    m = require_org_role(db, user, org_id)
    org = db.get(Organization, org_id)
    members = db.execute(
        select(User, Membership.role).join(Membership, Membership.user_id == User.id).where(Membership.organization_id == org_id).order_by(User.email)
    ).all()
    invites = db.scalars(select(Invitation).where(Invitation.organization_id == org_id))
    return {
        "id": org.id, "name": org.name, "role": m.role, "created_at": org.created_at,
        "members": [{"user_id": u.id, "email": u.email, "name": u.name, "role": r} for u, r in members],
        "invitations": [{"id": i.id, "email": i.email, "role": i.role, "created_at": i.created_at} for i in invites],
        "subscription": _subscription(db, org_id),
    }


@router.patch("/{org_id}")
def rename_org(org_id: uuid.UUID, body: OrgIn, user: CurrentUser, db: DB) -> dict:
    require_org_role(db, user, org_id, "admin")
    org = db.get(Organization, org_id)
    org.name = body.name.strip()
    db.commit()
    return {"id": org.id, "name": org.name}


@router.post("/{org_id}/members", status_code=201)
def add_member(org_id: uuid.UUID, body: MemberIn, user: CurrentUser, db: DB) -> dict:
    me = require_org_role(db, user, org_id, "admin")
    _check_role(body.role)
    if role_rank(body.role) > role_rank(me.role):
        raise HTTPException(403, "Cannot grant a role higher than your own")
    email = body.email.lower()
    target = db.scalar(select(User).where(User.email == email))
    if target:
        if db.scalar(select(Membership).where(Membership.user_id == target.id, Membership.organization_id == org_id)):
            raise HTTPException(409, "User is already a member")
        db.add(Membership(user_id=target.id, organization_id=org_id, role=body.role))
        db.commit()
        return {"status": "added"}
    existing = db.scalar(select(Invitation).where(Invitation.email == email, Invitation.organization_id == org_id))
    if existing:
        existing.role = body.role
    else:
        db.add(Invitation(email=email, organization_id=org_id, role=body.role, invited_by=user.id))
    db.commit()
    # Email delivery requires an email provider (not configured); the invite is accepted on registration.
    return {"status": "invited"}


def _owner_count(db, org_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(Membership).where(Membership.organization_id == org_id, Membership.role == "owner")) or 0


@router.patch("/{org_id}/members/{user_id}")
def change_role(org_id: uuid.UUID, user_id: uuid.UUID, body: RoleIn, user: CurrentUser, db: DB) -> dict:
    me = require_org_role(db, user, org_id, "admin")
    _check_role(body.role)
    m = db.scalar(select(Membership).where(Membership.user_id == user_id, Membership.organization_id == org_id))
    if m is None:
        raise HTTPException(404, "Member not found")
    if role_rank(body.role) > role_rank(me.role) or role_rank(m.role) > role_rank(me.role):
        raise HTTPException(403, "Insufficient role")
    if m.role == "owner" and body.role != "owner" and _owner_count(db, org_id) <= 1:
        raise HTTPException(400, "An organization needs at least one owner")
    m.role = body.role
    db.commit()
    return {"user_id": user_id, "role": m.role}


@router.delete("/{org_id}/members/{user_id}", status_code=204)
def remove_member(org_id: uuid.UUID, user_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    me = require_org_role(db, user, org_id, "admin") if user_id != user.id else require_org_role(db, user, org_id)
    m = db.scalar(select(Membership).where(Membership.user_id == user_id, Membership.organization_id == org_id))
    if m is None:
        raise HTTPException(404, "Member not found")
    if role_rank(m.role) > role_rank(me.role):
        raise HTTPException(403, "Insufficient role")
    if m.role == "owner" and _owner_count(db, org_id) <= 1:
        raise HTTPException(400, "Cannot remove the last owner")
    db.delete(m)
    db.commit()
    return Response(status_code=204)


@router.delete("/{org_id}/invitations/{invitation_id}", status_code=204)
def cancel_invite(org_id: uuid.UUID, invitation_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    require_org_role(db, user, org_id, "admin")
    inv = db.get(Invitation, invitation_id)
    if inv is None or inv.organization_id != org_id:
        raise HTTPException(404, "Invitation not found")
    db.delete(inv)
    db.commit()
    return Response(status_code=204)
