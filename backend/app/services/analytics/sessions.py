"""Session list (from session_summaries MV), session detail and replay assembly."""
from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import HTTPException

from app.db.blobstore import get_blobstore
from app.db.clickhouse import query_one, query_rows
from app.services.analytics.common import QueryCtx, iso

log = logging.getLogger(__name__)

SORTS = {"start": "s_start", "duration": "s_duration", "clicks": "s_clicks", "errors": "s_errors", "pageviews": "s_pageviews"}


def list_sessions(
    ctx: QueryCtx,
    *,
    page: int = 1,
    page_size: int = 25,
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
) -> dict[str, Any]:
    p = ctx.params()
    # Sessions touching the range and matching event-level filters (device, path, custom event...).
    inner = [ctx.where()]
    if visited_path:
        p["vpath"] = visited_path
        inner.append("session_id IN (SELECT session_id FROM events WHERE project_id = {pid:UUID} AND timestamp >= {start:DateTime64(3)} AND timestamp < {end:DateTime64(3)} AND event = '$pageview' AND positionCaseInsensitive(path, {vpath:String}) > 0)")
    if event:
        p["evname"] = event
        inner.append("session_id IN (SELECT session_id FROM events WHERE project_id = {pid:UUID} AND timestamp >= {start:DateTime64(3)} AND timestamp < {end:DateTime64(3)} AND event = {evname:String})")
    if visitor_id:
        p["vid"] = visitor_id
        inner.append("visitor_id = {vid:String}")
    having = ["1"]
    if min_duration is not None:
        p["mind"] = float(min_duration)
        having.append("s_duration >= {mind:Float64}")
    if max_duration is not None:
        p["maxd"] = float(max_duration)
        having.append("s_duration <= {maxd:Float64}")
    if min_clicks is not None:
        p["minc"] = int(min_clicks)
        having.append("s_clicks >= {minc:UInt32}")
    if has_rage is not None:
        having.append("s_rage > 0" if has_rage else "s_rage = 0")
    if has_dead is not None:
        having.append("s_dead > 0" if has_dead else "s_dead = 0")
    if has_errors is not None:
        having.append("s_errors > 0" if has_errors else "s_errors = 0")
    if has_replay is not None:
        having.append("s_has_replay = 1" if has_replay else "s_has_replay = 0")

    base = f"""
        SELECT
            session_id,
            any(visitor_id) AS s_visitor,
            max(user_id) AS s_user,
            min(start_ts) AS s_start,
            max(end_ts) AS s_end,
            dateDiff('millisecond', s_start, s_end) / 1000 AS s_duration,
            argMinMerge(entry_url) AS s_entry_url,
            argMaxMerge(exit_url) AS s_exit_url,
            argMinMerge(entry_path) AS s_entry_path,
            argMaxMerge(exit_path) AS s_exit_path,
            argMinMerge(channel) AS s_channel,
            argMinMerge(referrer_domain) AS s_referrer,
            any(country) AS s_country, any(device_type) AS s_device, any(browser) AS s_browser, any(os) AS s_os,
            sum(pageviews) AS s_pageviews, sum(events) AS s_events, sum(clicks) AS s_clicks,
            sum(rage_clicks) AS s_rage, sum(dead_clicks) AS s_dead, sum(errors) AS s_errors,
            sum(engaged_ms) AS s_engaged, max(is_new) AS s_is_new,
            session_id IN (SELECT session_id FROM replay_chunks WHERE project_id = {{pid:UUID}}) AS s_has_replay
        FROM session_summaries
        WHERE project_id = {{pid:UUID}}
          AND session_id IN (SELECT DISTINCT session_id FROM events WHERE {' AND '.join(inner)})
        GROUP BY session_id
        HAVING {' AND '.join(having)}
    """
    total = int(query_one(f"SELECT count() AS n FROM ({base})", p).get("n") or 0)
    sort_col = SORTS.get(sort, "s_start")
    direction = "ASC" if order.lower() == "asc" else "DESC"
    p["lim"] = page_size
    p["off"] = (page - 1) * page_size
    rows = query_rows(
        f"SELECT * FROM ({base}) ORDER BY {sort_col} {direction}, session_id LIMIT {{lim:UInt32}} OFFSET {{off:UInt32}}", p
    )
    return {"items": [_session_out(r) for r in rows], "total": total, "page": page, "page_size": page_size}


