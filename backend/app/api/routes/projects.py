import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select

from app.api.deps import DB, CurrentUser, membership_for, require_org_role, require_project
from app.core.config import get_settings
from app.core.security import new_public_key
from app.db.clickhouse import query_one
from app.models import (
    DEFAULT_PROJECT_SETTINGS,
    Dashboard,
    DataDeletionRequest,
    EventDefinition,
    Funnel,
    Membership,
    Project,
)
from app.services.analytics.common import iso
from app.services.analytics.funnels import FunnelStep
from app.services.ingest import invalidate_project_cache

router = APIRouter(prefix="/projects", tags=["projects"])


class SettingsPatch(BaseModel):
    replay_enabled: bool | None = None
    replay_sample_rate: float | None = Field(default=None, ge=0, le=1)
    sample_rate: float | None = Field(default=None, ge=0, le=1)
    capture_clicks: bool | None = None
    capture_scroll: bool | None = None
    capture_mousemove: bool | None = None
    capture_errors: bool | None = None
    capture_performance: bool | None = None
    mask_all_inputs: bool | None = None
    mask_all_text: bool | None = None
    mask_selectors: list[str] | None = None
    block_selectors: list[str] | None = None
    allowed_domains: list[str] | None = None
    conversion_events: list[str] | None = None
    retention_days: int | None = Field(default=None, ge=1, le=1095)
    respect_dnt: bool | None = None
    require_consent: bool | None = None

    @field_validator("mask_selectors", "block_selectors", "allowed_domains", "conversion_events")
    @classmethod
    def _clean_list(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        return [s.strip()[:300] for s in v if s and s.strip()][:100]


class ProjectIn(BaseModel):
    organization_id: uuid.UUID
    name: str = Field(min_length=1, max_length=200)
    domain: str = Field(default="", max_length=253)


class ProjectPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    domain: str | None = Field(default=None, max_length=253)
    settings: SettingsPatch | None = None


def snippet(p: Project) -> tuple[str, str]:
    api = get_settings().public_api_url.rstrip("/")
    script = f'<script async src="{api}/tracker.js" data-project-id="{p.public_key}" data-api-host="{api}"></script>'
    npm = (
        "npm install @insightflow/tracker\n\n"
        'import InsightFlow from "@insightflow/tracker";\n\n'
        f'InsightFlow.init({{\n  projectId: "{p.public_key}",\n  apiHost: "{api}",\n'
        "  capturePageViews: true,\n  captureClicks: true,\n  captureScrolls: true,\n  captureSessions: true,\n});"
    )
    return script, npm


def project_out(p: Project) -> dict[str, Any]:
    s, n = snippet(p)
    return {
        "id": p.id, "organization_id": p.organization_id, "name": p.name, "domain": p.domain,
        "public_key": p.public_key, "created_at": p.created_at, "settings": p.effective_settings(),
        "snippet": s, "npm_snippet": n,
    }


def _domain(d: str) -> str:
    d = d.strip().lower()
    for prefix in ("https://", "http://"):
        if d.startswith(prefix):
            d = d[len(prefix):]
    return d.split("/")[0]


@router.get("")
def list_projects(user: CurrentUser, db: DB, organization_id: uuid.UUID | None = None) -> list[dict]:
    q = select(Project).join(Membership, Membership.organization_id == Project.organization_id).where(Membership.user_id == user.id)
    if organization_id:
        q = q.where(Project.organization_id == organization_id)
    return [project_out(p) for p in db.scalars(q.order_by(Project.created_at))]


@router.post("", status_code=201)
def create_project(body: ProjectIn, user: CurrentUser, db: DB) -> dict:
    require_org_role(db, user, body.organization_id, "admin")
    p = Project(
        organization_id=body.organization_id, name=body.name.strip(), domain=_domain(body.domain),
        public_key=new_public_key(), settings=dict(DEFAULT_PROJECT_SETTINGS),
    )
    db.add(p)
    db.commit()
    return project_out(p)


@router.get("/{project_id}")
def get_project(project_id: uuid.UUID, user: CurrentUser, db: DB) -> dict:
    return project_out(require_project(db, user, project_id))


@router.patch("/{project_id}")
def update_project(project_id: uuid.UUID, body: ProjectPatch, user: CurrentUser, db: DB) -> dict:
    p = require_project(db, user, project_id, "admin")
    if body.name is not None:
        p.name = body.name.strip()
    if body.domain is not None:
        p.domain = _domain(body.domain)
    if body.settings is not None:
        merged = p.effective_settings()
        merged.update(body.settings.model_dump(exclude_none=True))
        p.settings = merged
    db.commit()
    invalidate_project_cache()
    return project_out(p)


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    p = require_project(db, user, project_id, "admin")
    from app.services.deletion import execute_deletion

    execute_deletion(p.id)
    db.delete(p)
    db.commit()
    invalidate_project_cache()
    return Response(status_code=204)


@router.post("/{project_id}/tracking-key")
def rotate_key(project_id: uuid.UUID, user: CurrentUser, db: DB) -> dict:
    p = require_project(db, user, project_id, "admin")
    p.public_key = new_public_key()
    db.commit()
    invalidate_project_cache()
    return project_out(p)


@router.get("/{project_id}/install-status")
def install_status(project_id: uuid.UUID, user: CurrentUser, db: DB) -> dict:
    p = require_project(db, user, project_id)
    r = query_one(
        "SELECT count() AS n, max(timestamp) AS last, argMax(url, timestamp) AS url FROM events WHERE project_id = {pid:UUID}",
        {"pid": p.id},
    )
    n = int(r.get("n") or 0)
    return {"installed": n > 0, "events_received": n, "last_event_at": iso(r.get("last")) if n else None, "last_url": r.get("url") if n else None}


class DeleteDataIn(BaseModel):
    visitor_id: str | None = None
    user_id: str | None = None


@router.post("/{project_id}/data/delete")
def delete_data(project_id: uuid.UUID, body: DeleteDataIn, user: CurrentUser, db: DB) -> dict:
    p = require_project(db, user, project_id, "admin")
    req = DataDeletionRequest(project_id=p.id, visitor_id=body.visitor_id, user_id=body.user_id, requested_by=user.id)
    db.add(req)
    db.commit()
    # Execute now; the worker also sweeps any requests left in "scheduled" state.
    from app.services.deletion import execute_deletion

    try:
        execute_deletion(p.id, body.visitor_id, body.user_id)
        req.status = "completed"
        req.completed_at = datetime.now()
        db.commit()
    except Exception:  # noqa: BLE001
        pass
    return {"status": req.status, "id": req.id}


# ------------------------------------------------------------ event definitions


class EventDefIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    display_name: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    is_conversion: bool = False


def _def_out(d: EventDefinition) -> dict:
    return {"id": d.id, "name": d.name, "display_name": d.display_name, "description": d.description,
            "is_conversion": d.is_conversion, "created_at": d.created_at}


@router.get("/{project_id}/event-definitions")
def list_defs(project_id: uuid.UUID, user: CurrentUser, db: DB) -> list[dict]:
    require_project(db, user, project_id)
    return [_def_out(d) for d in db.scalars(select(EventDefinition).where(EventDefinition.project_id == project_id).order_by(EventDefinition.name))]


@router.post("/{project_id}/event-definitions", status_code=201)
def upsert_def(project_id: uuid.UUID, body: EventDefIn, user: CurrentUser, db: DB) -> dict:
    require_project(db, user, project_id, "member")
    d = db.scalar(select(EventDefinition).where(EventDefinition.project_id == project_id, EventDefinition.name == body.name))
    if d is None:
        d = EventDefinition(project_id=project_id, name=body.name)
        db.add(d)
    d.display_name, d.description, d.is_conversion = body.display_name, body.description, body.is_conversion
    db.commit()
    return _def_out(d)


@router.delete("/{project_id}/event-definitions/{def_id}", status_code=204)
def delete_def(project_id: uuid.UUID, def_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    require_project(db, user, project_id, "member")
    d = db.get(EventDefinition, def_id)
    if d is None or d.project_id != project_id:
        raise HTTPException(404, "Event definition not found")
    db.delete(d)
    db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------ funnels


class FunnelIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    steps: list[FunnelStep] = Field(min_length=2, max_length=10)
    window_days: int = Field(default=7, ge=1, le=90)


def _funnel_out(f: Funnel) -> dict:
    return {"id": f.id, "name": f.name, "steps": f.steps, "window_days": f.window_days, "created_at": f.created_at, "updated_at": f.updated_at}


@router.get("/{project_id}/funnels")
def list_funnels(project_id: uuid.UUID, user: CurrentUser, db: DB) -> list[dict]:
    require_project(db, user, project_id)
    return [_funnel_out(f) for f in db.scalars(select(Funnel).where(Funnel.project_id == project_id).order_by(Funnel.created_at))]


@router.post("/{project_id}/funnels", status_code=201)
def create_funnel(project_id: uuid.UUID, body: FunnelIn, user: CurrentUser, db: DB) -> dict:
    require_project(db, user, project_id, "member")
    f = Funnel(project_id=project_id, name=body.name, steps=[s.model_dump(exclude_none=True) for s in body.steps], window_days=body.window_days, created_by=user.id)
    db.add(f)
    db.commit()
    return _funnel_out(f)


def _get_funnel(db, project_id: uuid.UUID, funnel_id: uuid.UUID) -> Funnel:
    f = db.get(Funnel, funnel_id)
    if f is None or f.project_id != project_id:
        raise HTTPException(404, "Funnel not found")
    return f


@router.get("/{project_id}/funnels/{funnel_id}")
def get_funnel(project_id: uuid.UUID, funnel_id: uuid.UUID, user: CurrentUser, db: DB) -> dict:
    require_project(db, user, project_id)
    return _funnel_out(_get_funnel(db, project_id, funnel_id))


@router.put("/{project_id}/funnels/{funnel_id}")
def update_funnel(project_id: uuid.UUID, funnel_id: uuid.UUID, body: FunnelIn, user: CurrentUser, db: DB) -> dict:
    require_project(db, user, project_id, "member")
    f = _get_funnel(db, project_id, funnel_id)
    f.name, f.steps, f.window_days = body.name, [s.model_dump(exclude_none=True) for s in body.steps], body.window_days
    db.commit()
    return _funnel_out(f)


@router.delete("/{project_id}/funnels/{funnel_id}", status_code=204)
def delete_funnel(project_id: uuid.UUID, funnel_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    require_project(db, user, project_id, "member")
    db.delete(_get_funnel(db, project_id, funnel_id))
    db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------ dashboards

WIDGET_TYPES = {"metric", "timeseries", "breakdown", "funnel", "retention", "events"}


class WidgetIn(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex[:12], max_length=64)
    type: str
    title: str = Field(max_length=200)
    config: dict[str, Any] = Field(default_factory=dict)

    @field_validator("type")
    @classmethod
    def _type(cls, v: str) -> str:
        if v not in WIDGET_TYPES:
            raise ValueError(f"type must be one of {sorted(WIDGET_TYPES)}")
        return v


class DashboardIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    widgets: list[WidgetIn] = Field(default_factory=list, max_length=40)


def _dash_out(d: Dashboard) -> dict:
    return {"id": d.id, "name": d.name, "widgets": d.widgets, "created_at": d.created_at, "updated_at": d.updated_at}


@router.get("/{project_id}/dashboards")
def list_dashboards(project_id: uuid.UUID, user: CurrentUser, db: DB) -> list[dict]:
    require_project(db, user, project_id)
    return [_dash_out(d) for d in db.scalars(select(Dashboard).where(Dashboard.project_id == project_id).order_by(Dashboard.created_at))]


@router.post("/{project_id}/dashboards", status_code=201)
def create_dashboard(project_id: uuid.UUID, body: DashboardIn, user: CurrentUser, db: DB) -> dict:
    require_project(db, user, project_id, "member")
    d = Dashboard(project_id=project_id, name=body.name, widgets=[w.model_dump() for w in body.widgets], created_by=user.id)
    db.add(d)
    db.commit()
    return _dash_out(d)


def _get_dash(db, project_id: uuid.UUID, dashboard_id: uuid.UUID) -> Dashboard:
    d = db.get(Dashboard, dashboard_id)
    if d is None or d.project_id != project_id:
        raise HTTPException(404, "Dashboard not found")
    return d


@router.get("/{project_id}/dashboards/{dashboard_id}")
def get_dashboard(project_id: uuid.UUID, dashboard_id: uuid.UUID, user: CurrentUser, db: DB) -> dict:
    require_project(db, user, project_id)
    return _dash_out(_get_dash(db, project_id, dashboard_id))


@router.put("/{project_id}/dashboards/{dashboard_id}")
def update_dashboard(project_id: uuid.UUID, dashboard_id: uuid.UUID, body: DashboardIn, user: CurrentUser, db: DB) -> dict:
    require_project(db, user, project_id, "member")
    d = _get_dash(db, project_id, dashboard_id)
    d.name, d.widgets = body.name, [w.model_dump() for w in body.widgets]
    db.commit()
    return _dash_out(d)


@router.delete("/{project_id}/dashboards/{dashboard_id}", status_code=204)
def delete_dashboard(project_id: uuid.UUID, dashboard_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    require_project(db, user, project_id, "member")
    db.delete(_get_dash(db, project_id, dashboard_id))
    db.commit()
    return Response(status_code=204)


__all__ = ["router", "membership_for"]
