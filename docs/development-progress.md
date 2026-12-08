# Development progress

Status as of 2026-12-08. "Verified" means exercised by an automated test against the real stack
(PostgreSQL 17, ClickHouse 25.8, Redis 7, real Chromium) — not mocks.

## Test suites

| Suite | Command | Result |
|---|---|---|
| Backend integration (pytest) | `cd backend && .venv/Scripts/python -m pytest` | 7 passed |
| SDK unit (vitest + jsdom) | `cd sdk && npm test` | 23 passed (incl. 9 replay round-trip / privacy) |
| End-to-end (Playwright) | `cd e2e && npx playwright test` | 16 passed (13 visitor/backend + 3 dashboard UI) |
| Frontend type-check + build | `cd frontend && npm run build` | passes |

## Capability status

| # | Capability | Status | Evidence |
|---|---|---|---|
| 1 | Tracking SDK (script tag + npm), SPA routing, batching, beacon, retry, sampling, consent, DNT | Verified | e2e: SPA test checks 5 exact pageview paths; vitest: consent gating, excludeEvents/beforeSend, identity rotation (30 min / 24 h) |
| 2 | Ingestion pipeline (key auth, dedupe, quota, bot filter, enrichment, Redis Stream, worker) | Verified | pytest + e2e (channels email/organic/social, device mobile/desktop, UTM) |
| 3 | Web analytics: overview, traffic, pages, engagement, forms | Verified | e2e: visitors = 7, returning > 0, conversion > 0, form starts/submits/abandons |
| 4 | Engaged time excluding background/idle | Verified | e2e: 6 s hidden-tab period excluded from engaged time |
| 5 | Frustration signals (rage, dead, errors, resource errors, quick-back) | Verified (quick-back: unit-level logic only) | e2e: exactly 1 rage burst, ≥1 dead click, JS error message, failed image URL |
| 6 | Session replay (own recorder → chunked gzip upload → blob store → reassembly → own player) | Verified | e2e: multi-page session has ≥3 full snapshots; **card number, password and email absent from replay payload**; dashboard mounts the player |
| 7 | Heatmaps (click / scroll / movement, element-relative coords, DOM snapshot background) | Verified | e2e: 5 clicks on the promo button with ex ∈ (0.3, 0.7); mobile scroll depth; movement points; canvas renders in dashboard |
| 8 | Funnels (windowFunnel, breakdown, step times), retention (visitor / user), journeys (Sankey) | Verified | e2e: funnel counts [2,1,1]; cohort sizes 7 (visitors) / 1 (identified users); pricing → signup path |
| 9 | Performance (Web Vitals p75, page load, errors, failed resources) | Verified | e2e |
| 10 | AI assistant + insights | Rules mode verified; **LLM mode not run** (no `ANTHROPIC_API_KEY` in this environment) | e2e: "Show sessions containing rage clicks" returns the frustrated session with evidence |
| 11 | Multi-tenancy, roles, invitations, API keys, refresh-token rotation, visitor data deletion | Verified | pytest: tenant isolation (404 across orgs), role enforcement, refresh reuse detection, deletion |
| 12 | Dashboard UI (13 nav sections, filters, date ranges, CSV export, settings, dashboards) | Verified to load real data without API errors / error states on every route | e2e `2-dashboard.spec.ts` + screenshots in `e2e/test-results/` |
| 13 | Docker images (api/worker, web) | Built; API container verified | `docker compose --profile app build` succeeds; API container ran migrations, `/health` all ok, served `tracker.js` |

## Bugs found by the test harness and fixed

- `Tracker.page()` method was shadowed by a `page` state property (esbuild duplicate-member warning) — renamed state.
- Bot regex flagged `HeadlessChrome`; tightened so real headless browsers aren't dropped (bots still filtered by UA tokens).
- Chromium reports a different `navigator.userAgent` during `pagehide`, so unload beacons were classified with the
  wrong device. The SDK now captures the UA once and sends it in the batch body; the API prefers it.
- Returning-visitor flow: the stored session was aged from a tracked page whose unload handler refreshed it; the test
  now ages it from an untracked document (behaviour of the SDK was correct).

## Open items / not yet verified

- **LLM assistant path** — implemented (Claude tool loop with strict `final_answer` tool, server-side fallback) but not
  executed here; requires `ANTHROPIC_API_KEY`.
- **Billing** — `subscriptions` table and quota enforcement exist; no payment provider is integrated (UI shows
  "Billing provider not configured").
- **Email delivery** for invitations — invitations are accepted on registration; no email is sent.
- **S3 blob store** — implemented via boto3, exercised only with the local-filesystem store.
- **Replay player seeking / heatmap over snapshot** were checked visually from screenshots, not with pixel assertions.
- Dead-click counting counts every unanswered click in a rage burst (5 dead + 1 rage for one burst); consider
  suppressing dead clicks that are part of a rage burst.
- ClickHouse is single-node; replicated/sharded engines are documented but not configured.

## Replay engine (replaces rrweb)

Recorder and player written from scratch in `sdk/src/replay/` (format: `docs/replay-format.md`).

- `recorder.js` bundle: 192.5 KB → 9.9 KB (61.6 → 4.5 KB gzip).
- Unit tests (`sdk/test/replay.test.ts`, 9 tests): record real DOM changes in jsdom (inserts, removals, moves,
  nested inserts between new siblings, text, attributes, CSSOM `insertRule`, SVG), replay into a fresh document and
  require **identical body HTML**; masking of typed values, passwords, card and email fields (also with
  `maskAllInputs: false`), blocked elements and masked text; radio-group state; seeking backwards.
- E2E: real multi-page sessions recorded in Chromium, reassembled by the API, rendered by the dashboard player (page
  text present in the replay iframe, playback advances) and used as the heatmap background; card/password/email never
  appear in stored events. Verified on the Cloudflare-deployed dashboard as well.
- Known limits: shadow DOM, canvas/WebGL content, cross-origin iframes and `:hover` styles are not reproduced;
  programmatic `input.value = …` without an input event is not captured; recordings made with the old rrweb-based
  recorder are reported as "unsupported format".
