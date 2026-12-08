"""Analytics, heatmap and AI endpoints. All are project-scoped via membership check."""
import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser, ViewerProject, require_project
from app.core.ratelimit import check_rate_limit
from app.models import EventDefinition, Funnel, Project
from app.services.ai import assistant, insights
from app.services.analytics import events as ev
from app.services.analytics import funnels as fn
from app.services.analytics import heatmaps as hm
from app.services.analytics import journeys as jr
from app.services.analytics import performance as perf
from app.services.analytics import retention as ret
from app.services.analytics import sessions as ss
from app.services.analytics import web
from app.services.analytics.common import QueryCtx, parse_filters, parse_range

router = APIRouter(tags=["analytics"])


def conversion_events(db, project: Project) -> list[str]:
    names = set(project.effective_settings().get("conversion_events") or [])
    names.update(d.name for d in db.scalars(select(EventDefinition).where(EventDefinition.project_id == project.id, EventDefinition.is_conversion)))
    return sorted(names)


def build_ctx(db, project: Project, date_from: date | None, date_to: date | None, filters: str | None) -> QueryCtx:
    start, end = parse_range(date_from, date_to)
    return QueryCtx(project.id, start, end, parse_filters(filters), conversion_events(db, project))


def get_ctx(
    project: ViewerProject,
    db: DB,
    date_from: date | None = None,
    date_to: date | None = None,
    filters: str | None = None,
) -> QueryCtx:
    return build_ctx(db, project, date_from, date_to, filters)


Ctx = Annotated[QueryCtx, Depends(get_ctx)]
DEVICES = ("desktop", "tablet", "mobile")


@router.get("/analytics/overview")
def overview(ctx: Ctx, compare: bool = True) -> dict:
    return web.overview(ctx, compare)


@router.get("/analytics/traffic")
def traffic(ctx: Ctx) -> dict:
    return web.traffic(ctx)


@router.get("/analytics/pages")
def pages(ctx: Ctx) -> dict:
    return web.pages(ctx)


@router.get("/analytics/engagement")
def engagement(ctx: Ctx) -> dict:
    return web.engagement(ctx)


@router.get("/analytics/events")
def events(ctx: Ctx, event: str | None = None) -> dict:
    return ev.event_detail(ctx, event) if event else ev.list_events(ctx)


@router.get("/analytics/sessions")
def sessions(
    ctx: Ctx,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    sort: str = "start",
    order: str = "desc",
    min_duration: float | None = None,
    max_duration: float | None = None,
    visited_path: str | None = None,
    min_clicks: int | None = None,
    has_rage: bool | None = None,
    has_dead: bool | None = None,
    has_errors: bool | None = None,
    event: str | None = None,
    has_replay: bool | None = None,
    visitor_id: str | None = None,
) -> dict:
    return ss.list_sessions(
        ctx, page=page, page_size=page_size, sort=sort, order=order, min_duration=min_duration, max_duration=max_duration,
        visited_path=visited_path, min_clicks=min_clicks, has_rage=has_rage, has_dead=has_dead, has_errors=has_errors,
        event=event, has_replay=has_replay, visitor_id=visitor_id,
    )


@router.get("/analytics/sessions/{session_id}")
def session_detail(session_id: str, project: ViewerProject) -> dict:
    return ss.session_detail(project.id, session_id)


@router.get("/analytics/replay/{session_id}")
def replay(session_id: str, project: ViewerProject) -> dict:
    return ss.replay(project.id, session_id)


class FunnelQuery(BaseModel):
    project_id: uuid.UUID
    steps: list[fn.FunnelStep] = Field(min_length=2, max_length=10)
    window_days: int = Field(default=7, ge=1, le=90)
    date_from: date | None = None
    date_to: date | None = None
    breakdown: str | None = None
    identity: str = "visitor"
    filters: str | None = None
    compare: bool = False


@router.post("/analytics/funnels")
def funnel_adhoc(body: FunnelQuery, user: CurrentUser, db: DB) -> dict:
    project = require_project(db, user, body.project_id)
    ctx = build_ctx(db, project, body.date_from, body.date_to, body.filters)
    return fn.compute_funnel(ctx, body.steps, body.window_days, body.breakdown, body.identity, body.compare)


@router.get("/analytics/funnels")
def funnel_saved(ctx: Ctx, db: DB, funnel_id: uuid.UUID, breakdown: str | None = None, identity: str = "visitor") -> dict:
    f = db.get(Funnel, funnel_id)
    if f is None or f.project_id != ctx.project_id:
        raise HTTPException(404, "Funnel not found")
    steps = [fn.FunnelStep(**s) for s in f.steps]
    return {"funnel": {"id": f.id, "name": f.name}, **fn.compute_funnel(ctx, steps, f.window_days, breakdown, identity, True)}


@router.get("/analytics/retention")
def retention(ctx: Ctx, interval: str = "day", identity: str = "visitor", periods: int = Query(8, ge=2, le=31)) -> dict:
    if identity not in ("visitor", "user"):
        raise HTTPException(422, "identity must be visitor|user")
    return ret.retention(ctx, interval, identity, periods)


@router.get("/analytics/journeys")
def journeys(ctx: Ctx, page: str | None = None, steps: int = Query(4, ge=2, le=5)) -> dict:
    return jr.journeys(ctx, page, steps)


@router.get("/analytics/performance")
def performance(ctx: Ctx) -> dict:
    return perf.performance(ctx)


def _device(device_type: str) -> str:
    if device_type not in DEVICES:
        raise HTTPException(422, "device_type must be desktop|tablet|mobile")
    return device_type


@router.get("/heatmaps/pages")
def heatmap_pages(ctx: Ctx) -> list:
    return hm.heatmap_pages(ctx)


@router.get("/heatmaps/clicks")
def heatmap_clicks(ctx: Ctx, path: str, device_type: str = "desktop") -> dict:
    return hm.clicks(ctx, path, _device(device_type))


@router.get("/heatmaps/scrolls")
def heatmap_scrolls(ctx: Ctx, path: str, device_type: str = "desktop") -> dict:
    return hm.scrolls(ctx, path, _device(device_type))


@router.get("/heatmaps/movement")
def heatmap_movement(ctx: Ctx, path: str, device_type: str = "desktop") -> dict:
    return hm.movement(ctx, path, _device(device_type))


@router.get("/heatmaps/snapshot")
def heatmap_snapshot(ctx: Ctx, path: str, device_type: str = "desktop") -> dict:
    return hm.snapshot(ctx, path, _device(device_type))


class AskIn(BaseModel):
    project_id: uuid.UUID
    question: str = Field(min_length=3, max_length=1000)
    date_from: date | None = None
    date_to: date | None = None
    filters: str | None = None


@router.post("/ai/ask", tags=["ai"])
def ai_ask(body: AskIn, user: CurrentUser, db: DB) -> dict:
    project = require_project(db, user, body.project_id)
    check_rate_limit(f"ai:{user.id}", 30)
    ctx = build_ctx(db, project, body.date_from, body.date_to, body.filters)
    return assistant.ask(ctx, body.question, project.domain or project.name)


@router.get("/ai/insights", tags=["ai"])
def ai_insights(ctx: Ctx) -> dict:
    return insights.generate(ctx)
