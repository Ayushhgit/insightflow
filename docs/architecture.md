# InsightFlow architecture (Cloudflare edition)

InsightFlow tracks websites and apps. It runs entirely on Cloudflare's free plan: one Worker, two Durable Object classes and one
D1 database.
There is no server to keep running, no queue and no analytics database cluster. This document explains how, and
why it is built this way. The previous server-based design is kept in
[architecture-v1-server.md](architecture-v1-server.md) for reference.

## The constraint that shapes everything

Free-plan limits (checked December 2026):

| Resource | Free allowance | What it means for us |
|---|---|---|
| Worker requests | 100,000 / day | Every tracker upload and dashboard call is one request. The tracker batches hard. |
| Worker CPU | 10 ms per request | No heavy work on the server. Parsing a small batch is fine; aggregating a month of data is not. |
| Durable Object requests | 100,000 / day | About one DO call per upload. |
| DO SQLite rows written | 100,000 / day | Never one row per event. State is written in batches. |
| DO SQLite rows read | 5,000,000 / day | Reads are cheap but not free; the dashboard caches finished days. |
| DO storage | 5 GB per account (1 GB per object on Free) | Data is sharded: one storage object per project per day. |
| D1 | 5 M rows read, 100 k rows written / day, 500 MB per DB | Accounts, projects, settings only. Tiny. |
| Static asset requests | free | `tracker.js`, `recorder.js` and the dashboard cost nothing. |

R2, Queues (10 k operations/day) and KV writes (1 k/day) are not used. R2 has to be activated in the dashboard,
possibly with a payment method, and the other two are too small for event traffic.

The design follows from two rules:

1. **The server only moves and stores bytes.** Every request does a small, bounded amount of work.
2. **The browser does the analysis.** The dashboard downloads one compact file per day and computes every report
   locally. A browser has no 10 ms limit, and finished days are cached in IndexedDB so they download once.

## Components

```
 Visitor's browser or app                   Cloudflare (one Worker: insightflow)
┌─────────────────────┐  POST /i            ┌──────────────────────────────────────────────────────────┐
│ tracker.js,         │ ─────────────────▶  │ Worker: validate key → enrich (UA, channel, country)     │
│ recorder.js, or     │  events + replay    │   → ProjectDO(project).ingest()                          │
│ an app SDK          │  in one body        │                                                          │
└─────────────────────┘                     │                                                          │
                                            │ ProjectDO (one per project)                              │
 Dashboard (React, same Worker's assets)    │   open sessions, heatmap accumulators, replay buffers    │
┌─────────────────────┐  /api/*  (JWT)      │   flushes every ≤60 s to ──▶ StoreDO(project, day)       │
│ engine: computes    │ ◀────────────────── │                                session records, logs,    │
│ every report from   │  day files          │                                replay, heatmap parts      │
│ session records     │                     │ D1: users, orgs, members, projects, keys, saved objects  │
└─────────────────────┘                     └──────────────────────────────────────────────────────────┘
```

| Part | Path | Job |
|---|---|---|
| Worker | `app/worker/` | Router, auth, accounts API, ingest endpoint, data endpoints, AI proxy, daily cron. |
| ProjectDO | `app/worker/do/project.ts` | Per-project hot state. Builds sessions from events, keeps heatmap accumulators, buffers replay, flushes to StoreDO. |
| StoreDO | `app/worker/do/store.ts` | Per project-day archive: closed session records, session event logs, replay frames, heatmap parts. Deletes its own data after the retention period. |
| D1 | `app/migrations/` | Users, organizations, memberships, invitations, projects, refresh tokens, event definitions, funnels, dashboards, subscriptions. |
| Engine | `app/src/engine/` | Pure TypeScript. Turns day files into every report the dashboard shows. Also used by the end-to-end tests. |
| Dashboard | `app/src/` | React app. `/analytics/*`, `/heatmaps/*` and `/ai/*` calls are answered by the engine in the browser. |
| Tracker | `sdk/` | Script tag and npm package. Batches events and replay frames into one upload. Also runs in apps built with web technology (Electron, Tauri, Capacitor, Cordova). |
| App SDKs | `sdks/` | React Native, Flutter, Android and iOS. Each follows the contract in [app-protocol.md](app-protocol.md). |

## Websites and apps

An app is tracked with the machinery that is there for websites: the same upload, sessions, storage and reports. A screen
view is a `$pageview` whose URL is `app://{bundle id}/{screen name}`, a tap is a `$click`, a crash is an `$exception` with `fatal`.
What tells an app apart is the `a` object in its uploads (bundle id, version, platform, framework), and a project has a kind, `web`
or `app`. The kind changes the dashboard's words (screens and taps instead of pages and clicks, `app/src/lib/terms.ts`) and which
reports it opens with: app versions, start times and crashes instead of referrers and Web Vitals.

