"""Event explorer."""
from __future__ import annotations

import json
from typing import Any

from app.db.clickhouse import query_one, query_rows
from app.services.analytics.common import QueryCtx, bucket_expr, fill_buckets, iso


def list_events(ctx: QueryCtx) -> dict[str, Any]:
    rows = query_rows(
        f"""SELECT event, count() AS count, uniqExact(visitor_id) AS visitors, max(timestamp) AS last_seen
            FROM events WHERE {ctx.where()} GROUP BY event ORDER BY count DESC LIMIT 500""",
        ctx.params(),
    )
    return {
        "events": [
            {"event": r["event"], "count": int(r["count"]), "visitors": int(r["visitors"]),
             "last_seen": iso(r["last_seen"]), "is_custom": not r["event"].startswith("$")}
            for r in rows
        ]
    }


def event_detail(ctx: QueryCtx, event: str) -> dict[str, Any]:
    p = ctx.params(ev=event)
    cond = "event = {ev:String}"
    totals = query_one(
        f"SELECT count() AS total, uniqExact(visitor_id) AS visitors FROM events WHERE {ctx.where(extra=cond)}", p
    )
    ts = query_rows(
        f"""SELECT {bucket_expr(ctx.interval)} AS bucket, count() AS count, uniqExact(visitor_id) AS visitors
            FROM events WHERE {ctx.where(extra=cond)} GROUP BY bucket ORDER BY bucket""",
        p,
    )
    props = query_rows(
        f"""
        SELECT k, v, count() AS c FROM (
            SELECT kv.1 AS k, kv.2 AS v FROM events
            ARRAY JOIN JSONExtractKeysAndValuesRaw(props) AS kv
            WHERE {ctx.where(extra=cond)}
        )
        GROUP BY k, v ORDER BY k, c DESC
        LIMIT 20 BY k
        """,
        p,
    )
    by_key: dict[str, list[dict[str, Any]]] = {}
    for r in props:
        val = r["v"]
        try:
            parsed = json.loads(val)
            val = parsed if isinstance(parsed, (str, int, float, bool)) or parsed is None else val
        except ValueError:
            pass
        by_key.setdefault(r["k"], []).append({"value": val, "count": int(r["c"])})
    recent = query_rows(
        f"""SELECT timestamp, visitor_id, session_id, path, props FROM events WHERE {ctx.where(extra=cond)}
            ORDER BY timestamp DESC LIMIT 50""",
        p,
    )
    return {
        "event": event,
        "total": int(totals.get("total") or 0),
        "visitors": int(totals.get("visitors") or 0),
        "timeseries": fill_buckets(ctx, ts, ["count", "visitors"]),
        "properties": [{"key": k, "values": v} for k, v in list(by_key.items())[:30]],
        "recent": [
            {"timestamp": iso(r["timestamp"]), "visitor_id": r["visitor_id"], "session_id": r["session_id"],
             "path": r["path"], "props": json.loads(r["props"]) if r["props"] else {}}
            for r in recent
        ],
    }
