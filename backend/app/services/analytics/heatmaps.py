"""Heatmap aggregation: clicks (element-relative + page coordinates), scroll reach, movement density, snapshots."""
from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlparse

from fastapi import HTTPException

from app.db.blobstore import get_blobstore
from app.db.clickhouse import query_one, query_rows
from app.services.analytics.common import QueryCtx, iso
from app.services.enrichment import normalize_path

# InsightFlow replay format v1 event types (see sdk/src/replay/types.ts).
REPLAY_FORMAT_VERSION = 1
REPLAY_META, REPLAY_SNAPSHOT, REPLAY_MUTATION, REPLAY_STYLE = 1, 2, 3, 9

log = logging.getLogger(__name__)


def _hm_where(ctx: QueryCtx, kind: str) -> str:
    return (
        "project_id = {pid:UUID} AND timestamp >= {start:DateTime64(3)} AND timestamp < {end:DateTime64(3)}"
        f" AND path = {{path:String}} AND device_type = {{dev:String}} AND kind = '{kind}'"
    )


def heatmap_pages(ctx: QueryCtx) -> list[dict[str, Any]]:
    rows = query_rows(
        f"""
        SELECT pv.path AS path, pv.pageviews AS pageviews, ifNull(c.clicks, 0) AS clicks
        FROM (SELECT path, count() AS pageviews FROM events WHERE {ctx.where(extra="event = '$pageview'")} GROUP BY path) AS pv
        LEFT JOIN (SELECT path, count() AS clicks FROM heatmap_points
                   WHERE project_id = {{pid:UUID}} AND timestamp >= {{start:DateTime64(3)}} AND timestamp < {{end:DateTime64(3)}} AND kind = 'click'
                   GROUP BY path) AS c ON pv.path = c.path
        ORDER BY pageviews DESC LIMIT 200
        """,
        ctx.params(),
    )
    snap_paths = {
        r["path"]
        for r in query_rows(
            f"""SELECT DISTINCT path FROM events WHERE {ctx.where(extra="event = '$pageview'")}
                AND session_id IN (SELECT session_id FROM replay_chunks WHERE project_id = {{pid:UUID}} AND has_full_snapshot = 1)""",
            ctx.params(),
        )
    }
    return [
        {"path": r["path"], "pageviews": int(r["pageviews"]), "clicks": int(r["clicks"]), "has_snapshot": r["path"] in snap_paths}
        for r in rows
    ]


def clicks(ctx: QueryCtx, path: str, device: str) -> dict[str, Any]:
    p = ctx.params(path=path, dev=device)
    points = query_rows(
        f"""
        SELECT selector, round(ex, 2) AS rex, round(ey, 2) AS rey,
               toInt32(avg(x)) AS ax, toInt32(avg(y)) AS ay,
               toUInt32(avg(doc_w)) AS adw, toUInt32(avg(doc_h)) AS adh, count() AS n
        FROM heatmap_points WHERE {_hm_where(ctx, 'click')}
        GROUP BY selector, rex, rey ORDER BY n DESC LIMIT 5000
        """,
        p,
    )
    total = sum(int(r["n"]) for r in points)
    top = query_rows(
        f"""
        SELECT selector, any(element_text) AS text,
               countIf(event = '$click') AS clicks, countIf(event = '$rageclick') AS rage_clicks,
               countIf(event = '$deadclick') AS dead_clicks
        FROM events
        WHERE {ctx.where(extra="event IN ('$click', '$rageclick', '$deadclick') AND path = {path:String} AND device_type = {dev:String}")}
        GROUP BY selector ORDER BY clicks DESC LIMIT 30
        """,
        p,
    )
    return {
        "total_clicks": total,
        "points": [
            {"x": r["ax"], "y": r["ay"], "doc_w": r["adw"], "doc_h": r["adh"], "selector": r["selector"],
             "ex": float(r["rex"]), "ey": float(r["rey"]), "count": int(r["n"])}
            for r in points
        ],
        "top_elements": [
            {**r, "clicks": int(r["clicks"]), "rage_clicks": int(r["rage_clicks"]), "dead_clicks": int(r["dead_clicks"]),
             "pct": round(100 * int(r["clicks"]) / total, 1) if total else 0.0}
            for r in top
        ],
    }