def _session_out(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "session_id": r["session_id"],
        "visitor_id": r["s_visitor"],
        "user_id": r["s_user"] or None,
        "start": iso(r["s_start"]),
        "end": iso(r["s_end"]),
        "duration_s": round(float(r["s_duration"] or 0), 1),
        "engaged_s": round(int(r["s_engaged"] or 0) / 1000, 1),
        "pageviews": int(r["s_pageviews"]),
        "events": int(r["s_events"]),
        "clicks": int(r["s_clicks"]),
        "rage_clicks": int(r["s_rage"]),
        "dead_clicks": int(r["s_dead"]),
        "errors": int(r["s_errors"]),
        "entry_url": r["s_entry_url"],
        "exit_url": r["s_exit_url"],
        "entry_path": r["s_entry_path"],
        "exit_path": r["s_exit_path"],
        "country": r["s_country"],
        "device_type": r["s_device"],
        "browser": r["s_browser"],
        "os": r["s_os"],
        "channel": r["s_channel"],
        "referrer_domain": r["s_referrer"],
        "has_replay": bool(r["s_has_replay"]),
        "is_new": bool(r["s_is_new"]),
    }


def session_detail(project_id: Any, session_id: str) -> dict[str, Any]:
    p = {"pid": project_id, "sid": session_id}
    rows = query_rows(
        f"""
        SELECT * FROM (
            SELECT
                session_id,
                any(visitor_id) AS s_visitor, max(user_id) AS s_user, min(start_ts) AS s_start, max(end_ts) AS s_end,
                dateDiff('millisecond', s_start, s_end) / 1000 AS s_duration,
                argMinMerge(entry_url) AS s_entry_url, argMaxMerge(exit_url) AS s_exit_url,
                argMinMerge(entry_path) AS s_entry_path, argMaxMerge(exit_path) AS s_exit_path,
                argMinMerge(channel) AS s_channel, argMinMerge(referrer_domain) AS s_referrer,
                any(country) AS s_country, any(device_type) AS s_device, any(browser) AS s_browser, any(os) AS s_os,
                sum(pageviews) AS s_pageviews, sum(events) AS s_events, sum(clicks) AS s_clicks,
                sum(rage_clicks) AS s_rage, sum(dead_clicks) AS s_dead, sum(errors) AS s_errors,
                sum(engaged_ms) AS s_engaged, max(is_new) AS s_is_new,
                session_id IN (SELECT session_id FROM replay_chunks WHERE project_id = {{pid:UUID}}) AS s_has_replay
            FROM session_summaries WHERE project_id = {{pid:UUID}} AND session_id = {{sid:String}}
            GROUP BY session_id
        )
        """,
        p,
    )
    if not rows:
        raise HTTPException(404, "Session not found")
    events = query_rows(
        """
        SELECT uuid, timestamp, event, path, url, props, selector, element_text, x, y, engaged_ms, scroll_pct
        FROM events WHERE project_id = {pid:UUID} AND session_id = {sid:String}
        ORDER BY timestamp LIMIT 5000
        """,
        p,
    )
    out_events = []
    for e in events:
        try:
            props = json.loads(e["props"]) if e["props"] else {}
        except ValueError:
            props = {}
        if e["selector"]:
            props.setdefault("selector", e["selector"])
        if e["element_text"]:
            props.setdefault("text", e["element_text"])
        if e["event"] in ("$click", "$rageclick", "$deadclick"):
            props.setdefault("x", e["x"])
            props.setdefault("y", e["y"])
        out_events.append(
            {"uuid": str(e["uuid"]), "timestamp": iso(e["timestamp"]), "event": e["event"], "path": e["path"], "url": e["url"], "props": props}
        )
    return {"session": _session_out(rows[0]), "events": out_events}


def replay(project_id: Any, session_id: str) -> dict[str, Any]:
    chunks = query_rows(
        """
        SELECT chunk_index, argMax(blob_key, inserted_at) AS blob_key, min(first_ts) AS first_ts, max(last_ts) AS last_ts
        FROM replay_chunks WHERE project_id = {pid:UUID} AND session_id = {sid:String}
        GROUP BY chunk_index ORDER BY chunk_index
        """,
        {"pid": project_id, "sid": session_id},
    )
    if not chunks:
        raise HTTPException(404, "No replay recorded for this session")
    store = get_blobstore()
    events: list[dict[str, Any]] = []
    for c in chunks:
        try:
            events.extend(store.get_json(c["blob_key"]))
        except Exception:  # noqa: BLE001
            log.warning("missing replay chunk %s", c["blob_key"])
    events.sort(key=lambda e: e.get("timestamp", 0))
    return {
        "session_id": session_id,
        "events": events,
        "chunks": len(chunks),
        "start": iso(chunks[0]["first_ts"]),
        "end": iso(max(c["last_ts"] for c in chunks)),
    }
