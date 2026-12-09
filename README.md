# InsightFlow

Website intelligence and product analytics in one place: traffic and engagement analytics, session replay,
click / scroll / movement heatmaps, frustration signals (rage clicks, dead clicks, quick-backs, JS errors),
funnels, retention, user journeys, Core Web Vitals, and an AI analyst that answers questions from your real data.

Multi-tenant (organizations → projects), privacy-first (inputs masked by default, passwords and payment fields
always), and it runs entirely on Cloudflare's free plan: one Worker, two Durable Object classes and a D1 database.
There is no server, queue or analytics database to operate. How that works: [docs/architecture.md](docs/architecture.md).

## Quick start (local)

Prerequisites: Node 22.

```bash
cd sdk && npm install && npm run build && cd ..   # also copies tracker.js and recorder.js into app/public
cd app && npm install
cp .dev.vars.example .dev.vars
npx cf dev -- --port 5190 --strictPort              # http://localhost:5190
npm run db:migrate:local -- http://localhost:5190    # in a second terminal, first run only
```

Register in the dashboard, create a project, and paste the snippet from **Settings → Tracking** into your site:

```html
<script async src="http://localhost:5190/tracker.js" data-project-id="if_your_key"></script>
```

To deploy to your own Cloudflare account, see [docs/deployment.md](docs/deployment.md).

## Tests

```bash
cd sdk && npm test       # tracker, identity, upload format, replay recorder/player (vitest + jsdom)
cd app && npm test       # analytics engine (Node) + Worker and Durable Objects in workerd
cd e2e && npm install && npx playwright install chromium && npx playwright test
#   real Chromium visitors on testsite/ → tracker → Worker/DOs → the dashboard's engine → dashboard UI checks
#   (starts the test site on :8090 and `cf dev` on :5190; set APP_URL to run against a deployment)
```

## Repository layout

| Path | What |
|---|---|
| `app/` | The Cloudflare project: React dashboard (`src/`), analytics engine (`src/engine/`), Worker and Durable Objects (`worker/`), code shared by both (`shared/`), D1 migrations |
| `sdk/` | `@insightflow/tracker` (script tag + npm) and the replay engine (recorder + player, `src/replay`) |
| `testsite/` | Demo store instrumented with the real snippet |
| `e2e/` | Playwright end-to-end suite |
| `docs/` | Architecture, schema, API reference, SDK install, deployment, research |

## Documentation

- [Architecture](docs/architecture.md) · [Database schema](docs/database-schema.md) · [API reference](docs/api-reference.md)
- [SDK installation](docs/sdk-installation.md) · [Deployment](docs/deployment.md) · [Replay format](docs/replay-format.md)
- Research: [competitors](docs/competitor-analysis.md), [feature matrix](docs/feature-matrix.md), [UX](docs/ux-research.md),
  [technical](docs/technical-research.md), [opportunities](docs/product-opportunities.md),
  [reverse-engineering findings](docs/reverse-engineering-findings.md)
- The first, server-based design (FastAPI, ClickHouse, PostgreSQL, Redis): [docs/architecture-v1-server.md](docs/architecture-v1-server.md)

## AI analyst

With an `ANTHROPIC_API_KEY` Worker secret, questions go to Claude (`claude-opus-5-5`), which can call a fixed set of
project-scoped report functions; the dashboard runs those functions over the same data its charts use. The model
never writes queries or sees raw events, and every answer lists the tool calls its figures came from. Without a key,
a rules engine answers from the same functions.