Two consequences to know when reading the code:

- In an app's session record, the `br` field holds the app version, so every report by browser is a report by version there.
- Pictures for heatmaps and replay use the web replay format. React Native sends the screen as positioned elements; Android,
  iOS and Flutter send a small picture of it as an `<img>` in an otherwise empty document.

## The session record

Everything the dashboard shows, apart from heatmaps, is computed from one record per session. The ProjectDO builds it
as events arrive and writes it once, when the session ends (30 minutes without events, or 24 hours in total).

It holds ids (session, visitor, user), times, engaged time, whether the visitor is new, the visitor's first-seen time
(for retention), country, device, browser, OS, channel, referrer and UTM tags, and lists of pageviews (path, time
offset, engaged time, scroll depth, fold, page height, Web Vitals, load timings), custom events with properties,
errors, failed resources, rage/dead click elements, and forms started/submitted.

Each record also carries the visitor's details, shown on the session page:

- `gx`, from Cloudflare's lookup of the connecting IP: IP address (unless the site turns "Store IP addresses" off),
  city, region, postal code, the city's coordinates, timezone, network owner and AS number, continent, and a flag
  when the network belongs to a hosting, cloud or VPN provider.
- `dx`, from the tracker: screen and window size, pixel ratio, colour depth, GPU (WebGL renderer), CPU cores,
  memory, touch points, languages, timezone, dark mode, reduced motion, connection type and speed, visit number, and
  in Chromium browsers the client hints (device model, OS version, architecture, full browser version). Browser and
  OS versions from the user agent are kept as a fallback. The first value seen for each field wins. App SDKs add the
  manufacturer, form factor, font scale, mobile carrier, battery level and whether it is an emulator.
- `ax`, for apps: bundle id, version, build, platform, framework, SDK version and the store it was installed from. `st` is the
  time from launch to the first screen, `cr` the number of crashes.

Its exact shape is `SessionRecord` in `app/shared/model.ts`.

Heatmap data is kept separately because it is large and only needed on the heatmap page: per page and device,
aggregated click cells (element selector + position inside the element, plus page position), mouse-movement cells,
scroll-depth reach counts, and a few sessions with replay to use as the page background.

## Data flow

**Ingest.** The tracker sends one `POST /i` every 15 seconds while a visitor is active, and one beacon when the page
is hidden. The body is a JSON line (events) followed by optional replay frames that were gzip-compressed in the
browser. The Worker parses only the JSON line, adds device, browser, OS, channel and country, and passes everything
to the project's DO in one call. The response carries the project's tracker settings, which the tracker caches for a
day; only a first visit sends one extra, empty request to fetch them before anything about the visitor is sent.

Upload body, byte by byte:

```
{"k":"<project key>","v":"<visitor id>","fs":<first seen ms>,"t":<client clock ms>,"rs":"<session of the frames>","e":[...]}

[u32 frame index][u32 length][payload] [u32 index][u32 length][payload] ...      (big-endian; may be empty)
```

Events use short keys (`n` name, `u` uuid, `t` time, `s` session, `p` pageview, `url`, `r` referrer, `pr` props...). App SDKs
add `a` (the app) and `d` (the device) to the first line; the web tracker sends `d` as well.
A frame's payload is a gzip-compressed JSON array of replay events; when the high bit of the index is set it is plain
JSON (used in the unload beacon, where there is no time to compress). The Worker never decompresses frames: it counts
them, checks the framing and stores them as they are. The replay event format itself is in
[replay-format.md](replay-format.md).

Session ids start with the session's start time in base 36 (`mxgays9k-1cdbfece2a6d`). That lets the server file a
late event (a beacon that arrives after the session was closed and saved) under the right day: the ProjectDO reads
the closed session back from that day's StoreDO, applies the event and saves it again. Clocks more than two minutes
off are corrected using the `t` field; timestamps more than 10 minutes ahead or 3 days old are replaced by the
arrival time.

**ProjectDO.** Single-threaded per project, so there are no races. It drops duplicate events, updates the open
session, updates heatmap accumulators and appends replay frames to the session's buffer. An alarm runs at most once a
minute while there is unsaved data:

- sessions idle for 30 minutes are closed: the record and the full event log go to `StoreDO(project, day)`;
- replay buffers over 256 KB, older than 5 minutes, or belonging to closed sessions go to the StoreDO;
- heatmap accumulators are saved every 5 minutes;
- after 30 seconds without any upload everything in memory is saved, so a quiet project holds nothing unsaved.

