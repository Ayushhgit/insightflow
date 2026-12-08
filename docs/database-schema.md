# Database schema

## PostgreSQL (transactional, Alembic-managed)

Migrations: `backend/alembic/versions/` (`alembic upgrade head`). Models: `backend/app/models.py`.

| Table | Purpose | Notes |
|---|---|---|
| `users` | Accounts | email unique, bcrypt `password_hash` |
| `organizations` | Tenants | |
| `memberships` | user ↔ org with role | roles: `viewer < member < admin < owner`; unique (org, user) |
| `invitations` | Pending invites by email | accepted automatically on registration |
| `refresh_tokens` | Rotating refresh tokens | stores SHA-256 hash only; reuse of a rotated token revokes the family |
| `subscriptions` | Plan + monthly event quota per org | provider ids kept for a future billing integration |
| `projects` | A tracked website | `public_key` (ingestion, safe to expose), `settings` JSONB (privacy, replay, retention, conversion events) |
| `api_keys` | Personal API keys (`ifk_…`) | hashed; for server-to-server access to the REST API |
| `event_definitions` | Named/described custom events | `is_conversion` flag feeds conversion metrics |
| `funnels` | Saved funnels | steps JSON (event, optional path with `*` wildcard) |
| `dashboards` | Custom dashboards | widgets JSON |
| `saved_reports` | Saved report configs | |
| `data_deletion_requests` | GDPR-style deletion of a visitor/user | executed by the worker |

## ClickHouse (analytics, versioned migrations in `backend/app/db/clickhouse.py`)

Migrations run at API start-up and are tracked in `schema_migrations`. Run manually: `python -m app.db.clickhouse`.

### `events`
One row per tracked event.
`ENGINE = ReplacingMergeTree(inserted_at) PARTITION BY toYYYYMM(timestamp) ORDER BY (project_id, toDate(timestamp), event, session_id, timestamp, uuid)`,
TTL 1095 days (per-project retention is enforced by the worker), bloom-filter indexes on `visitor_id`, `user_id`, `path`.

Columns: identity (`uuid, project_id, event, timestamp, inserted_at, visitor_id, session_id, pageview_id, user_id`),
page (`url, path, host, title, referrer, referrer_domain`), acquisition (`channel, utm_source/medium/campaign/term/content`),
context (`country, device_type, browser, browser_version, os, os_version, screen_w/h, viewport_w/h, doc_w/h, lang, is_new_visitor`),
behaviour (`engaged_ms, scroll_pct, x, y, ex, ey, selector, element_text`), and `props` (JSON string, ZSTD).

Hot fields are real columns so common queries never parse JSON.

### `heatmap_points`
Click and mouse-move samples: `project_id, timestamp, session_id, visitor_id, path, device_type, kind (click|move), x, y, doc_w, doc_h, viewport_w, selector, ex, ey`.
`ORDER BY (project_id, path, device_type, kind, timestamp)` — exactly the heatmap access pattern.

### `replay_chunks`
Index of replay blobs: `project_id, session_id, visitor_id, chunk_index, first_ts, last_ts, event_count, size_bytes, blob_key, has_full_snapshot, url`.
Payloads live in the blob store (local disk or S3-compatible).

### `session_summaries` + `session_summaries_mv`
`AggregatingMergeTree ORDER BY (project_id, session_id)` populated by a materialised view on `events`:
start/end, entry/exit URL and path (`argMin/argMax`), first-touch channel and referrer, device/browser/os/country,
counts (pageviews, events, clicks, rage, dead, errors), engaged time, new-visitor flag, custom event names.
Queried with `-Merge` / `any` / `sum` finalisation.

## Event taxonomy (auto-captured)

| Event | Key props / columns |
|---|---|
| `$pageview` | referrer, UTM, viewport |
| `$pageleave` | `engaged_ms` (delta), `scroll_pct`, `duration_ms` |
| `$engagement` | `engaged_ms` (delta, 15 s heartbeat), `scroll_pct` |
| `$click` | x, y, ex, ey, selector, text, tag, href |
| `$rageclick` | as `$click` + `clicks` |
| `$deadclick` | as `$click` |
| `$quickback` | from, dwell_ms |
| `$mousemove` | points `[x,y,t]` → heatmap_points only |
| `$form_start` / `$form_submit` / `$form_abandon` | form |
| `$exception` | message, source, lineno, colno, stack |
| `$resource_error` | url, resource_type |
| `$performance` | load_ms, dom_ready_ms, ttfb_ms, transfer_kb |
| `$web_vitals` | name (LCP/INP/CLS/FCP/TTFB), value, rating |
| `$identify` | traits |
