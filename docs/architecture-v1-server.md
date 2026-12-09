# InsightFlow architecture

```
 Website (any domain)                         InsightFlow
┌──────────────────────┐   POST /ingest/batch   ┌───────────────────────────── API (FastAPI) ─────────────────────────────┐
│ tracker.js  (11 KB gz)│──────────────────────▶│ auth by project public key → validate → bot filter → dedupe (Redis    │
│  autocapture, vitals, │   text/plain JSON,    │ SETNX uuid) → monthly quota (Redis) → enrich (UA, channel, UTM, geo) │
│  engagement, frustr.  │   fetch keepalive /   │ → XADD insightflow:ingest  (fallback: direct insert if Redis down)   │
│ recorder.js (lazy,    │   sendBeacon          │                                                                       │
│  own engine, 4.5 KB gz)│──POST /ingest/replay─▶│ gzip chunk → blob store (local FS or S3) + replay_chunks index row    │
└──────────────────────┘                        └───────────────┬───────────────────────────────────────────────────────┘
                                                                │ XREADGROUP / XAUTOCLAIM (consumer group)
                                                      ┌─────────▼─────────┐
                                                      │ ingest worker     │ batch insert (≤500 rows / 1 s)
                                                      └─────────┬─────────┘
                       ┌────────────────────────────────────────▼──────────────────────────────────────┐
                       │ ClickHouse: events · heatmap_points · replay_chunks · session_summaries (MV)  │
                       └────────────────────────────────────────▲──────────────────────────────────────┘
 Dashboard (React SPA) ──── Bearer JWT ───▶ /analytics/* /heatmaps/* /ai/* ──┘     PostgreSQL: users, orgs,
                                            /auth/* /organizations/* /projects/* ──▶ memberships, projects, keys,
                                                                                    funnels, dashboards, deletion requests
```

## Components

| Component | Path | Responsibility |
|---|---|---|
| Tracking SDK | `sdk/` | `@insightflow/tracker`. Script-tag IIFE (`dist/tracker.js`) and npm ESM/CJS builds. Lazy replay recorder (`dist/recorder.js`). |
| API | `backend/app/main.py`, `backend/app/api/routes/*` | REST API: auth, orgs, projects, ingestion, analytics, heatmaps, AI. Serves `tracker.js` / `recorder.js`. |
| Ingest pipeline | `backend/app/services/ingest.py`, `backend/app/workers/ingest_worker.py` | Validation, enrichment, Redis Stream buffering, batched ClickHouse writes, retention + deletion jobs. |
| Analytics services | `backend/app/services/analytics/*` | One module per domain (web, sessions, events, heatmaps, funnels, retention, journeys, performance). Parameterised ClickHouse SQL only. |
| AI | `backend/app/services/ai/*` | Whitelisted tools over the analytics services, Claude tool loop, deterministic rules fallback, insight generation. |
| Dashboard | `frontend/` | React + TS + Vite + Tailwind + shadcn-style UI, Recharts, TanStack Query, InsightFlow replay player (shared with the SDK), canvas heatmaps. |
| Test website | `testsite/` | Fictional store wired with the real snippet. |
| E2E | `e2e/` | Playwright: simulated visitors → backend assertions → dashboard UI checks. |

## Key design decisions

- **Two stores.** PostgreSQL holds transactional/tenant data (small, relational, needs constraints). ClickHouse holds
  every behavioural event (append-only, columnar, aggregates millions of rows per second).
- **Redis Streams between API and ClickHouse.** The API acknowledges a batch after `XADD`, so ClickHouse slowness or
  restarts don't lose events; the worker inserts in large batches (ClickHouse prefers few large inserts). Consumer
  groups + `XAUTOCLAIM` recover messages from crashed workers. If Redis is unavailable the API inserts directly.
- **Idempotency.** Every event carries a client UUID. Redis `SETNX` (24 h) drops retries; `ReplacingMergeTree`
  de-duplicates anything that slips through at merge time.
- **Sessions are computed at query time** from raw events (`session_cte`), with a materialised
  `session_summaries` AggregatingMergeTree for the fast session list. Rules: 30 min inactivity, 24 h maximum.
- **Engaged time** is measured client-side (tab visible AND input within 30 s) and sent as deltas on
  `$engagement` heartbeats (15 s) and `$pageleave`, so summing never double-counts and background tabs never count.
- **Tenant isolation.** Every analytics query is built through `QueryCtx`, which always injects
  `project_id = {pid}`; the project is resolved from the authenticated user's membership (non-members get 404).
  Ingestion resolves the project only from its public key.
- **Replay engine.** Recorder and player are our own (`sdk/src/replay/`, format in [replay-format.md](replay-format.md)):
  DOM snapshot with numeric node ids, MutationObserver batches, CSSOM rule changes, input, scroll, pointer and
  clicks; privacy (masking, blocking, no scripts / handlers) is applied in the browser before upload. The player
  rebuilds pages in a script-less sandboxed iframe; the dashboard imports it from the SDK source.
- **Replay storage.** Replay events are chunked in the browser (5 s / 500 events), gzipped, stored as blobs
  (`replay/{project}/{session}/{chunk}.json.gz`); ClickHouse only keeps the index. Chunk indices are per-session and
  persisted in `localStorage`, so multi-page sessions reassemble in order.
- **Heatmaps** store page-absolute coordinates *and* element-relative coordinates (`ex`, `ey` ∈ [0,1]) plus a CSS
  selector. Rendering re-anchors clicks to the element in the captured DOM snapshot, so heatmaps stay correct across
  viewport widths. Snapshots come from replay (first full snapshot for the path + device).
- **AI never writes SQL.** The model can only call whitelisted functions with JSON-schema validated arguments; each
  function runs the same project-scoped analytics code as the dashboard. Every number in an answer is traceable to a
  tool result (returned as `evidence`). Without an API key a deterministic rules engine answers the same questions.

## Request flow: a click

1. Visitor clicks → SDK `$click` (x/y, ex/ey, selector, label without input values) and, if applicable,
   `$rageclick` (≥3 clicks, ≤1 s, ≤30 px; emitted once per burst) / `$deadclick` (no DOM mutation, navigation,
   scroll or selection within 1 s).
2. Batched every 5 s (or 50 events) → `POST /ingest/batch`; on `pagehide` → `sendBeacon` (≤60 KB chunks); failures are
   retried with exponential backoff and persisted to `localStorage`.
3. API → Redis Stream → worker → `events` + `heatmap_points`; `session_summaries_mv` updates the session row.
4. Dashboard `/heatmaps/clicks` aggregates by selector + rounded position; `/analytics/sessions?has_rage=true` lists the session.
