# Data model

InsightFlow keeps data in three places, all on Cloudflare:

| Store | Holds | Size |
|---|---|---|
| D1 database `insightflow` | Accounts, organizations, projects, settings, saved objects | Tiny: a few rows per user and project |
| `ProjectDO`, one per project | Sessions in progress, heatmap points not yet saved, replay buffers, counters | Mostly memory; small SQLite snapshot |
| `StoreDO`, one per project per UTC day | Finished sessions, their event logs, replay frames, heatmap parts | All analytics data |

There is no events table. The unit of analytics data is the **session record**, built by the ProjectDO as events
arrive and written once when the session ends. See [architecture.md](architecture.md) for why.

## D1 (`app/migrations/`)

Applied with `npx cf d1 migrations apply <database-id>` (deployed) or `npm run db:migrate:local` (local `cf dev`).

| Table | Purpose | Notes |
|---|---|---|
| `users` | Accounts | email unique; `password_hash` = HMAC-SHA256(PEPPER, salt ‖ client-stretched key); failed-login counter and lockout |
| `organizations` | Tenants | |
| `memberships` | user ↔ org with role | roles: `viewer < member < admin < owner`; unique (org, user) |
| `invitations` | Pending invites by email | turned into memberships on registration |
| `refresh_tokens` | Rotating refresh tokens | SHA-256 hash only; reusing a rotated token revokes all of the user's tokens |
| `subscriptions` | Plan and monthly event quota per org | no billing provider is wired up |
| `api_keys` | Personal API keys (`ifk_…`) | SHA-256 hash and a display prefix only |
| `projects` | A tracked website or app | `kind` (`web` or `app`), `domain` (for an app, its bundle id), `public_key` (ingestion, safe to expose), `settings` JSON (privacy, replay, retention, conversion events) |
| `event_definitions` | Named and described custom events | `is_conversion` feeds conversion metrics |
| `funnels` | Saved funnels | steps JSON (event, optional path with `*` wildcard) |
| `dashboards` | Custom dashboards | widgets JSON |
| `deletion_requests` | Visitor / user data deletion | `scheduled` → `completed`, set by the ProjectDO |

## ProjectDO (`app/worker/do/project.ts`)

Durable Object id: the project id. Storage:

| Key / table | What |
|---|---|
| `open_sessions` table | One row per session in progress (JSON: record so far + event log), rewritten with every upload it is part of, deleted when the session is closed |
| `pending_replay`, `pending_heat` tables | Replay chunks and heatmap changes that are not in the StoreDO yet |
| `cfg` | Project settings and quota, pushed from D1 when they change |
| `meta` | Events this month (quota), total events, last event time and URL (install check) |
| `days` | UTC days that have data |
| `epoch` | Bumped after a deletion rewrites stored data |
| `jobs` | Deletion work still to do |

Heatmap accumulators and replay buffers live in memory and are flushed to the StoreDO (see the alarm rules in the
architecture doc). After a restart they are rebuilt from the two `pending_*` tables.

## StoreDO (`app/worker/do/store.ts`)

Durable Object name: `"<project id>:<YYYY-MM-DD>"`, the UTC day the session **started**. Storage:

| Table / key | What |
|---|---|
| `sessions (id, vid, uid, data)` | One `SessionRecord` (JSON) per finished session |
| `logs (id, data)` | The session's full event log (session page timeline) |
| `replay (id, seq, data)` | Replay frames, stored exactly as uploaded: `[u32 index][u32 length][payload]...` |
| `heat (path, data)` | Heatmap part per page: per device click cells, movement cells, scroll reach, fold, snapshot sessions |
| `hx` | Heatmap index for the day: path → device → [clicks, pageviews, has snapshot] |
| `expires`, `replayExpires` | Expiry times; an alarm deletes replay after 30 days (or the retention period if shorter) and everything after the project's retention period |

`vid` and `uid` are columns so a deletion request can find a visitor's sessions without parsing records.

## The session record (`SessionRecord` in `app/shared/model.ts`)

Short keys keep day files small. Every report in the dashboard is computed from these fields.

| Key | Meaning |
|---|---|
| `id`, `vid`, `uid` | Session id, visitor id, identified user id (or null) |
| `s`, `e`, `en` | Start and end (epoch ms), engaged ms |
| `nw`, `fs` | First session of this visitor (0/1); visitor's first-seen time (retention cohorts) |
| `co`, `dv`, `br`, `os` | Country (ISO-2), device type, browser (in an app: the app version), OS |
| `ch`, `rf`, `us`, `um`, `uc` | Channel, referrer domain, UTM source / medium / campaign (first touch of the session) |
| `eu`, `xu` | Entry and exit URL |
| `rp` | Number of stored replay frames (0 = no replay) |
| `pv` | Pageviews: path, time offset, engaged ms, max scroll, fold, page height, Web Vitals, load timings |
| `ev` | Timeline of meaningful events (no mouse moves or heartbeats), first 500 |
| `x` | Custom events with properties, first 200 |
| `er`, `rs` | Errors `[message, source]`, with a third element `1` when the error ended the app, and failed resources `[url, type]`, first 50 each |
| `el` | Rage- and dead-clicked elements, first 50 |
| `fm` | Forms started / submitted |
| `n` | Counters: events, clicks, rage clicks, dead clicks, errors, quick-backs |
| `gx` | IP address (unless the project turns that off), city, region, coordinates of the city, network |
| `dx` | Device details: screen, graphics, memory, languages, connection, model and more |
| `ax` | Apps only: platform, bundle id, version, build, framework, SDK version, store |
| `st`, `cr` | Apps only: ms from launch to the first screen; number of crashes |

`gx`, `dx`, `ax`, `st` and `cr` are missing when there is nothing to put in them.

A session ends after 30 minutes without events, or 24 hours after it started.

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
| `$mousemove` | points `[x,y,t]`: heatmap movement cells only, not kept in the session |
| `$form_start` / `$form_submit` / `$form_abandon` | form |
| `$exception` | message, source, stack; websites: lineno, colno; apps: `fatal` when it ended the app |
| `$resource_error` | url, resource_type |
| `$performance` | load_ms, dom_ready_ms, ttfb_ms, transfer_kb |
| `$web_vitals` | name (LCP/INP/CLS/FCP/TTFB), value, rating |
| `$identify` | traits |
| `$app_open` | apps: `cold` (the app was launched, not brought back), `start_ms`, `link` |
| `$app_background` | apps: the app left the foreground |

In an app, `$pageview` is a screen view and `$click` a tap. What each app event means exactly: [app-protocol.md](app-protocol.md).
