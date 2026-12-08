# Deployment

## Docker Compose (single host)

```bash
cp .env.example .env
# set JWT_SECRET (required: the API refuses to start in production with the dev secret)
# set PUBLIC_API_URL to the public URL of the API (used in install snippets)
docker compose --profile app up -d --build
```

| Service | Port | Notes |
|---|---|---|
| `web` | 8080 | dashboard (nginx). Build-time `VITE_API_URL` (build arg) points it to the API |
| `api` | 8000 | runs `alembic upgrade head` then uvicorn; ClickHouse migrations run at start-up; serves `/tracker.js` |
| `worker` | — | Redis Stream consumer → ClickHouse; retention + deletion jobs. Scale with `--scale worker=N` |
| `postgres` | 5433 | |
| `clickhouse` | 8123 | |
| `redis` | 6380 | AOF enabled (stream durability) |
| `testsite` | 8090 | optional demo site |

Put a TLS-terminating reverse proxy (Caddy, nginx, Cloudflare, ALB) in front of `api` and `web`. The API
trusts `CF-IPCountry` / `X-Vercel-IP-Country` / `CloudFront-Viewer-Country` for geo only when
`TRUST_PROXY_COUNTRY_HEADER=true`; disable it if the API is directly exposed.

## Production checklist

- `APP_ENV=production`, strong `JWT_SECRET`.
- Replay storage on S3-compatible object storage: `S3_BUCKET`, `S3_ENDPOINT_URL` (for R2/MinIO), credentials.
- Managed PostgreSQL with backups; ClickHouse with persistent volumes (or ClickHouse Cloud: set `CLICKHOUSE_*`).
- Redis with persistence (AOF). The API falls back to direct inserts when Redis is down; dedupe and quotas fail open.
- `ANTHROPIC_API_KEY` to enable the LLM assistant (otherwise rules mode).
- Run more than one worker for throughput / availability; the consumer group shares work and reclaims stuck messages.
- CORS: the API allows any origin without credentials (bearer tokens only), which is required for ingestion from
  customer sites.

## Scaling notes

- Ingestion is stateless; scale API replicas horizontally behind a load balancer.
- ClickHouse: partitioned monthly; ordering keys match the dominant filters (`project_id`, date, event / path).
  Move to a replicated/sharded cluster (`ReplicatedReplacingMergeTree`, shard by `project_id`) when one node is not enough.
- Replay blobs dominate storage; set per-project retention in project settings.

## Free option: dashboard on Cloudflare + backend through a Cloudflare Tunnel

Cloudflare's free plan can host the dashboard (static assets on a Worker) but cannot run the Python API,
PostgreSQL, ClickHouse and Redis (Cloudflare Containers need the Workers Paid plan). The free setup keeps the
backend on your machine and exposes it with a Cloudflare quick tunnel:

```bash
# 1. Backend running locally on :8000 (see README), then open a tunnel (no Cloudflare account needed):
cloudflared tunnel --no-autoupdate --url http://localhost:8000
#    → prints https://<random>.trycloudflare.com

# 2. Restart the API with PUBLIC_API_URL=https://<random>.trycloudflare.com (install snippets use it)

# 3. Build + deploy the dashboard (needs `cf auth login` once):
deploy/cloudflare-dashboard/redeploy.sh https://<random>.trycloudflare.com
#    → https://insightflow-dashboard.<your-subdomain>.workers.dev
```

Limits: the backend is only reachable while your machine, Docker and the tunnel are running, and a quick-tunnel URL
changes every time `cloudflared` restarts (re-run steps 2–3). For a stable URL, create a named tunnel on a domain
you own in Cloudflare (`cloudflared tunnel login` / `create` / `route dns`), which is also free.
