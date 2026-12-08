import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.routes import analytics, auth, ingest, organizations, projects
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.clickhouse import get_ch, run_migrations
from app.db.postgres import engine
from app.db.redis import get_redis

settings = get_settings()
configure_logging(settings.log_level)
log = logging.getLogger("insightflow.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    run_migrations()
    worker = None
    if settings.embedded_worker:
        from app.workers.ingest_worker import WorkerThread

        worker = WorkerThread()
        worker.start()
        log.info("embedded ingest worker started")
    yield
    if worker:
        worker.stop()


app = FastAPI(
    title="InsightFlow API",
    version="0.1.0",
    description="Website intelligence platform: ingestion, analytics, session replay, heatmaps, funnels, retention, AI insights.",
    lifespan=lifespan,
)

# Bearer-token auth (no cookies), so wildcard CORS is safe: browsers never attach credentials
# automatically. Ingestion must accept any customer origin anyway.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    max_age=86400,
)


@app.middleware("http")
async def request_log(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        log.exception("unhandled error", extra={"request_id": rid, "path": request.url.path})
        response = JSONResponse({"detail": "Internal server error", "request_id": rid}, status_code=500)
    response.headers["x-request-id"] = rid
    if not request.url.path.startswith("/ingest"):
        log.info(
            f"{request.method} {request.url.path}",
            extra={"request_id": rid, "path": request.url.path, "status": response.status_code,
                   "duration_ms": round((time.perf_counter() - start) * 1000, 1)},
        )
    return response


for r in (auth.router, organizations.router, projects.router, ingest.router, analytics.router):
    app.include_router(r)


@app.get("/health", tags=["health"])
def health() -> JSONResponse:
    status = {"postgres": "ok", "clickhouse": "ok", "redis": "ok"}
    try:
        with engine.connect() as c:
            c.execute(text("SELECT 1"))
    except Exception as e:  # noqa: BLE001
        status["postgres"] = f"error: {type(e).__name__}"
    try:
        get_ch().query("SELECT 1")
    except Exception as e:  # noqa: BLE001
        status["clickhouse"] = f"error: {type(e).__name__}"
    try:
        get_redis().ping()
    except Exception as e:  # noqa: BLE001
        status["redis"] = f"error: {type(e).__name__}"
    ok = all(v == "ok" for v in status.values())
    return JSONResponse({"status": "ok" if ok else "degraded", **status}, status_code=200 if ok else 503)
