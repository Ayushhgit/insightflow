# InsightFlow

Website intelligence and product analytics in one place: traffic and engagement analytics, session replay,
click / scroll / movement heatmaps, frustration signals (rage clicks, dead clicks, quick-backs, JS errors),
funnels, retention, user journeys, Core Web Vitals, and an AI analyst that answers questions from your real data.

Multi-tenant (organizations → projects), privacy-first (inputs masked by default, passwords and payment fields always),
and self-hostable with Docker Compose.

## Quick start (local development)

Prerequisites: Docker, Python 3.11, Node 22.

```bash
# 1. Infrastructure (PostgreSQL :5433, ClickHouse :8123, Redis :6380)
docker compose up -d postgres clickhouse redis

# 2. Tracking SDK (the API serves sdk/dist/tracker.js)
cd sdk && npm install && npm run build && cd ..

# 3. API (+ embedded ingest worker)
cd backend
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt   # (bin/pip on macOS/Linux)
.venv/Scripts/alembic upgrade head
.venv/Scripts/uvicorn app.main:app --port 8000
cd ..

# 4. Dashboard
cd frontend && npm install && npm run dev      # http://localhost:5173
```

Register in the dashboard, create a project, and paste the snippet from **Settings → Tracking** into your site:

```html
<script async src="http://localhost:8000/tracker.js" data-project-id="if_your_key"></script>
```

Full stack in containers: `cp .env.example .env` (set `JWT_SECRET`), then `docker compose --profile app up -d --build`
(dashboard on :8080, API on :8000). See [docs/deployment.md](docs/deployment.md).

## Tests

```bash
cd backend && .venv/Scripts/python -m pytest        # API integration tests against real PG / ClickHouse / Redis
cd sdk && npm test                                   # SDK unit tests (vitest + jsdom)
cd e2e && npm install && npx playwright install chromium && npx playwright test
#   real Chromium visitors on testsite/ → tracker → API → ClickHouse → analytics API assertions → dashboard UI checks
#   (needs the API on :8000; starts the test site on :8090 and the dashboard dev server on :5173)
```

## Repository layout

| Path | What |
|---|---|
| `backend/` | FastAPI API, ingest worker, analytics + AI services, Alembic migrations, pytest |
| `sdk/` | `@insightflow/tracker` (script tag + npm), own replay engine (recorder + player, `src/replay`), vitest |
| `frontend/` | React dashboard |
| `testsite/` | Demo store instrumented with the real snippet |
| `e2e/` | Playwright end-to-end suite |
| `docs/` | Research, architecture, schema, API reference, SDK install, deployment, progress |

## Documentation

- [Architecture](docs/architecture.md) · [Database schema](docs/database-schema.md) · [API reference](docs/api-reference.md)
- [SDK installation](docs/sdk-installation.md) · [Deployment](docs/deployment.md) · [Development progress](docs/development-progress.md)
- Research: [competitors](docs/competitor-analysis.md), [feature matrix](docs/feature-matrix.md), [UX](docs/ux-research.md),
  [technical](docs/technical-research.md), [opportunities](docs/product-opportunities.md),
  [reverse-engineering findings](docs/reverse-engineering-findings.md)

## AI assistant

Set `ANTHROPIC_API_KEY` to use Claude (`claude-opus-5-5`) with a tool loop over whitelisted, project-scoped analytics
functions. Without a key, a deterministic rules engine answers the supported question types from the same functions.
The model never runs SQL, and every figure in an answer is returned with the tool evidence it came from.
