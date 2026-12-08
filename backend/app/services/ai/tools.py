"""Whitelisted analytical functions exposed to the AI assistant.

The model never writes SQL. Each tool maps to a vetted query function; project scope and date range
are bound server-side from the authenticated request (the model cannot choose a project).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

from app.services.analytics import events as ev
from app.services.analytics import funnels as fn
from app.services.analytics import journeys as jr
from app.services.analytics import performance as perf
from app.services.analytics import retention as ret
from app.services.analytics import sessions as ss
from app.services.analytics import web
from app.services.analytics.common import Filter, QueryCtx

DIMENSIONS = ["channel", "device_type", "browser", "os", "country", "referrer_domain", "landing_page", "exit_page", "utm_campaign"]


def _top(rows: list[dict[str, Any]], n: int = 12) -> list[dict[str, Any]]:
    return rows[:n]


@dataclass
class ToolSpec:
    name: str
    description: str
    schema: dict[str, Any]
    fn: Callable[[QueryCtx, dict[str, Any]], dict[str, Any]]
    chart: Callable[[dict[str, Any]], dict[str, Any] | None] | None = None
    sessions: Callable[[dict[str, Any]], list[dict[str, str]]] | None = field(default=None)


def _obj(props: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    return {"type": "object", "properties": props, "required": required or [], "additionalProperties": False}


def t_overview(ctx: QueryCtx, _: dict[str, Any]) -> dict[str, Any]:
    o = web.overview(ctx, compare=True)
    return {"range": o["range"], "metrics": o["metrics"], "top_sources": _top(o["sources"], 6), "devices": o["devices"], "top_pages": _top(o["top_pages"], 8)}


def t_timeseries(ctx: QueryCtx, _: dict[str, Any]) -> dict[str, Any]:
    return {"interval": ctx.interval, "series": web.timeseries(ctx)}


def t_breakdown(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    dim = args.get("dimension", "channel")
    t = web.traffic(ctx)
    mapping = {
        "channel": t["channels"], "device_type": t["devices"], "browser": t["browsers"], "os": t["os"],
        "country": t["countries"], "referrer_domain": t["referrers"], "landing_page": t["landing_pages"],
        "exit_page": t["exit_pages"], "utm_campaign": t["utm"],
    }
    return {"dimension": dim, "rows": _top(mapping.get(dim, t["channels"]), 15)}


def t_conversion_by(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    if not ctx.conversion_events:
        return {"error": "No conversion events configured for this project (Settings → conversion events)."}
    dim = args.get("dimension", "channel")
    col = {"channel": "s_channel", "device_type": "s_device", "browser": "s_browser", "country": "s_country", "landing_page": "s_entry_path"}.get(dim, "s_channel")
    from app.db.clickhouse import query_rows
    from app.services.analytics.common import session_cte

    rows = query_rows(
        f"""SELECT {col} AS value, count() AS sessions, countIf(s_conversions > 0) AS converted,
                   round(100 * converted / sessions, 2) AS conversion_rate
            FROM ({session_cte(ctx)}) WHERE s_pageviews > 0 GROUP BY value ORDER BY sessions DESC LIMIT 15""",
        ctx.params(),
    )
    return {"dimension": dim, "conversion_events": ctx.conversion_events, "rows": rows}


def t_pages(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    pages = web.pages(ctx)["pages"]
    sort = args.get("sort_by", "pageviews")
    if sort == "exit_rate":
        for p in pages:
            p["exit_rate"] = round(100 * p["exits"] / p["pageviews"], 1) if p["pageviews"] else None
        pages = sorted([p for p in pages if p["pageviews"] >= 5], key=lambda p: -(p["exit_rate"] or 0))
    elif sort == "engagement":
        pages = sorted(pages, key=lambda p: -(p["avg_engagement_s"] or 0))
    return {"sort_by": sort, "pages": _top(pages, 15)}


def t_frustration(ctx: QueryCtx, _: dict[str, Any]) -> dict[str, Any]:
    e = web.engagement(ctx)
    return {"frustration": e["frustration"], "top_rage_elements": _top(e["top_rage_elements"], 8),
            "top_dead_elements": _top(e["top_dead_elements"], 8), "forms": _top(e["forms"], 8)}


def t_find_sessions(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    c = QueryCtx(ctx.project_id, ctx.start, ctx.end, list(ctx.filters), ctx.conversion_events)
    if args.get("device_type"):
        c.filters.append(Filter("device_type", "eq", str(args["device_type"])))
    res = ss.list_sessions(
        c, page=1, page_size=min(int(args.get("limit", 10)), 25),
        sort=args.get("sort", "start"), has_rage=args.get("has_rage"), has_errors=args.get("has_errors"),
        has_dead=args.get("has_dead"), visited_path=args.get("visited_path"), has_replay=args.get("has_replay"),
    )
    keep = ("session_id", "start", "duration_s", "pageviews", "clicks", "rage_clicks", "dead_clicks", "errors", "entry_path", "exit_path", "device_type", "browser", "has_replay")
    return {"total_matching": res["total"], "sessions": [{k: s[k] for k in keep} for s in res["items"]]}


def t_clicks(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    from app.db.clickhouse import query_rows

    p = ctx.params()
    extra = "event IN ('$click', '$rageclick', '$deadclick')"
    if args.get("path"):
        p["path"] = args["path"]
        extra += " AND path = {path:String}"
    rows = query_rows(
        f"""SELECT selector, any(element_text) AS text, path, countIf(event = '$click') AS clicks,
                   countIf(event = '$rageclick') AS rage_clicks, countIf(event = '$deadclick') AS dead_clicks
            FROM events WHERE {ctx.where(extra=extra)} GROUP BY selector, path ORDER BY clicks DESC LIMIT 15""",
        p,
    )
    return {"path": args.get("path"), "elements": rows}


def t_funnel(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    steps = [fn.FunnelStep(**s) for s in args.get("steps", [])]
    return fn.compute_funnel(ctx, steps, int(args.get("window_days", 7)), args.get("breakdown"), "visitor", True)


def t_retention(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    r = ret.retention(ctx, args.get("interval", "day"), args.get("identity", "visitor"), 8)
    return {"summary": r["summary"], "identity": r["identity"], "cohorts": r["cohorts"][-10:]}


def t_performance(ctx: QueryCtx, _: dict[str, Any]) -> dict[str, Any]:
    p = perf.performance(ctx)
    return {"vitals": p["vitals"], "slowest_pages": sorted([x for x in p["by_page"] if x.get("lcp")], key=lambda x: -x["lcp"])[:8],
            "by_device": p["by_device"], "errors": _top(p["errors"], 8), "failed_resources": _top(p["failed_resources"], 8)}


def t_events(ctx: QueryCtx, _: dict[str, Any]) -> dict[str, Any]:
    return {"events": _top(ev.list_events(ctx)["events"], 30)}


def t_journeys(ctx: QueryCtx, args: dict[str, Any]) -> dict[str, Any]:
    j = jr.journeys(ctx, args.get("page"), 4)
    out = {"top_paths": _top(j["top_paths"], 10), "entries": _top(j["entries"], 8), "exits": _top(j["exits"], 8)}
    if "page" in j:
        out["page"] = j["page"]
    return out


def _bar(title: str, x: str, y: str, rows: list[dict[str, Any]]) -> dict[str, Any] | None:
    rows = [r for r in rows if r.get(x) is not None][:12]
    return {"kind": "bar", "title": title, "x": x, "y": y, "data": rows} if rows else None


TOOLS: list[ToolSpec] = [
    ToolSpec("get_overview", "Key metrics (visitors, sessions, pageviews, engagement, bounce rate, returning %, conversion rate) for the selected range WITH previous-period values and % change, plus top sources, devices and pages. Use first for 'what changed' / 'why did X drop' questions.", _obj({}), t_overview),
    ToolSpec("get_timeseries", "Visitors/sessions/pageviews per hour or day across the range, to locate when a change happened.", _obj({}), t_timeseries,
             chart=lambda r: {"kind": "line", "title": "Traffic over time", "x": "date", "y": "visitors", "data": r["series"]}),
    ToolSpec("get_traffic_breakdown", "Visitors/sessions (and bounce/conversion for channels) broken down by a dimension.",
             _obj({"dimension": {"type": "string", "enum": DIMENSIONS}}, ["dimension"]), t_breakdown,
             chart=lambda r: _bar(
                 f"By {r['dimension']}",
                 list(r["rows"][0].keys())[0] if r["rows"] else "value",
                 next((k for k in ("sessions", "visitors", "exits") if r["rows"] and k in r["rows"][0]), "visitors"),
                 r["rows"],
             )),
    ToolSpec("get_conversion_by_dimension", "Session conversion rate split by channel, device, browser, country or landing page (uses the project's configured conversion events).",
             _obj({"dimension": {"type": "string", "enum": ["channel", "device_type", "browser", "country", "landing_page"]}}, ["dimension"]), t_conversion_by,
             chart=lambda r: _bar(f"Conversion rate by {r.get('dimension')}", "value", "conversion_rate", r.get("rows", []))),
    ToolSpec("get_pages", "Per-page pageviews, visitors, avg engagement, avg scroll depth, entries and exits. sort_by=exit_rate finds high-abandonment pages.",
             _obj({"sort_by": {"type": "string", "enum": ["pageviews", "exit_rate", "engagement"]}}), t_pages,
             chart=lambda r: _bar("Pages", "path", "exit_rate" if r["sort_by"] == "exit_rate" else "pageviews", r["pages"])),
    ToolSpec("get_frustration_signals", "Rage clicks, dead clicks, JS errors, quick-backs, worst elements and form abandonment.", _obj({}), t_frustration,
             chart=lambda r: _bar("Rage-clicked elements", "selector", "count", r["top_rage_elements"])),
    ToolSpec("find_sessions", "Find concrete sessions (for replay links) matching frustration/error/device/page criteria.",
             _obj({
                 "has_rage": {"type": "boolean"}, "has_errors": {"type": "boolean"}, "has_dead": {"type": "boolean"},
                 "has_replay": {"type": "boolean"}, "device_type": {"type": "string", "enum": ["desktop", "tablet", "mobile"]},
                 "visited_path": {"type": "string"}, "limit": {"type": "integer"},
                 "sort": {"type": "string", "enum": ["start", "duration", "clicks", "errors"]},
             }), t_find_sessions,
             sessions=lambda r: [{"session_id": s["session_id"], "reason": f"{s['rage_clicks']} rage clicks, {s['errors']} errors, {s['pageviews']} pages on {s['device_type']}"} for s in r["sessions"]]),
    ToolSpec("get_click_targets", "Most clicked elements (with rage/dead counts), optionally for one page path.",
             _obj({"path": {"type": "string"}}), t_clicks, chart=lambda r: _bar("Most clicked elements", "selector", "clicks", r["elements"])),
    ToolSpec("run_funnel", "Compute an ordered conversion funnel. Steps are events (use '$pageview' with a path for page steps). Returns counts, conversion and drop-off per step, and previous-period counts.",
             _obj({
                 "steps": {"type": "array", "items": _obj({"event": {"type": "string"}, "path": {"type": "string"}}, ["event"])},
                 "window_days": {"type": "integer"},
                 "breakdown": {"type": "string", "enum": ["device_type", "browser", "channel", "country"]},
             }, ["steps"]), t_funnel,
             chart=lambda r: _bar("Funnel", "label", "count", r["steps"])),
    ToolSpec("get_retention", "Cohort retention (visitor or identified-user) with D1/D7/D30 summary.",
             _obj({"interval": {"type": "string", "enum": ["day", "week", "month"]}, "identity": {"type": "string", "enum": ["visitor", "user"]}}), t_retention),
    ToolSpec("get_performance", "Core Web Vitals p75 with good/poor shares, slowest pages, by device, top JS errors and failed resources.", _obj({}), t_performance,
             chart=lambda r: _bar("Slowest pages (LCP p75, ms)", "path", "lcp", r["slowest_pages"])),
    ToolSpec("list_events", "All tracked event names with counts and unique visitors (find custom/conversion event names).", _obj({}), t_events),
    ToolSpec("get_user_journeys", "Most common navigation paths, entry and exit pages; with `page`, the previous and next pages around it.",
             _obj({"page": {"type": "string"}}), t_journeys),
]
TOOL_MAP = {t.name: t for t in TOOLS}
