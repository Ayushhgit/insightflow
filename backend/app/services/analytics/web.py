"""Traffic, overview, pages and engagement reports."""
from __future__ import annotations

from typing import Any

from app.db.clickhouse import query_one, query_rows
from app.services.analytics.common import (
    BOUNCE_COND,
    QueryCtx,
    bucket_expr,
    change_pct,
    fill_buckets,
    iso,
    pct,
    session_cte,
)


def _core_metrics(ctx: QueryCtx) -> dict[str, float | None]:
    r = query_one(
        f"""
        SELECT
            uniqExact(s_visitor) AS visitors,
            count() AS sessions,
            sum(s_pageviews) AS pageviews,
            avg(s_engaged_ms) AS avg_engaged_ms,
            countIf({BOUNCE_COND}) AS bounces,
            uniqExactIf(s_visitor, s_is_new = 0) AS returning_visitors,
            countIf(s_conversions > 0) AS converted
        FROM ({session_cte(ctx)})
        """,
        ctx.params(),
    )
    sessions = int(r.get("sessions") or 0)
    visitors = int(r.get("visitors") or 0)
    pageviews = int(r.get("pageviews") or 0)
    return {
        "visitors": visitors,
        "sessions": sessions,
        "pageviews": pageviews,
        "avg_engagement_s": round(float(r.get("avg_engaged_ms") or 0) / 1000, 1) if sessions else None,
        "pages_per_session": round(pageviews / sessions, 2) if sessions else None,
        "bounce_rate": pct(r.get("bounces"), sessions),
        "returning_pct": pct(r.get("returning_visitors"), visitors),
        "conversion_rate": pct(r.get("converted"), sessions) if ctx.conversion_events else None,
    }


def timeseries(ctx: QueryCtx) -> list[dict[str, Any]]:
    rows = query_rows(
        f"""
        SELECT {bucket_expr(ctx.interval)} AS bucket,
               uniqExact(visitor_id) AS visitors,
               uniqExact(session_id) AS sessions,
               countIf(event = '$pageview') AS pageviews
        FROM events WHERE {ctx.where()}
        GROUP BY bucket ORDER BY bucket
        """,
        ctx.params(),
    )
    return fill_buckets(ctx, rows, ["visitors", "sessions", "pageviews"])


def overview(ctx: QueryCtx, compare: bool = True) -> dict[str, Any]:
    cur = _core_metrics(ctx)
    prev_ctx = ctx.previous()
    prev = _core_metrics(prev_ctx) if compare else {}
    metrics = {
        k: {"value": v, "previous": prev.get(k), "change_pct": change_pct(v, prev.get(k))} for k, v in cur.items()
    }
    sources = query_rows(
        f"""SELECT s_channel AS channel, uniqExact(s_visitor) AS visitors, count() AS sessions
            FROM ({session_cte(ctx)}) WHERE s_pageviews > 0 GROUP BY channel ORDER BY sessions DESC""",
        ctx.params(),
    )
    devices = query_rows(
        f"""SELECT device_type, uniqExact(visitor_id) AS visitors FROM events WHERE {ctx.where()}
            GROUP BY device_type ORDER BY visitors DESC""",
        ctx.params(),
    )
    top_pages = query_rows(
        f"""SELECT path, count() AS pageviews, uniqExact(visitor_id) AS visitors FROM events
            WHERE {ctx.where(extra="event = '$pageview'")} GROUP BY path ORDER BY pageviews DESC LIMIT 10""",
        ctx.params(),
    )
    return {
        "range": {
            "from": iso(ctx.start), "to": iso(ctx.end), "prev_from": iso(prev_ctx.start), "prev_to": iso(prev_ctx.end),
        },
        "interval": ctx.interval,
        "metrics": metrics,
        "timeseries": timeseries(ctx),
        "sources": sources,
        "devices": devices,
        "top_pages": top_pages,
    }


