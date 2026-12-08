"""Funnel computation.

Conversion counts use ClickHouse `windowFunnel` (ordered steps within a conversion window, per identity).
Median step-to-step times are computed from each identity's ordered matching events with a greedy
sequential matcher (sampled to MAX_TIMING_IDENTITIES identities for bounded cost).
"""
from __future__ import annotations

import statistics
from datetime import timedelta
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app.db.clickhouse import query_rows
from app.services.analytics.common import QueryCtx, pct

MAX_TIMING_IDENTITIES = 20000
BREAKDOWNS = {"device_type", "browser", "channel", "country"}


class FunnelStep(BaseModel):
    event: str = Field(min_length=1, max_length=200)
    path: str | None = Field(default=None, max_length=1024)
    label: str | None = Field(default=None, max_length=200)


def _step_cond(i: int, step: FunnelStep, params: dict[str, Any]) -> str:
    params[f"se{i}"] = step.event
    cond = f"event = {{se{i}:String}}"
    if step.path:
        if step.path.endswith("*"):
            params[f"sp{i}"] = step.path[:-1]
            cond += f" AND startsWith(path, {{sp{i}:String}})"
        else:
            params[f"sp{i}"] = step.path
            cond += f" AND path = {{sp{i}:String}}"
    return f"({cond})"


def _label(step: FunnelStep) -> str:
    if step.label:
        return step.label
    if step.event == "$pageview" and step.path:
        return f"Viewed {step.path}"
    return step.event + (f" on {step.path}" if step.path else "")


def compute_funnel(
    ctx: QueryCtx,
    steps: list[FunnelStep],
    window_days: int = 7,
    breakdown: str | None = None,
    identity: str = "visitor",
    with_previous: bool = False,
) -> dict[str, Any]:
    if not 2 <= len(steps) <= 10:
        raise HTTPException(422, "A funnel needs 2-10 steps")
    if breakdown and breakdown not in BREAKDOWNS:
        raise HTTPException(422, f"breakdown must be one of {sorted(BREAKDOWNS)}")
    window_days = max(1, min(90, window_days))
    ident = "user_id" if identity == "user" else "visitor_id"
    params = ctx.params(win=window_days * 86400)
    conds = [_step_cond(i, s, params) for i, s in enumerate(steps)]
    # Events beyond the range end may still complete a funnel that started inside the range.
    params["ext_end"] = ctx.end + timedelta(days=window_days)
    where = ctx.where().replace("timestamp < {end:DateTime64(3)}", "timestamp < {ext_end:DateTime64(3)}")
    bd_select = f", argMinIf({breakdown}, timestamp, {conds[0]}) AS bd" if breakdown else ""
    rows = query_rows(
        f"""
        SELECT level{', bd' if breakdown else ''}, count() AS n FROM (
            SELECT {ident} AS ident,
                   windowFunnel({{win:UInt64}})(toDateTime(timestamp), {', '.join(conds)}) AS level,
                   minIf(timestamp, {conds[0]}) AS first_entry
                   {bd_select}
            FROM events
            WHERE {where} AND {ident} != '' AND ({' OR '.join(conds)})
            GROUP BY ident
            HAVING first_entry < {{end:DateTime64(3)}}
        )
        WHERE level > 0
        GROUP BY level{', bd' if breakdown else ''}
        """,
        params,
    )
    n_steps = len(steps)
    counts = [0] * n_steps
    bd_counts: dict[str, list[int]] = {}
    for r in rows:
        level = int(r["level"])
        for k in range(level):
            counts[k] += int(r["n"])
        if breakdown:
            arr = bd_counts.setdefault(r["bd"] or "(none)", [0] * n_steps)
            for k in range(level):
                arr[k] += int(r["n"])

    timings = _median_times(ctx, conds, params, where, ident, window_days)
    out_steps = []
    for i, s in enumerate(steps):
        out_steps.append(
            {
                "index": i,
                "label": _label(s),
                "count": counts[i],
                "conversion_from_start": pct(counts[i], counts[0]) if counts[0] else 0.0,
                "conversion_from_prev": (pct(counts[i], counts[i - 1]) if counts[i - 1] else 0.0) if i else 100.0,
                "dropoff": (counts[i - 1] - counts[i]) if i else 0,
                "median_time_from_prev_s": timings[i] if i else None,
            }
        )
    result: dict[str, Any] = {"total_entered": counts[0], "steps": out_steps, "breakdown": []}
    if breakdown:
        result["breakdown"] = sorted(
            (
                {"value": k, "counts": v, "conversion": pct(v[-1], v[0]) if v[0] else 0.0}
                for k, v in bd_counts.items()
            ),
            key=lambda x: -x["counts"][0],
        )
    if with_previous:
        prev = compute_funnel(ctx.previous(), steps, window_days, None, identity, False)
        result["previous"] = {"steps": [{"count": s["count"]} for s in prev["steps"]]}
    return result


def _median_times(
    ctx: QueryCtx, conds: list[str], params: dict[str, Any], where: str, ident: str, window_days: int
) -> list[float | None]:
    mask = " + ".join(f"bitShiftLeft(toUInt16({c}), {i})" for i, c in enumerate(conds))
    rows = query_rows(
        f"""
        SELECT ident, arraySort(x -> x.1, groupArray((toUnixTimestamp64Milli(timestamp), m))) AS seq FROM (
            SELECT {ident} AS ident, timestamp, {mask} AS m FROM events
            WHERE {where} AND {ident} != '' AND ({' OR '.join(conds)})
        )
        GROUP BY ident LIMIT {MAX_TIMING_IDENTITIES}
        """,
        params,
    )
    window_ms = window_days * 86400 * 1000
    deltas: list[list[float]] = [[] for _ in conds]
    for r in rows:
        step = 0
        t_start = t_prev = None
        for ts, m in r["seq"]:
            if step >= len(conds):
                break
            if t_start is not None and ts - t_start > window_ms:
                break
            if m & (1 << step):
                if step == 0:
                    t_start = ts
                else:
                    deltas[step].append((ts - t_prev) / 1000)
                t_prev = ts
                step += 1
    return [round(statistics.median(d), 1) if d else None for d in deltas]
