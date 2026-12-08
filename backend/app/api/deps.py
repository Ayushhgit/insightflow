import uuid
from datetime import datetime, timezone
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_access_token, hash_token
from app.db.postgres import get_db
from app.models import ApiKey, Membership, Project, User, role_rank

bearer = HTTPBearer(auto_error=False)

DB = Annotated[Session, Depends(get_db)]


def get_current_user(
    db: DB, creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> User:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", {"WWW-Authenticate": "Bearer"})
    token = creds.credentials
    user: User | None = None
    if token.startswith("ifk_"):
        key = db.scalar(select(ApiKey).where(ApiKey.key_hash == hash_token(token), ApiKey.revoked_at.is_(None)))
        if key:
            key.last_used_at = datetime.now(timezone.utc)
            db.commit()
            user = db.get(User, key.user_id)
    else:
        try:
            user = db.get(User, decode_access_token(token))
        except (jwt.InvalidTokenError, ValueError, KeyError):
            user = None
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token", {"WWW-Authenticate": "Bearer"})
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def membership_for(db: Session, user: User, org_id: uuid.UUID) -> Membership | None:
    return db.scalar(
        select(Membership).where(Membership.user_id == user.id, Membership.organization_id == org_id)
    )


def require_org_role(db: Session, user: User, org_id: uuid.UUID, min_role: str = "viewer") -> Membership:
    m = membership_for(db, user, org_id)
    # 404 rather than 403 for non-members so org existence is not leaked across tenants.
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Organization not found")
    if role_rank(m.role) < role_rank(min_role):
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"Requires {min_role} role")
    return m


def require_project(db: Session, user: User, project_id: uuid.UUID, min_role: str = "viewer") -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    m = membership_for(db, user, project.organization_id)
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    if role_rank(m.role) < role_rank(min_role):
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"Requires {min_role} role")
    return project


def project_viewer(project_id: uuid.UUID, db: DB, user: CurrentUser) -> Project:
    """Dependency for analytics endpoints: `project_id` query param + membership check."""
    return require_project(db, user, project_id, "viewer")


ViewerProject = Annotated[Project, Depends(project_viewer)]


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
