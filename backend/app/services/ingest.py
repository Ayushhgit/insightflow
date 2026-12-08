"""Event ingestion: validate → authenticate project key → enrich → dedupe → enqueue (Redis Stream).

The worker (app/workers/ingest_worker.py) drains the stream into ClickHouse in batches.
If Redis is unavailable, rows are written to ClickHouse synchronously so no data is lost.
"""
from __future__ import annotations

import json
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select

from app.core.config import get_settings
from app.db.clickhouse import EVENT_COLUMNS, HEATMAP_COLUMNS, get_ch
from app.db.postgres import SessionLocal
from app.db.redis import get_redis
from app.models import Project, Subscription
from app.services.enrichment import (
    classify_channel,
    domain_of,
    parse_page_url,
    parse_user_agent,
    resolve_country,
)

log = logging.getLogger(__name__)

MAX_FUTURE_MS = 10 * 60 * 1000
MAX_PAST_MS = 3 * 24 * 3600 * 1000
MAX_PROPS_BYTES = 16 * 1024
MAX_MOVE_POINTS = 400


class TrackedEvent(BaseModel):
    uuid: str = Field(min_length=8, max_length=64)
    event: str = Field(min_length=1, max_length=200)
    timestamp: int
    visitor_id: str = Field(min_length=1, max_length=100)
    session_id: str = Field(min_length=1, max_length=100)
    pageview_id: str | None = Field(default=None, max_length=100)
    user_id: str | None = Field(default=None, max_length=200)
    url: str = Field(default="", max_length=4096)
    referrer: str | None = Field(default=None, max_length=4096)
    title: str | None = Field(default=None, max_length=1000)
    screen_w: int | None = None
    screen_h: int | None = None
    viewport_w: int | None = None
    viewport_h: int | None = None
    doc_w: int | None = None
    doc_h: int | None = None
    lang: str | None = Field(default=None, max_length=35)
    tz: str | None = Field(default=None, max_length=64)
    is_new_visitor: bool | None = None
    props: dict[str, Any] | None = None


# ---------------------------------------------------------------- project key resolution

_project_cache: dict[str, tuple[float, dict[str, Any] | None]] = {}
PROJECT_CACHE_TTL = 30.0


def resolve_project(public_key: str) -> dict[str, Any] | None:
    now = time.monotonic()
    hit = _project_cache.get(public_key)
    if hit and hit[0] > now:
        return hit[1]
    with SessionLocal() as db:
        p = db.scalar(select(Project).where(Project.public_key == public_key))
        info = None
        if p is not None:
            sub = db.scalar(select(Subscription).where(Subscription.organization_id == p.organization_id))
            info = {
                "id": str(p.id),
                "organization_id": str(p.organization_id),
                "domain": p.domain,
                "settings": p.effective_settings(),
                "quota": sub.monthly_event_quota if sub else 1_000_000,
            }
    _project_cache[public_key] = (now + PROJECT_CACHE_TTL, info)
    return info


def invalidate_project_cache() -> None:
    _project_cache.clear()


# ---------------------------------------------------------------- helpers


def _num(v: Any, lo: int = 0, hi: int = 1_000_000) -> int:
    try:
        n = int(float(v))
    except (TypeError, ValueError):
        return 0
    return max(lo, min(hi, n))


def _float01(v: Any) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0.0
    return max(0.0, min(1.0, f))


def _host_allowed(host: str, settings: dict[str, Any], domain: str) -> bool:
    allowed = [d.lower().lstrip(".") for d in settings.get("allowed_domains") or [] if d]
    if not allowed:
        return True
    host = host.lower()
    if host in ("localhost", "127.0.0.1"):
        return "localhost" in allowed
    return any(host == d or host.endswith("." + d) for d in allowed)


def month_key(org_id: str) -> str:
    return f"quota:{org_id}:{datetime.now(timezone.utc):%Y%m}"