def scrolls(ctx: QueryCtx, path: str, device: str) -> dict[str, Any]:
    p = ctx.params(path=path, dev=device)
    agg = query_one(
        f"""
        SELECT count() AS pageviews, avg(fold) AS avg_fold_px, avg(dh) AS avg_doc_height,
               {", ".join(f"countIf(sp >= {d}) AS r{d}" for d in range(0, 101, 5))}
        FROM (
            SELECT pageview_id, max(scroll_pct) AS sp, max(viewport_h) AS fold, max(doc_h) AS dh FROM events
            WHERE {ctx.where(extra="event IN ('$pageleave', '$engagement') AND pageview_id != '' AND path = {path:String} AND device_type = {dev:String}")}
            GROUP BY pageview_id
        )
        """,
        p,
    )
    n = int(agg.get("pageviews") or 0)
    return {
        "pageviews": n,
        "avg_fold_px": round(float(agg["avg_fold_px"]), 0) if n else None,
        "avg_doc_height": round(float(agg["avg_doc_height"]), 0) if n else None,
        "buckets": [{"depth_pct": d, "reached_pct": round(100 * int(agg.get(f"r{d}") or 0) / n, 1) if n else 0.0} for d in range(0, 101, 5)],
    }


def movement(ctx: QueryCtx, path: str, device: str) -> dict[str, Any]:
    p = ctx.params(path=path, dev=device)
    rows = query_rows(
        f"""
        SELECT intDiv(x, 8) * 8 AS bx, intDiv(y, 8) * 8 AS by, toUInt32(avg(doc_w)) AS adw, count() AS n
        FROM heatmap_points WHERE {_hm_where(ctx, 'move')}
        GROUP BY bx, by ORDER BY n DESC LIMIT 20000
        """,
        p,
    )
    return {
        "total_points": sum(int(r["n"]) for r in rows),
        "points": [{"x": r["bx"], "y": r["by"], "doc_w": r["adw"], "count": int(r["n"])} for r in rows],
    }


def snapshot(ctx: QueryCtx, path: str, device: str) -> dict[str, Any]:
    """Find a recorded full DOM snapshot of `path` on `device` to render behind the heatmap overlay."""
    p = ctx.params(path=path, dev=device)
    candidates = query_rows(
        """
        SELECT rc.session_id AS session_id, rc.chunk_index AS chunk_index, rc.blob_key AS blob_key, rc.first_ts AS first_ts
        FROM replay_chunks AS rc
        WHERE rc.project_id = {pid:UUID} AND rc.has_full_snapshot = 1
          AND rc.session_id IN (
              SELECT session_id FROM events WHERE project_id = {pid:UUID} AND event = '$pageview'
                AND path = {path:String} AND device_type = {dev:String}
                AND timestamp >= {start:DateTime64(3)} - INTERVAL 30 DAY AND timestamp < {end:DateTime64(3)})
        ORDER BY rc.first_ts DESC LIMIT 25
        """,
        p,
    )
    store = get_blobstore()
    avg_doc = query_one(
        f"""SELECT toUInt32(avg(doc_h)) AS dh, toUInt32(avg(doc_w)) AS dw FROM events
            WHERE {ctx.where(extra="event IN ('$pageleave', '$click') AND path = {path:String} AND device_type = {dev:String} AND doc_h > 0")}""",
        p,
    )
    for c in candidates:
        try:
            evs = store.get_json(c["blob_key"])
        except Exception:  # noqa: BLE001
            continue
        meta = None
        for i, e in enumerate(evs):
            if e.get("type") == REPLAY_META and (e.get("data") or {}).get("v") == REPLAY_FORMAT_VERSION:
                href = (e.get("data") or {}).get("href", "")
                try:
                    if normalize_path(urlparse(href).path or "/") == path:
                        meta = i
                except ValueError:
                    continue
            elif e.get("type") == REPLAY_SNAPSHOT and meta is not None:  # Snapshot following the matching Meta
                t0 = e.get("timestamp", 0)
                # DOM/style changes in the first 1.5 s (late-rendered content) complete the static picture.
                tail = [x for x in evs[i + 1 :] if x.get("type") in (REPLAY_MUTATION, REPLAY_STYLE) and x.get("timestamp", 0) - t0 < 1500]
                width = (evs[meta].get("data") or {}).get("width") or avg_doc.get("dw") or 1280
                return {
                    "session_id": c["session_id"],
                    "timestamp": iso(c["first_ts"]),
                    "doc_w": int(width),
                    "doc_h": int(avg_doc.get("dh") or (evs[meta].get("data") or {}).get("height") or 800),
                    "events": [evs[meta], e, *tail],
                }
    raise HTTPException(404, "No page snapshot recorded yet for this page/device. Enable session replay to capture one.")
