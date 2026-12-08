"""Automatic insight detection: deterministic rules over real aggregates, current vs previous period.

Each insight carries the measured values it is based on; thresholds and minimum sample sizes suppress noise.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.db.clickhouse import query_rows
from app.services.analytics import performance as perf
from app.services.analytics import web
from app.services.analytics.common import BOUNCE_COND, QueryCtx, iso, session_cte

MIN_SESSIONS = 10


def _ins(kind: str, severity: str, title: str, description: str, metric: str, current: Any, previous: Any, change: Any, link: str) -> dict[str, Any]:
    return {
        "id": f"{kind}:{metric}:{title}"[:120], "kind": kind, "severity": severity, "title": title, "description": description,
        "metric": metric, "current": current, "previous": previous, "change_pct": change, "link": link,
    }


def generate(ctx: QueryCtx) -> dict[str, Any]:
    out: list[dict[str, Any]] = []
    ov = web.overview(ctx, compare=True)
    m = ov["metrics"]
    sessions = m["sessions"]["value"] or 0
    prev_sessions = m["sessions"]["previous"] or 0

    # Traffic change
    ch = m["visitors"]["change_pct"]
    if ch is not None and abs(ch) >= 20 and max(sessions, prev_sessions) >= MIN_SESSIONS:
        down = ch < 0
        src = sorted(ov["sources"], key=lambda r: -r["sessions"])[:1]
        out.append(_ins(
            "traffic_change", "warning" if down else "info",
            f"Visitors {'dropped' if down else 'grew'} {abs(ch)}% vs previous period",
            f"{m['visitors']['previous']} → {m['visitors']['value']} unique visitors."
            + (f" Largest source this period: {src[0]['channel']} ({src[0]['sessions']} sessions)." if src else ""),
            "visitors", m["visitors"]["value"], m["visitors"]["previous"], ch, "/traffic",
        ))

    # Conversion drop
    cr = m["conversion_rate"]
    if cr["value"] is not None and cr["change_pct"] is not None and cr["change_pct"] <= -15 and sessions >= MIN_SESSIONS:
        out.append(_ins(
            "conversion_drop", "critical" if cr["change_pct"] <= -30 else "warning",
            f"Conversion rate fell {abs(cr['change_pct'])}%",
            f"Session conversion rate went from {cr['previous']}% to {cr['value']}%. Check the funnel and recent releases.",
            "conversion_rate", cr["value"], cr["previous"], cr["change_pct"], "/funnels",
        ))

    # High abandonment pages
    pages = [p for p in web.pages(ctx)["pages"] if p["pageviews"] >= 15]
    for p in sorted(pages, key=lambda p: -(p["exits"] / p["pageviews"]))[:2]:
        rate = round(100 * p["exits"] / p["pageviews"], 1)
        if rate >= 55 and p["path"] != "/":
            out.append(_ins(
                "high_abandonment_page", "warning", f"{rate}% of views of {p['path']} end the session",
                f"{p['exits']} exits out of {p['pageviews']} pageviews; avg scroll depth {p['avg_scroll_pct']}%.",
                "exit_rate", rate, None, None, f"/heatmaps?path={p['path']}",
            ))

    # Frustration
    eng = web.engagement(ctx)
    fr = eng["frustration"]
    if fr["total_sessions"] >= MIN_SESSIONS and fr["sessions_with_rage"] / fr["total_sessions"] >= 0.05:
        share = round(100 * fr["sessions_with_rage"] / fr["total_sessions"], 1)
        top = eng["top_rage_elements"][:1]
        out.append(_ins(
            "frustration", "warning", f"{share}% of sessions contain rage clicks",
            f"{fr['rage_clicks']} rage clicks across {fr['sessions_with_rage']} sessions."
            + (f" Most affected element: {top[0]['selector']} on {top[0]['path']}." if top else ""),
            "rage_session_pct", share, None, None, "/sessions?has_rage=true",
        ))

    # Device gap (bounce rate)
    rows = query_rows(
        f"""SELECT s_device AS device, count() AS sessions, round(100 * countIf({BOUNCE_COND}) / count(), 1) AS bounce
            FROM ({session_cte(ctx)}) WHERE s_pageviews > 0 GROUP BY device""",
        ctx.params(),
    )
    by = {r["device"]: r for r in rows if r["sessions"] >= MIN_SESSIONS}
    if "mobile" in by and "desktop" in by:
        gap = round(by["mobile"]["bounce"] - by["desktop"]["bounce"], 1)
        if abs(gap) >= 15:
            worse = "mobile" if gap > 0 else "desktop"
            out.append(_ins(
                "device_gap", "warning", f"{worse.capitalize()} bounce rate is {abs(gap)} pts higher",
                f"Mobile {by['mobile']['bounce']}% vs desktop {by['desktop']['bounce']}% bounce rate.",
                "bounce_rate_gap", gap, None, None, f"/sessions?device_type={worse}",
            ))

    # Error spike
    cur_err, prev_err = fr["errors"], web.engagement(ctx.previous())["frustration"]["errors"]
    if cur_err >= 10 and cur_err >= 1.5 * max(prev_err, 1):
        change = round(100 * (cur_err - prev_err) / prev_err, 1) if prev_err else None
        out.append(_ins(
            "error_spike", "critical" if cur_err >= 3 * max(prev_err, 1) else "warning",
            f"JavaScript errors up to {cur_err} (from {prev_err})", "Investigate the top errors in Performance → Errors.",
            "errors", cur_err, prev_err, change, "/performance",
        ))

    # Slow pages
    p = perf.performance(ctx)
    for page in [x for x in p["by_page"] if (x.get("lcp") or 0) > 4000 and x.get("samples", 0) >= 5][:2]:
        out.append(_ins(
            "slow_page", "warning", f"{page['path']} has poor LCP ({int(page['lcp'])} ms p75)",
            "Largest Contentful Paint above 4s is rated poor and usually hurts engagement.",
            "lcp_p75", page["lcp"], None, None, "/performance",
        ))

    # Retention change (D7, identities first seen in range vs previous range)
    from app.services.analytics.retention import _day_n_retention

    d7_cur, d7_prev = _day_n_retention(ctx, "visitor_id", 7), _day_n_retention(ctx.previous(), "visitor_id", 7)
    if d7_cur is not None and d7_prev:
        change = round(100 * (d7_cur - d7_prev) / d7_prev, 1)
        if abs(change) >= 20:
            out.append(_ins(
                "retention_change", "warning" if change < 0 else "info",
                f"Day-7 visitor retention {'fell' if change < 0 else 'rose'} {abs(change)}%",
                f"D7 retention {d7_prev}% → {d7_cur}%.", "d7_retention", d7_cur, d7_prev, change, "/retention",
            ))

    order = {"critical": 0, "warning": 1, "info": 2}
    out.sort(key=lambda i: order[i["severity"]])
    return {"generated_at": iso(datetime.now(timezone.utc)), "range": {"from": iso(ctx.start), "to": iso(ctx.end)}, "insights": out}
