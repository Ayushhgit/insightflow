"""ClickHouse client + versioned schema migrations for analytical data.

Tables
------
events            ReplacingMergeTree — one row per tracked event (deduplicated by uuid on merge).
heatmap_points    MergeTree          — click + sampled mouse-move coordinates for heatmap aggregation.
replay_chunks     ReplacingMergeTree — index of replay chunks; payloads live in blob storage.
session_summaries AggregatingMergeTree fed by materialized view from events.
schema_migrations MergeTree          — applied migration versions.
"""
from __future__ import annotations

import logging
import threading
from typing import Any

import clickhouse_connect
from clickhouse_connect.driver.client import Client

from app.core.config import get_settings

log = logging.getLogger(__name__)
_lock = threading.Lock()
_client: Client | None = None


def get_ch() -> Client:
    global _client
    if _client is None:
        with _lock:
            if _client is None:
                s = get_settings()
                _client = clickhouse_connect.get_client(
                    host=s.clickhouse_host,
                    port=s.clickhouse_port,
                    username=s.clickhouse_user,
                    password=s.clickhouse_password,
                    database=s.clickhouse_database,
                    autogenerate_session_id=False,
                    settings={"max_execution_time": 60},
                )
    return _client


def query_rows(sql: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    result = get_ch().query(sql, parameters=params or {})
    cols = result.column_names
    return [dict(zip(cols, row)) for row in result.result_rows]


def query_one(sql: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    rows = query_rows(sql, params)
    return rows[0] if rows else {}


EVENT_COLUMNS = [
    "uuid", "project_id", "event", "timestamp", "visitor_id", "session_id", "pageview_id", "user_id",
    "url", "path", "host", "title", "referrer", "referrer_domain", "channel",
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "country", "device_type", "browser", "browser_version", "os", "os_version",
    "screen_w", "screen_h", "viewport_w", "viewport_h", "doc_w", "doc_h",
    "is_new_visitor", "engaged_ms", "scroll_pct", "x", "y", "selector", "element_text", "ex", "ey",
    "lang", "props",
]

HEATMAP_COLUMNS = [
    "project_id", "timestamp", "session_id", "visitor_id", "path", "device_type", "kind",
    "x", "y", "doc_w", "doc_h", "viewport_w", "selector", "ex", "ey",
]

REPLAY_COLUMNS = [
    "project_id", "session_id", "visitor_id", "chunk_index", "first_ts", "last_ts", "event_count",
    "size_bytes", "blob_key", "has_full_snapshot", "url",
]

MIGRATIONS: list[tuple[int, str, list[str]]] = [
    (
        1,
        "initial analytical schema",
        [
            """
            CREATE TABLE IF NOT EXISTS events (
                uuid UUID,
                project_id UUID,
                event LowCardinality(String),
                timestamp DateTime64(3, 'UTC'),
                inserted_at DateTime64(3, 'UTC') DEFAULT now64(3),
                visitor_id String,
                session_id String,
                pageview_id String,
                user_id String,
                url String,
                path String,
                host LowCardinality(String),
                title String,
                referrer String,
                referrer_domain String,
                channel LowCardinality(String),
                utm_source String,
                utm_medium String,
                utm_campaign String,
                utm_term String,
                utm_content String,
                country LowCardinality(String),
                device_type LowCardinality(String),
                browser LowCardinality(String),
                browser_version String,
                os LowCardinality(String),
                os_version String,
                screen_w UInt32,
                screen_h UInt32,
                viewport_w UInt32,
                viewport_h UInt32,
                doc_w UInt32,
                doc_h UInt32,
                is_new_visitor UInt8,
                engaged_ms UInt32,
                scroll_pct UInt8,
                x Int32,
                y Int32,
                selector String,
                element_text String,
                ex Float32,
                ey Float32,
                lang LowCardinality(String),
                props String CODEC(ZSTD(3)),
                INDEX idx_visitor visitor_id TYPE bloom_filter GRANULARITY 4,
                INDEX idx_user user_id TYPE bloom_filter GRANULARITY 4,
                INDEX idx_path path TYPE bloom_filter GRANULARITY 4
            )
            ENGINE = ReplacingMergeTree(inserted_at)
            PARTITION BY toYYYYMM(timestamp)
            ORDER BY (project_id, toDate(timestamp), event, session_id, timestamp, uuid)
            TTL toDateTime(timestamp) + INTERVAL 1095 DAY
            """,
            """
            CREATE TABLE IF NOT EXISTS heatmap_points (
                project_id UUID,
                timestamp DateTime64(3, 'UTC'),
                session_id String,
                visitor_id String,
                path String,
                device_type LowCardinality(String),
                kind Enum8('click' = 1, 'move' = 2),
                x Int32,
                y Int32,
                doc_w UInt32,
                doc_h UInt32,
                viewport_w UInt32,
                selector String,
                ex Float32,
                ey Float32
            )
            ENGINE = MergeTree
            PARTITION BY toYYYYMM(timestamp)
            ORDER BY (project_id, path, device_type, kind, timestamp)
            TTL toDateTime(timestamp) + INTERVAL 1095 DAY
            """,
            """
            CREATE TABLE IF NOT EXISTS replay_chunks (
                project_id UUID,
                session_id String,
                visitor_id String,
                chunk_index UInt32,
                first_ts DateTime64(3, 'UTC'),
                last_ts DateTime64(3, 'UTC'),
                event_count UInt32,
                size_bytes UInt64,
                blob_key String,
                has_full_snapshot UInt8,
                url String,
                inserted_at DateTime64(3, 'UTC') DEFAULT now64(3)
            )
            ENGINE = ReplacingMergeTree(inserted_at)
            PARTITION BY toYYYYMM(first_ts)
            ORDER BY (project_id, session_id, chunk_index)
            """,
            """
            CREATE TABLE IF NOT EXISTS session_summaries (
                project_id UUID,
                session_id String,
                visitor_id SimpleAggregateFunction(any, String),
                user_id SimpleAggregateFunction(max, String),
                start_ts SimpleAggregateFunction(min, DateTime64(3, 'UTC')),
                end_ts SimpleAggregateFunction(max, DateTime64(3, 'UTC')),
                entry_url AggregateFunction(argMin, String, DateTime64(3, 'UTC')),
                exit_url AggregateFunction(argMax, String, DateTime64(3, 'UTC')),
                entry_path AggregateFunction(argMin, String, DateTime64(3, 'UTC')),
                exit_path AggregateFunction(argMax, String, DateTime64(3, 'UTC')),
                channel AggregateFunction(argMin, String, DateTime64(3, 'UTC')),
                referrer_domain AggregateFunction(argMin, String, DateTime64(3, 'UTC')),
                country SimpleAggregateFunction(any, String),
                device_type SimpleAggregateFunction(any, String),
                browser SimpleAggregateFunction(any, String),
                os SimpleAggregateFunction(any, String),
                pageviews SimpleAggregateFunction(sum, UInt64),
                events SimpleAggregateFunction(sum, UInt64),
                clicks SimpleAggregateFunction(sum, UInt64),
                rage_clicks SimpleAggregateFunction(sum, UInt64),
                dead_clicks SimpleAggregateFunction(sum, UInt64),
                errors SimpleAggregateFunction(sum, UInt64),
                engaged_ms SimpleAggregateFunction(sum, UInt64),
                is_new SimpleAggregateFunction(max, UInt8),
                custom_events SimpleAggregateFunction(groupUniqArrayArray, Array(String))
            )
            ENGINE = AggregatingMergeTree
            ORDER BY (project_id, session_id)
            """,
            """
            CREATE MATERIALIZED VIEW IF NOT EXISTS session_summaries_mv TO session_summaries AS
            SELECT
                project_id,
                session_id,
                any(visitor_id) AS visitor_id,
                max(user_id) AS user_id,
                min(timestamp) AS start_ts,
                max(timestamp) AS end_ts,
                argMinIfState(url, timestamp, event = '$pageview') AS entry_url,
                argMaxIfState(url, timestamp, event = '$pageview') AS exit_url,
                argMinIfState(path, timestamp, event = '$pageview') AS entry_path,
                argMaxIfState(path, timestamp, event = '$pageview') AS exit_path,
                argMinIfState(channel, timestamp, event = '$pageview') AS channel,
                argMinIfState(referrer_domain, timestamp, event = '$pageview') AS referrer_domain,
                any(country) AS country,
                any(device_type) AS device_type,
                any(browser) AS browser,
                any(os) AS os,
                toUInt64(countIf(event = '$pageview')) AS pageviews,
                toUInt64(count()) AS events,
                toUInt64(countIf(event = '$click')) AS clicks,
                toUInt64(countIf(event = '$rageclick')) AS rage_clicks,
                toUInt64(countIf(event = '$deadclick')) AS dead_clicks,
                toUInt64(countIf(event = '$exception')) AS errors,
                toUInt64(sum(engaged_ms)) AS engaged_ms,
                max(is_new_visitor) AS is_new,
                groupUniqArrayIf(event, NOT startsWith(event, '$')) AS custom_events
            FROM events
            GROUP BY project_id, session_id
            """,
        ],
    ),
]


def run_migrations() -> list[int]:
    ch = get_ch()
    ch.command(
        "CREATE TABLE IF NOT EXISTS schema_migrations (version UInt32, name String, "
        "applied_at DateTime DEFAULT now()) ENGINE = MergeTree ORDER BY version"
    )
    applied = {r[0] for r in ch.query("SELECT version FROM schema_migrations").result_rows}
    newly: list[int] = []
    for version, name, statements in MIGRATIONS:
        if version in applied:
            continue
        for stmt in statements:
            ch.command(stmt)
        ch.insert("schema_migrations", [[version, name]], column_names=["version", "name"])
        log.info("clickhouse migration applied", extra={"path": name})
        newly.append(version)
    return newly


if __name__ == "__main__":
    print("applied:", run_migrations())
