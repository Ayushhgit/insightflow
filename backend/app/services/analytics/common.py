"""Shared query context: date ranges, filter compilation (whitelisted columns, bound params), session CTE."""
from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException

FILTER_COLUMNS = {
    "device_type", "browser", "os", "country", "channel", "path", "referrer_domain",
    "utm_source", "utm_medium", "utm_campaign",
}
FILTER_OPS = {"eq", "neq", "contains"}


@dataclass
class Filter:
    key: str
    op: str
    value: str


@dataclass
class QueryCtx:
    project_id: uuid.UUID
    start: datetime  # inclusive, UTC
    end: datetime  # exclusive, UTC
    filters: list[Filter] = field(default_factory=list)
    conversion_events: list[str] = field(default_factory=list)

    @property
    def days(self) -> int:
        return max(1, round((self.end - self.start).total_seconds() / 86400))

    @property
    def interval(self) -> str:
        return "hour" if (self.end - self.start) <= timedelta(days=2) else "day"

    def previous(self) -> "QueryCtx":
        span = self.end - self.start
        return QueryCtx(self.project_id, self.start - span, self.start, self.filters, self.conversion_events)

    def params(self, **extra: Any) -> dict[str, Any]:
        p: dict[str, Any] = {"pid": self.project_id, "start": self.start, "end": self.end, "conv": self.conversion_events or ["__none__"]}
        for i, f in enumerate(self.filters):
            p[f"f{i}"] = f.value
        p.update(extra)
        return p

    def where(self, table_alias: str = "", extra: str = "") -> str:
        a = f"{table_alias}." if table_alias else ""
        clauses = [
            f"{a}project_id = {{pid:UUID}}",
            f"{a}timestamp >= {{start:DateTime64(3)}}",
            f"{a}timestamp < {{end:DateTime64(3)}}",
        ]
        for i, f in enumerate(self.filters):
            col = f"{a}{f.key}"
            if f.op == "eq":
                clauses.append(f"{col} = {{f{i}:String}}")
            elif f.op == "neq":
                clauses.append(f"{col} != {{f{i}:String}}")
            else:
                clauses.append(f"positionCaseInsensitive({col}, {{f{i}:String}}) > 0")
        if extra:
            clauses.append(extra)
        return " AND ".join(clauses)


def parse_filters(raw: str | None) -> list[Filter]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        assert isinstance(data, list)
    except (ValueError, AssertionError):
        raise HTTPException(422, "filters must be a JSON array of {key, op, value}") from None
    out: list[Filter] = []
    for item in data[:20]:
        if not isinstance(item, dict):
            raise HTTPException(422, "invalid filter")
        key, op, value = item.get("key"), item.get("op", "eq"), item.get("value")
        if key not in FILTER_COLUMNS or op not in FILTER_OPS or value is None:
            raise HTTPException(422, f"unsupported filter {key!r}/{op!r}")
        out.append(Filter(key, op, str(value)[:500]))
    return out


def parse_range(date_from: date | None, date_to: date | None, default_days: int = 7) -> tuple[datetime, datetime]:
    today = datetime.now(timezone.utc).date()
    d_to = date_to or today
    d_from = date_from or (d_to - timedelta(days=default_days - 1))
    if d_from > d_to:
        raise HTTPException(422, "date_from must be <= date_to")
    if (d_to - d_from).days > 730:
        raise HTTPException(422, "date range too large (max 2 years)")
    start = datetime(d_from.year, d_from.month, d_from.day, tzinfo=timezone.utc)
    end = datetime(d_to.year, d_to.month, d_to.day, tzinfo=timezone.utc) + timedelta(days=1)
    return start, end


def bucket_expr(interval: str, col: str = "timestamp") -> str:
    return f"toStartOfHour({col})" if interval == "hour" else f"toStartOfDay({col})"


def fill_buckets(ctx: QueryCtx, rows: list[dict[str, Any]], keys: list[str]) -> list[dict[str, Any]]:
    """Return a dense time series covering the whole range (zero-filled)."""
    step = timedelta(hours=1) if ctx.interval == "hour" else timedelta(days=1)
    by_ts = {}
    for r in rows:
        ts = r["bucket"]
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        by_ts[ts] = r
    out = []
    t = ctx.start
    now = datetime.now(timezone.utc)
    while t < ctx.end and t <= now:
        r = by_ts.get(t, {})
        item: dict[str, Any] = {"date": t.isoformat() if ctx.interval == "hour" else t.date().isoformat()}
        for k in keys:
            v = r.get(k)
            item[k] = float(v) if isinstance(v, float) else (int(v) if v is not None else 0)
        out.append(item)
        t += step
    return out


def pct(n: float | int | None, d: float | int | None, digits: int = 1) -> float | None:
    if not d:
        return None
    return round(100.0 * float(n or 0) / float(d), digits)


def change_pct(cur: float | None, prev: float | None) -> float | None:
    if cur is None or prev is None or prev == 0:
        return None
    return round(100.0 * (cur - prev) / prev, 1)


def iso(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        if v.year < 1971:
            return None
        return v.isoformat()
    return str(v)


def session_cte(ctx: QueryCtx, extra_where: str = "") -> str:
    """Per-session aggregates computed from events in range (respects filters)."""
    return f"""
    SELECT
        session_id,
        any(visitor_id) AS s_visitor,
        max(user_id) AS s_user,
        min(timestamp) AS s_start,
        max(timestamp) AS s_end,
        countIf(event = '$pageview') AS s_pageviews,
        count() AS s_events,
        countIf(event = '$click') AS s_clicks,
        countIf(event = '$rageclick') AS s_rage,
        countIf(event = '$deadclick') AS s_dead,
        countIf(event = '$exception') AS s_errors,
        countIf(event = '$quickback') AS s_quickbacks,
        sum(engaged_ms) AS s_engaged_ms,
        max(is_new_visitor) AS s_is_new,
        countIf(event IN {{conv:Array(String)}}) AS s_conversions,
        argMinIf(path, timestamp, event = '$pageview') AS s_entry_path,
        argMaxIf(path, timestamp, event = '$pageview') AS s_exit_path,
        argMinIf(channel, timestamp, event = '$pageview') AS s_channel,
        argMinIf(referrer_domain, timestamp, event = '$pageview') AS s_referrer_domain,
        argMinIf(utm_source, timestamp, event = '$pageview') AS s_utm_source,
        argMinIf(utm_medium, timestamp, event = '$pageview') AS s_utm_medium,
        argMinIf(utm_campaign, timestamp, event = '$pageview') AS s_utm_campaign,
        any(device_type) AS s_device,
        any(browser) AS s_browser,
        any(os) AS s_os,
        any(country) AS s_country
    FROM events
    WHERE {ctx.where(extra=extra_where)}
    GROUP BY session_id
    """


# GA4-style engagement definition: a session is "engaged" if it lasted >= 10s of active time,
# had >= 2 pageviews, or converted. Bounce rate = share of non-engaged sessions.
BOUNCE_COND = "(s_pageviews <= 1 AND s_engaged_ms < 10000 AND s_conversions = 0)"