def traffic(ctx: QueryCtx) -> dict[str, Any]:
    sc = session_cte(ctx)
    p = ctx.params()
    conv = "countIf(s_conversions > 0)" if ctx.conversion_events else "NULL"
    channels = query_rows(
        f"""SELECT s_channel AS channel, uniqExact(s_visitor) AS visitors, count() AS sessions,
                   round(100 * countIf({BOUNCE_COND}) / count(), 1) AS bounce_rate,
                   if(count() = 0, NULL, round(100 * {conv} / count(), 1)) AS conversion_rate
            FROM ({sc}) WHERE s_pageviews > 0 GROUP BY channel ORDER BY sessions DESC""",
        p,
    )
    referrers = query_rows(
        f"""SELECT s_referrer_domain AS referrer_domain, uniqExact(s_visitor) AS visitors, count() AS sessions
            FROM ({sc}) WHERE s_referrer_domain != '' AND s_channel != 'direct'
            GROUP BY referrer_domain ORDER BY sessions DESC LIMIT 50""",
        p,
    )
    utm = query_rows(
        f"""SELECT s_utm_source AS utm_source, s_utm_medium AS utm_medium, s_utm_campaign AS utm_campaign,
                   uniqExact(s_visitor) AS visitors, count() AS sessions
            FROM ({sc}) WHERE s_utm_source != '' OR s_utm_campaign != ''
            GROUP BY utm_source, utm_medium, utm_campaign ORDER BY sessions DESC LIMIT 50""",
        p,
    )

    def breakdown(col: str) -> list[dict[str, Any]]:
        return query_rows(
            f"""SELECT {col}, uniqExact(visitor_id) AS visitors FROM events WHERE {ctx.where()}
                GROUP BY {col} ORDER BY visitors DESC LIMIT 50""",
            p,
        )

    landing = query_rows(
        f"""SELECT s_entry_path AS path, count() AS sessions, round(100 * countIf({BOUNCE_COND}) / count(), 1) AS bounce_rate
            FROM ({sc}) WHERE s_pageviews > 0 GROUP BY path ORDER BY sessions DESC LIMIT 50""",
        p,
    )
    exits = query_rows(
        f"""
        SELECT e.path AS path, e.exits AS exits, round(100 * e.exits / greatest(v.views, 1), 1) AS exit_rate
        FROM (SELECT s_exit_path AS path, count() AS exits FROM ({sc}) WHERE s_pageviews > 0 GROUP BY path) AS e
        LEFT JOIN (SELECT path, count() AS views FROM events WHERE {ctx.where(extra="event = '$pageview'")} GROUP BY path) AS v
        ON e.path = v.path
        ORDER BY exits DESC LIMIT 50
        """,
        p,
    )
    return {
        "channels": channels,
        "referrers": referrers,
        "utm": utm,
        "countries": [r for r in breakdown("country")],
        "devices": breakdown("device_type"),
        "browsers": breakdown("browser"),
        "os": breakdown("os"),
        "landing_pages": landing,
        "exit_pages": exits,
    }


def pages(ctx: QueryCtx) -> dict[str, Any]:
    sc = session_cte(ctx)
    rows = query_rows(
        f"""
        SELECT pv.path AS path, pv.pageviews AS pageviews, pv.visitors AS visitors,
               round(eng.avg_engaged_ms / 1000, 1) AS avg_engagement_s, round(eng.avg_scroll, 1) AS avg_scroll_pct,
               ifNull(en.entries, 0) AS entries, ifNull(ex.exits, 0) AS exits
        FROM (SELECT path, count() AS pageviews, uniqExact(visitor_id) AS visitors FROM events
              WHERE {ctx.where(extra="event = '$pageview'")} GROUP BY path) AS pv
        LEFT JOIN (
            SELECT path, avg(pv_engaged) AS avg_engaged_ms, avg(pv_scroll) AS avg_scroll FROM (
                SELECT path, pageview_id, sum(engaged_ms) AS pv_engaged, max(scroll_pct) AS pv_scroll FROM events
                WHERE {ctx.where(extra="event IN ('$pageleave', '$engagement') AND pageview_id != ''")}
                GROUP BY path, pageview_id
            ) GROUP BY path
        ) AS eng ON pv.path = eng.path
        LEFT JOIN (SELECT s_entry_path AS path, count() AS entries FROM ({sc}) GROUP BY path) AS en ON pv.path = en.path
        LEFT JOIN (SELECT s_exit_path AS path, count() AS exits FROM ({sc}) GROUP BY path) AS ex ON pv.path = ex.path
        ORDER BY pageviews DESC LIMIT 200
        """,
        ctx.params(),
    )
    return {"pages": rows}


DURATION_BUCKETS = [
    ("0-10s", 0, 10), ("10-30s", 10, 30), ("30-60s", 30, 60), ("1-3m", 60, 180), ("3-10m", 180, 600), ("10m+", 600, 10**9),
]