def build_rows(
    project: dict[str, Any], events: list[TrackedEvent], user_agent: str, headers: dict[str, str]
) -> tuple[list[list[Any]], list[list[Any]]]:
    """Normalize validated events into ClickHouse rows (events, heatmap_points)."""
    ua = parse_user_agent(user_agent)
    if ua.is_bot:
        return [], []
    now_ms = int(time.time() * 1000)
    event_rows: list[list[Any]] = []
    heat_rows: list[list[Any]] = []
    pid = uuid.UUID(project["id"])
    for ev in events:
        ts_ms = ev.timestamp
        if ts_ms > now_ms + MAX_FUTURE_MS or ts_ms < now_ms - MAX_PAST_MS:
            ts_ms = now_ms  # clock-skewed client: trust server receive time
        ts = datetime.fromtimestamp(ts_ms / 1000, tz=timezone.utc)
        url_info = parse_page_url(ev.url)
        if not _host_allowed(url_info.host, project["settings"], project["domain"]):
            continue
        ref = ev.referrer or ""
        ref_domain = domain_of(ref)
        channel = classify_channel(ref_domain, url_info.host, url_info)
        props = dict(ev.props or {})
        country = resolve_country(headers, ev.tz)
        x = y = 0
        ex = ey = 0.0
        selector = element_text = ""
        engaged_ms = scroll_pct = 0

        if ev.event in ("$click", "$rageclick", "$deadclick"):
            x, y = _num(props.pop("x", 0), -100_000, 1_000_000), _num(props.pop("y", 0), -100_000, 1_000_000)
            ex, ey = _float01(props.pop("ex", 0)), _float01(props.pop("ey", 0))
            selector = str(props.pop("selector", ""))[:500]
            element_text = str(props.pop("text", ""))[:200]
        if ev.event in ("$pageleave", "$engagement"):
            engaged_ms = _num(props.get("engaged_ms", 0), 0, 3_600_000)
            scroll_pct = _num(props.get("scroll_pct", 0), 0, 100)

        common_heat = [pid, ts, ev.session_id, ev.visitor_id, url_info.path, ua.device_type]
        if ev.event == "$click":
            heat_rows.append(common_heat + ["click", x, y, _num(ev.doc_w), _num(ev.doc_h), _num(ev.viewport_w), selector, ex, ey])
        if ev.event == "$mousemove":
            pts = props.get("points") or []
            for p in pts[:MAX_MOVE_POINTS]:
                if isinstance(p, (list, tuple)) and len(p) >= 2:
                    heat_rows.append(
                        common_heat + ["move", _num(p[0], -100_000), _num(p[1], -100_000), _num(ev.doc_w), _num(ev.doc_h), _num(ev.viewport_w), "", 0.0, 0.0]
                    )
            continue  # movement samples are stored only as heatmap points

        props_json = json.dumps(props, separators=(",", ":"), default=str)
        if len(props_json) > MAX_PROPS_BYTES:
            props_json = json.dumps({"_truncated": True})
        try:
            event_uuid = uuid.UUID(ev.uuid)
        except ValueError:
            event_uuid = uuid.uuid5(uuid.NAMESPACE_URL, ev.uuid)
        event_rows.append([
            event_uuid, pid, ev.event[:200], ts, ev.visitor_id, ev.session_id, ev.pageview_id or "", ev.user_id or "",
            ev.url[:4096], url_info.path, url_info.host, (ev.title or "")[:500], ref[:2048], ref_domain, channel,
            url_info.utm_source, url_info.utm_medium, url_info.utm_campaign, url_info.utm_term, url_info.utm_content,
            country, ua.device_type, ua.browser, ua.browser_version, ua.os, ua.os_version,
            _num(ev.screen_w, 0, 20000), _num(ev.screen_h, 0, 20000), _num(ev.viewport_w, 0, 20000), _num(ev.viewport_h, 0, 20000),
            _num(ev.doc_w, 0, 100_000), _num(ev.doc_h, 0, 1_000_000), 1 if ev.is_new_visitor else 0,
            engaged_ms, scroll_pct, x, y, selector, element_text, ex, ey, (ev.lang or "")[:35], props_json,
        ])
    return event_rows, heat_rows


def _serialize_row(row: list[Any]) -> list[Any]:
    out = []
    for v in row:
        if isinstance(v, uuid.UUID):
            out.append(str(v))
        elif isinstance(v, datetime):
            out.append(v.timestamp())
        else:
            out.append(v)
    return out


def deserialize_event_row(row: list[Any]) -> list[Any]:
    row = list(row)
    row[0] = uuid.UUID(row[0])
    row[1] = uuid.UUID(row[1])
    row[3] = datetime.fromtimestamp(row[3], tz=timezone.utc)
    return row


def deserialize_heat_row(row: list[Any]) -> list[Any]:
    row = list(row)
    row[0] = uuid.UUID(row[0])
    row[1] = datetime.fromtimestamp(row[1], tz=timezone.utc)
    return row


def insert_rows(event_rows: list[list[Any]], heat_rows: list[list[Any]]) -> None:
    ch = get_ch()
    if event_rows:
        ch.insert("events", event_rows, column_names=EVENT_COLUMNS)
    if heat_rows:
        ch.insert("heatmap_points", heat_rows, column_names=HEATMAP_COLUMNS)


class IngestResult(BaseModel):
    accepted: int
    rejected: int
    reason: str | None = None


def ingest_events(
    public_key: str, raw_events: list[Any], user_agent: str, headers: dict[str, str]
) -> IngestResult:
    s = get_settings()
    project = resolve_project(public_key)
    if project is None:
        raise PermissionError("unknown project key")
    raw_events = raw_events[: s.max_events_per_batch]
    valid: list[TrackedEvent] = []
    rejected = 0
    for raw in raw_events:
        try:
            valid.append(TrackedEvent.model_validate(raw))
        except ValidationError:
            rejected += 1
    if not valid:
        return IngestResult(accepted=0, rejected=rejected)

    r = None
    try:
        r = get_redis()
        # Deduplicate client retries by event uuid (24h window). ReplacingMergeTree dedupes again on merge.
        pipe = r.pipeline()
        for ev in valid:
            pipe.set(f"dd:{project['id']}:{ev.uuid}", 1, nx=True, ex=86400)
        fresh = pipe.execute()
        valid = [ev for ev, ok in zip(valid, fresh) if ok]
        used = int(r.incrby(month_key(project["organization_id"]), len(valid)))
        r.expire(month_key(project["organization_id"]), 40 * 86400)
        if used > project["quota"]:
            return IngestResult(accepted=0, rejected=len(valid) + rejected, reason="monthly event quota exceeded")
    except Exception:  # noqa: BLE001
        log.warning("redis unavailable during ingest; skipping dedupe/quota")
        r = None

    event_rows, heat_rows = build_rows(project, valid, user_agent, headers)
    if not event_rows and not heat_rows:
        return IngestResult(accepted=0, rejected=rejected + len(valid))

    payload = json.dumps(
        {"e": [_serialize_row(x) for x in event_rows], "h": [_serialize_row(x) for x in heat_rows]},
        separators=(",", ":"),
        default=str,
    )
    if r is not None:
        try:
            r.xadd(s.ingest_stream, {"p": payload}, maxlen=1_000_000, approximate=True)
            return IngestResult(accepted=len(valid), rejected=rejected)
        except Exception:  # noqa: BLE001
            log.warning("stream enqueue failed; writing synchronously")
    insert_rows(event_rows, heat_rows)
    return IngestResult(accepted=len(valid), rejected=rejected)
