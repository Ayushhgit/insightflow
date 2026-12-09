# Development progress

Status as of 2026-12-09, after the move to Cloudflare (see [architecture.md](architecture.md)). "Verified" means
exercised by an automated test against real code paths: the real Workers runtime (workerd) for the server, real
Chromium for visitors and the dashboard. No mocks of our own code.

## Test suites

| Suite | Command | Result |
|---|---|---|
| SDK unit (vitest + jsdom) | `cd sdk && npm test` | 27 passed: tracker and upload format, identity, DOM helpers, replay round-trip and privacy |
| Engine (vitest, Node) | `cd app && npm run test:engine` | 16 passed: every report computed from session records built by the real sessionizer, values checked by hand |
| Worker + Durable Objects (vitest in workerd) | `cd app && npm run test:worker` | 13 passed: auth, tenancy, ingest, sessions, replay, restarts, late events, deletion, quota |
| End-to-end, local (Playwright) | `cd e2e && npx playwright test` | 16 passed against `cf dev` |
| End-to-end, deployed | `APP_URL=https://insightflow.<subdomain>.workers.dev npx playwright test` | 16 passed against the live Worker on the free plan |
| Type-check + build | `cd app && npm run build` | passes |

## Capability status

| # | Capability | Status | Evidence |
|---|---|---|---|
| 1 | Tracking SDK (script tag + npm), SPA routing, batching, beacon, retry, sampling, consent, DNT | Verified | e2e: SPA test checks exact pageview paths; vitest: upload format, cached config, unknown key shuts the tracker down, consent gating, excludeEvents/beforeSend, retry after network failure |
| 2 | Ingestion (key auth, dedupe, quota, bot filter, allowed hosts, enrichment) | Verified | worker tests; e2e channels (email, organic, social), devices, UTM |
| 3 | Sessions built at ingest; open sessions survive DO restarts; late events reopen saved sessions | Verified | worker tests "keeps open sessions across an alarm and a restart", "reopens a saved session when a late event arrives" |
| 4 | Web analytics: overview, traffic, pages, engagement, forms | Verified | engine tests; e2e: visitor counts, returning visitors, conversion, form starts/submits/abandons |
| 5 | Engaged time excluding background/idle | Verified | e2e: 6 s hidden-tab period excluded |
| 6 | Frustration signals (rage, dead, errors, failed resources, quick-back) | Verified, except quick-back (implemented, no test produces one) | e2e: one rage burst, dead clicks, JS error, failed image (also one that failed before the tracker loaded) |
| 7 | Session replay (own recorder → gzip frames in the browser → StoreDO → own player) | Verified | worker test: frames stored and served byte for byte; e2e: multi-page replay reassembles, card number, password and email absent from stored frames; player renders in the dashboard |
| 8 | Heatmaps (click / scroll / movement, element-relative coordinates, snapshot background) | Verified | engine tests; e2e: promo-button clicks land inside the element, mobile scroll depth, movement, canvas drawn over the captured page |
| 9 | Funnels, retention (visitor / user), journeys | Verified | engine tests with hand-computed counts; e2e funnel and pricing → signup path |
| 10 | Performance (Web Vitals p75, page load, errors, failed resources) | Verified | engine test; e2e |
| 11 | AI analyst + insights | Rules mode verified; **model mode not run** (no `ANTHROPIC_API_KEY` here) | e2e: "sessions with rage clicks" returns the frustrated session with evidence; Worker proxy route tested for status and missing-key behaviour |
| 12 | Multi-tenancy, roles, invitations, API keys, refresh-token rotation, visitor deletion | Verified | worker tests: cross-tenant 404s, role checks, refresh reuse detection, deletion bumps the cache epoch |
| 13 | Dashboard UI (all sections, filters, date ranges, CSV export, settings, dashboards) | Verified to load real data without errors on every route | e2e `2-dashboard.spec.ts`, locally and on the deployment |
| 14 | Deployment on the Cloudflare free plan | Done | `cf deploy` + D1 migration; health check and full e2e suite against the live URL |

## Bugs found by the tests and fixed (Cloudflare rebuild)

- The tracker missed images that failed before it started listening. It now checks `document.images` at start-up
  and skips images whose resource timing shows a successful response.
- jsdom has no `Blob.stream()`; frame compression now goes through `new Response(blob).body`, which works in both
  browsers and tests.
- `import.meta.env` is undefined when the engine runs under Playwright (Node); the API client tolerates that.
- `cf d1 migrations apply` accepts only real database ids, so local migrations go through `cf dev`'s local explorer
  API (`app/scripts/migrate-local.mjs`), with the same bookkeeping table.

## Open items / not yet verified

- **Model mode of the AI analyst**: implemented (Worker proxy, tool loop in the browser over the engine) but not run
  here; needs an `ANTHROPIC_API_KEY` secret.
- **Billing**: quota enforcement exists; no payment provider is integrated.
- **Email delivery** for invitations: invitations are accepted on registration; no email is sent.
- **Replay player seeking and the heatmap overlay** were checked from screenshots, not pixel assertions.
- Dead-click counting counts every unanswered click in a rage burst; consider suppressing dead clicks that are part of
  a rage burst.
- Large date ranges on busy sites: day files are downloaded once and cached, but the first load of a long range on a
  site with thousands of daily sessions takes a few seconds.

## Replay engine

Recorder and player written from scratch in `sdk/src/replay/` (format: [replay-format.md](replay-format.md)).

- `recorder.js`: 10 KB, loaded only when replay is on for the session.
- Unit tests record real DOM changes in jsdom (inserts, removals, moves, nested inserts, text, attributes, CSSOM
  `insertRule`, SVG), replay them into a fresh document and require identical body HTML; masking of typed values,
  passwords, card and email fields (also with `maskAllInputs: false`), blocked elements and masked text; radio-group
  state; seeking backwards.
- Known limits: shadow DOM, canvas/WebGL content, cross-origin iframes and `:hover` styles are not reproduced;
  programmatic `input.value = …` without an input event is not captured.
