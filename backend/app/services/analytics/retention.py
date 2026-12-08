"""Cohort retention. Cohort = period of an identity's first-ever event in the project.

identity="visitor": anonymous browser identity (visitor_id; cleared cookies → new visitor).
identity="user":    authenticated identity set via identify() (user_id) — only identified activity counts.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException

from app.db.clickhouse import query_rows
from app.services.analytics.common import QueryCtx, iso

TRUNC = {"day": "toStartOfDay", "week": "toMonday", "month": "toStartOfMonth"}
DIFF_UNIT = {"day": "day", "week": "week", "month": "month"}


def _add(dt: datetime, interval: str, k: int) -> datetime:
    if interval == "day":
        return dt + timedelta(days=k)
    if interval == "week":
        return dt + timedelta(weeks=k)
    m = dt.month - 1 + k
    return dt.replace(year=dt.year + m // 12, month=m % 12 + 1)


def retention(ctx: QueryCtx, interval: str = "day", identity: str = "visitor", periods: int = 8) -> dict[str, Any]:
    if interval not in TRUNC:
        raise HTTPException(422, "interval must be day|week|month")
    periods = max(2, min(31, periods))
    ident = "user_id" if identity == "user" else "visitor_id"
    trunc = TRUNC[interval]
    p = ctx.params(act_end=_add(ctx.end, interval, periods))
    filt = " AND ".join(ctx.where().split(" AND ")[3:]) if ctx.filters else "1"
    rows = query_rows(
        f"""
        WITH firsts AS (
            SELECT {ident} AS ident, toDate({trunc}(min(timestamp))) AS cohort
            FROM events WHERE project_id = {{pid:UUID}} AND {ident} != ''
            GROUP BY ident
            HAVING min(timestamp) >= {{start:DateTime64(3)}} AND min(timestamp) < {{end:DateTime64(3)}}
        ),
        activity AS (
            SELECT DISTINCT {ident} AS ident, toDate({trunc}(timestamp)) AS period
            FROM events
            WHERE project_id = {{pid:UUID}} AND {ident} != '' AND timestamp >= {{start:DateTime64(3)}}
              AND timestamp < {{act_end:DateTime64(3)}} AND {filt}
        )
        SELECT f.cohort AS cohort, dateDiff('{DIFF_UNIT[interval]}', f.cohort, a.period) AS k, uniqExact(f.ident) AS n
        FROM firsts AS f INNER JOIN activity AS a ON f.ident = a.ident
        WHERE k >= 0 AND k < {periods}
        GROUP BY cohort, k ORDER BY cohort, k
        """,
        p,
    )
    today = datetime.now(timezone.utc).date()
    cohorts: dict[Any, list[int | None]] = {}
    for r in rows:
        cohorts.setdefault(r["cohort"], [0] * periods)[int(r["k"])] = int(r["n"])
    out = []
    for cohort in sorted(cohorts):
        vals = cohorts[cohort]
        size = vals[0] or 0
        cohort_dt = datetime(cohort.year, cohort.month, cohort.day, tzinfo=timezone.utc)
        masked: list[int | None] = []
        for k, v in enumerate(vals):
            # Periods that have not started yet are unknown, not zero.
            masked.append(v if _add(cohort_dt, interval, k).date() <= today else None)
        out.append({"cohort": cohort.isoformat(), "size": size, "values": masked})

    def day_n(n: int) -> float | None:
        # D1/D7/D30 computed from daily activity regardless of display interval.
        return _day_n_retention(ctx, ident, n)

    return {
        "interval": interval,
        "identity": identity,
        "cohorts": out,
        "summary": {"d1": day_n(1), "d7": day_n(7), "d30": day_n(30)},
        "range": {"from": iso(ctx.start), "to": iso(ctx.end)},
    }


def _day_n_retention(ctx: QueryCtx, ident: str, n: int) -> float | None:
    """% of identities first seen in range (and old enough) that were active exactly n days later."""
    cutoff = datetime.now(timezone.utc) - timedelta(days=n)
    end = min(ctx.end, cutoff)
    if end <= ctx.start:
        return None
    rows = query_rows(
        f"""
        WITH firsts AS (
            SELECT {ident} AS ident, toDate(min(timestamp)) AS d0 FROM events
            WHERE project_id = {{pid:UUID}} AND {ident} != '' GROUP BY ident
            HAVING min(timestamp) >= {{start:DateTime64(3)}} AND min(timestamp) < {{cend:DateTime64(3)}}
        )
        SELECT count() AS cohort,
               countIf(ident IN (
                   SELECT DISTINCT f2.ident FROM firsts AS f2 INNER JOIN (
                       SELECT DISTINCT {ident} AS ident, toDate(timestamp) AS d FROM events
                       WHERE project_id = {{pid:UUID}} AND {ident} != '' AND timestamp >= {{start:DateTime64(3)}}
                   ) AS a ON f2.ident = a.ident
                   WHERE dateDiff('day', f2.d0, a.d) = {n}
               )) AS retained
        FROM firsts
        """,
        ctx.params(cend=end),
    )
    if not rows or not rows[0]["cohort"]:
        return None
    return round(100.0 * rows[0]["retained"] / rows[0]["cohort"], 1)