def engagement(ctx: QueryCtx) -> dict[str, Any]:
    sc = session_cte(ctx)
    p = ctx.params()
    s = query_one(
        f"""
        SELECT count() AS sessions,
               avg(s_engaged_ms) / 1000 AS avg_eng,
               avg(dateDiff('millisecond', s_start, s_end)) / 1000 AS avg_dur,
               quantileExact(0.5)(dateDiff('millisecond', s_start, s_end)) / 1000 AS med_dur,
               avg(s_clicks) AS clicks_per_session,
               sum(s_rage) AS rage, sum(s_dead) AS dead, sum(s_errors) AS errors, sum(s_quickbacks) AS quickbacks,
               countIf(s_rage > 0) AS sessions_with_rage, countIf(s_errors > 0) AS sessions_with_errors,
               {", ".join(f"countIf(dateDiff('millisecond', s_start, s_end) >= {lo * 1000} AND dateDiff('millisecond', s_start, s_end) < {hi * 1000}) AS d{i}" for i, (_, lo, hi) in enumerate(DURATION_BUCKETS))}
        FROM ({sc})
        """,
        p,
    )
    scroll = query_rows(
        f"""
        SELECT intDiv(pv_scroll, 10) * 10 AS bucket, count() AS pageviews FROM (
            SELECT pageview_id, max(scroll_pct) AS pv_scroll FROM events
            WHERE {ctx.where(extra="event IN ('$pageleave', '$engagement') AND pageview_id != ''")}
            GROUP BY pageview_id
        ) GROUP BY bucket ORDER BY bucket
        """,
        p,
    )
    scroll_map = {int(r["bucket"]): int(r["pageviews"]) for r in scroll}
    avg_scroll = query_one(
        f"""SELECT avg(pv_scroll) AS v FROM (SELECT pageview_id, max(scroll_pct) AS pv_scroll FROM events
            WHERE {ctx.where(extra="event IN ('$pageleave', '$engagement') AND pageview_id != ''")} GROUP BY pageview_id)""",
        p,
    )
    ts_rows = query_rows(
        f"""SELECT {bucket_expr(ctx.interval, 's_start')} AS bucket, avg(s_engaged_ms) / 1000 AS avg_engagement_s,
                   avg(dateDiff('millisecond', s_start, s_end)) / 1000 AS avg_session_duration_s
            FROM ({sc}) GROUP BY bucket ORDER BY bucket""",
        p,
    )
    for r in ts_rows:
        r["avg_engagement_s"] = round(float(r["avg_engagement_s"] or 0), 1)
        r["avg_session_duration_s"] = round(float(r["avg_session_duration_s"] or 0), 1)

    def frustrated(ev: str) -> list[dict[str, Any]]:
        return query_rows(
            f"""SELECT selector, any(element_text) AS text, path, count() AS count FROM events
                WHERE {ctx.where(extra=f"event = '{ev}'")} GROUP BY selector, path ORDER BY count DESC LIMIT 20""",
            p,
        )

    forms = query_rows(
        f"""
        SELECT JSONExtractString(props, 'form') AS form, path,
               countIf(event = '$form_start') AS starts, countIf(event = '$form_submit') AS submits,
               countIf(event = '$form_abandon') AS abandons,
               if(starts = 0, NULL, round(100 * submits / starts, 1)) AS completion_rate
        FROM events WHERE {ctx.where(extra="event IN ('$form_start', '$form_submit', '$form_abandon')")}
        GROUP BY form, path ORDER BY starts DESC LIMIT 50
        """,
        p,
    )
    sessions = int(s.get("sessions") or 0)

    def r1(v: Any) -> float | None:
        return round(float(v), 1) if sessions and v is not None else None

    return {
        "avg_engagement_s": r1(s.get("avg_eng")),
        "avg_session_duration_s": r1(s.get("avg_dur")),
        "median_session_duration_s": r1(s.get("med_dur")),
        "avg_scroll_pct": round(float(avg_scroll["v"]), 1) if scroll_map and avg_scroll.get("v") is not None else None,
        "interactions_per_session": r1(s.get("clicks_per_session")),
        "frustration": {
            "rage_clicks": int(s.get("rage") or 0), "dead_clicks": int(s.get("dead") or 0),
            "errors": int(s.get("errors") or 0), "quickbacks": int(s.get("quickbacks") or 0),
            "sessions_with_rage": int(s.get("sessions_with_rage") or 0),
            "sessions_with_errors": int(s.get("sessions_with_errors") or 0),
            "total_sessions": sessions,
        },
        "timeseries": [
            {"date": iso(r["bucket"]) if ctx.interval == "hour" else r["bucket"].date().isoformat(),
             "avg_engagement_s": r["avg_engagement_s"], "avg_session_duration_s": r["avg_session_duration_s"]}
            for r in ts_rows
        ],
        "scroll_distribution": [{"bucket": b, "pageviews": scroll_map.get(b, 0)} for b in range(0, 101, 10)],
        "duration_distribution": [
            {"bucket": label, "sessions": int(s.get(f"d{i}") or 0)} for i, (label, _, _) in enumerate(DURATION_BUCKETS)
        ],
        "top_rage_elements": frustrated("$rageclick"),
        "top_dead_elements": frustrated("$deadclick"),
        "forms": forms,
    }
