"""Core Web Vitals, page-load timing, JavaScript errors and failed resources."""
from __future__ import annotations

from typing import Any

from app.db.clickhouse import query_rows
from app.services.analytics.common import QueryCtx, bucket_expr, iso

# web.dev thresholds (good <= first, poor > second). LCP/INP/FCP/TTFB in ms, CLS unitless.
THRESHOLDS = {"LCP": (2500, 4000), "INP": (200, 500), "CLS": (0.1, 0.25), "FCP": (1800, 3000), "TTFB": (800, 1800)}
VITAL = "JSONExtractString(props, 'name')"
VAL = "JSONExtractFloat(props, 'value')"


def _vital_cols() -> str:
    cols = []
    for name in THRESHOLDS:
        cols.append(f"quantileIf(0.75)({VAL}, {VITAL} = '{name}') AS {name.lower()}")
    cols.append("count() AS samples")
    return ", ".join(cols)


def _clean(v: Any, name: str) -> float | None:
    if v is None or v != v:  # NaN when no samples
        return None
    return round(float(v), 3 if name == "cls" else 0)


def performance(ctx: QueryCtx) -> dict[str, Any]:
    p = ctx.params()
    wv = ctx.where(extra="event = '$web_vitals'")
    dist_cols = []
    for name, (good, poor) in THRESHOLDS.items():
        n = name.lower()
        dist_cols.append(
            f"quantileIf(0.75)({VAL}, {VITAL} = '{name}') AS {n}_p75, countIf({VITAL} = '{name}') AS {n}_n, "
            f"countIf({VITAL} = '{name}' AND {VAL} <= {good}) AS {n}_good, "
            f"countIf({VITAL} = '{name}' AND {VAL} > {poor}) AS {n}_poor"
        )
    d = query_rows(f"SELECT {', '.join(dist_cols)} FROM events WHERE {wv}", p)[0]
    vitals = {}
    for name in THRESHOLDS:
        n = name.lower()
        total = int(d[f"{n}_n"] or 0)
        good, poor = int(d[f"{n}_good"] or 0), int(d[f"{n}_poor"] or 0)
        vitals[n] = {
            "p75": _clean(d[f"{n}_p75"], n) if total else None,
            "good_pct": round(100 * good / total, 1) if total else None,
            "needs_pct": round(100 * (total - good - poor) / total, 1) if total else None,
            "poor_pct": round(100 * poor / total, 1) if total else None,
            "samples": total,
        }

    def grouped(dim: str, limit: int = 30) -> list[dict[str, Any]]:
        rows = query_rows(
            f"SELECT {dim}, {_vital_cols()} FROM events WHERE {wv} GROUP BY {dim} ORDER BY samples DESC LIMIT {limit}", p
        )
        return [{**{k: (_clean(v, k) if k in ("lcp", "inp", "cls", "fcp", "ttfb") else v) for k, v in r.items()}} for r in rows]

    ts = query_rows(
        f"SELECT {bucket_expr(ctx.interval)} AS bucket, {_vital_cols()} FROM events WHERE {wv} GROUP BY bucket ORDER BY bucket",
        p,
    )
    errors = query_rows(
        f"""SELECT JSONExtractString(props, 'message') AS message, JSONExtractString(props, 'source') AS source,
                   count() AS count, uniqExact(session_id) AS sessions, max(timestamp) AS last_seen
            FROM events WHERE {ctx.where(extra="event = '$exception'")}
            GROUP BY message, source ORDER BY count DESC LIMIT 50""",
        p,
    )
    failed = query_rows(
        f"""SELECT JSONExtractString(props, 'url') AS url, JSONExtractString(props, 'resource_type') AS resource_type,
                   count() AS count
            FROM events WHERE {ctx.where(extra="event = '$resource_error'")}
            GROUP BY url, resource_type ORDER BY count DESC LIMIT 50""",
        p,
    )
    load = query_rows(
        f"""SELECT path, round(avg(JSONExtractFloat(props, 'load_ms'))) AS avg_load_ms,
                   round(avg(JSONExtractFloat(props, 'dom_ready_ms'))) AS avg_dom_ready_ms,
                   round(avg(JSONExtractFloat(props, 'ttfb_ms'))) AS avg_ttfb_ms, count() AS samples
            FROM events WHERE {ctx.where(extra="event = '$performance'")}
            GROUP BY path ORDER BY samples DESC LIMIT 50""",
        p,
    )
    return {
        "vitals": vitals,
        "timeseries": [
            {"date": iso(r["bucket"]) if ctx.interval == "hour" else r["bucket"].date().isoformat(),
             **{k: _clean(r[k], k) for k in ("lcp", "inp", "cls", "fcp", "ttfb")}}
            for r in ts
        ],
        "by_page": grouped("path"),
        "by_device": grouped("device_type"),
        "by_browser": grouped("browser"),
        "errors": [{**e, "last_seen": iso(e["last_seen"])} for e in errors],
        "failed_resources": failed,
        "page_load": load,
    }