Each upload is made durable before it is acknowledged, because an idle DO can be evicted (or restarted by a deploy)
before the alarm runs: the sessions it touched are snapshotted (one row each), and its replay chunk and heatmap delta
are appended to `pending_replay` / `pending_heat` in the ProjectDO's SQLite. Those rows are deleted once the StoreDO
has the data; on start-up the ProjectDO rebuilds its buffers from them. Cost: about three row writes per upload (the
tracker uploads every 15 s per active visitor), plus the deletes. The visitor counters (quota, install check) are
saved at most once a minute.

**Reading.** The dashboard asks `GET /api/data/index` for the days that have data and which of them are final, then
requests only the days it doesn't have cached with `GET /api/data/days`. The Worker streams each day straight from the
StoreDOs; for unfinished days it asks the ProjectDO, which adds the still-open sessions.

**Reports.** The engine filters session records by date range and the dashboard filters (device, country, channel,
page, referrer, UTM), then computes the report. Unique visitor counts are exact (a set of visitor ids).

## Write budget, worked example

A site with 2,000 sessions a day, 3 pages per session, 2.5 minutes average:

| Item | Requests / day | Rows written / day |
|---|---|---|
| Tracker uploads (~12 per session) | 24,000 Worker + 24,000 DO | 0 (memory) |
| Open-session snapshots (a row per changed session per minute, deleted on close) | ≤1,440 alarms | ~9,400 |
| Closed sessions (record + log) | in flushes | 4,000 |
| Replay frames (~2 rows per replayed session) | in flushes | 4,000 |
| Heatmap parts (every 5 min, ~10 pages) | in flushes | 2,900 |
| Total | ~24,000 Worker, ~27,000 DO | ~20,000 |

So the free plan covers roughly 6,000–7,000 sessions a day across all projects before Worker requests run out.
Past the limit Cloudflare rejects requests until midnight UTC; the tracker keeps unsent events in `localStorage` and
retries later.

## Deleting a visitor's data

`POST /api/projects/:id/data/delete` (visitor id or user id) is recorded in D1 and handed to the ProjectDO, which
removes the visitor's open sessions at once and then works through the StoreDO days in the background (20 days per
alarm run, to stay inside per-request limits). When it is done it marks the request completed in D1 and bumps the
project's data *epoch*. Dashboards compare the epoch with the one their cached days were downloaded under and drop
stale copies, so deleted data does not linger in a browser cache.

## AI analyst

The model is reached through `POST /api/ai/messages`, a thin proxy: it checks project membership, enforces a daily
limit of 300 model calls per project, and adds the fixed system prompt and tool list from `app/shared/ai.ts` before
calling the Anthropic API with the key held as a Worker secret. The browser runs the tool loop: when the model asks
for a tool (overview, funnel, find sessions...), the engine computes it over the same session records the dashboard
uses and sends back the result. The model never writes queries and never sees raw events, only the output of
whitelisted, project-scoped report functions. Without an `ANTHROPIC_API_KEY` secret, or if the model call fails, a
rules engine answers from the same tools and says so in the answer.

## Security

- **Tenant isolation.** Each project's data lives in its own Durable Objects; there is no shared events table that a
  missing filter could leak from. Every `/api/data/*` request checks the user's membership in D1 before touching a DO.
- **Passwords.** The browser stretches the password with PBKDF2-SHA256 (600,000 rounds, salted with the email) before
  sending it. The server stores `HMAC-SHA256(PEPPER, salt ‖ key)`. Login stays inside the 10 ms CPU budget, an
  attacker with a database copy still faces 600,000 rounds per guess, and without the pepper secret cannot test
  guesses at all.
- **Tokens.** HS256 access tokens (15 minutes) and rotating refresh tokens stored as SHA-256 hashes. Reusing a rotated
  refresh token revokes all of the user's refresh tokens.
- **Privacy.** Enforced in the tracker as before: inputs masked by default, passwords and payment fields always,
  scripts and event handlers never recorded, sensitive URL parameters removed.

## Known limits

- The monthly event counter can lag by up to a minute of events after a restart (it is saved at most once a minute).
- Long date ranges on busy sites download a lot: a 2,000-session day is roughly 1–2 MB of JSON (compressed in
  transit, cached afterwards).
- Heatmaps are filtered by device and date only, not by the other dashboard filters.
- Dashboard filters apply to whole sessions. A page filter keeps sessions that viewed the page (or, with "is not",
  sessions that never did); per-page reports then still show the other pages those sessions visited.
- Retention by identified user dates a user's cohort from their first identified session inside the loaded data, which
  starts at the beginning of the selected range. Visitor retention uses the first-seen time the tracker stores in the
  visitor's browser, so it is not affected.
- Event counts come from each session's timeline, which keeps the first 500 events of a session (custom events: the
  first 200, with properties). Very long sessions are undercounted past that point.
- Scroll depth and cursor movement come from the web tracker only. Native app SDKs report screens, taps, time and errors.
