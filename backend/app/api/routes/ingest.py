"""Public ingestion endpoints (authenticated by project public key) and SDK delivery."""
import gzip
import json
import logging
import re
import uuid
import zlib
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

from app.api.deps import client_ip
from app.core.config import get_settings
from app.core.ratelimit import check_rate_limit
from app.db.blobstore import get_blobstore
from app.db.clickhouse import REPLAY_COLUMNS, get_ch
from app.services.ingest import ingest_events, resolve_project

log = logging.getLogger(__name__)
router = APIRouter(tags=["ingest"])

SDK_FILES = {"tracker.js", "recorder.js"}
SAFE_ID = re.compile(r"^[A-Za-z0-9_\-]{1,100}$")


def _sdk_dir() -> Path:
    p = Path(get_settings().sdk_dist_dir)
    if not p.is_absolute():
        p = (Path(__file__).resolve().parents[3] / p).resolve()
    return p


@router.get("/tracker.js", include_in_schema=False)
def tracker_js() -> FileResponse:
    return _sdk_file("tracker.js")


@router.get("/recorder.js", include_in_schema=False)
def recorder_js() -> FileResponse:
    return _sdk_file("recorder.js")


def _sdk_file(name: str) -> FileResponse:
    path = _sdk_dir() / name
    if name not in SDK_FILES or not path.is_file():
        raise HTTPException(404, f"{name} not built. Run `npm run build` in sdk/.")
    return FileResponse(
        path, media_type="application/javascript",
        headers={"Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*"},
    )


async def _read_body(request: Request) -> Any:
    s = get_settings()
    raw = await request.body()
    if len(raw) > s.max_ingest_body_bytes:
        raise HTTPException(413, "Payload too large")
    if request.headers.get("content-encoding", "").lower() == "gzip" or raw[:2] == b"\x1f\x8b":
        try:
            raw = gzip.decompress(raw)
        except (OSError, zlib.error, EOFError):
            raise HTTPException(400, "Invalid gzip body") from None
        if len(raw) > s.max_ingest_body_bytes * 8:
            raise HTTPException(413, "Payload too large")
    try:
        return json.loads(raw)
    except ValueError:
        raise HTTPException(400, "Body must be JSON") from None


def _headers(request: Request) -> dict[str, str]:
    return {k.lower(): v for k, v in request.headers.items()} if get_settings().trust_proxy_country_header else {}


def _require_key(body: Any) -> str:
    if not isinstance(body, dict) or not isinstance(body.get("api_key"), str):
        raise HTTPException(400, "api_key is required")
    return body["api_key"]


@router.get("/ingest/config/{public_key}")
def sdk_config(public_key: str) -> JSONResponse:
    project = resolve_project(public_key)
    if project is None:
        raise HTTPException(404, "Unknown project key")
    st = project["settings"]
    keys = (
        "replay_enabled", "replay_sample_rate", "sample_rate", "capture_clicks", "capture_scroll", "capture_mousemove",
        "capture_errors", "capture_performance", "mask_all_inputs", "mask_all_text", "mask_selectors", "block_selectors",
        "respect_dnt", "require_consent",
    )
    return JSONResponse({k: st.get(k) for k in keys}, headers={"Cache-Control": "public, max-age=60"})


async def _ingest(request: Request, events: list[Any], key: str, body_ua: str | None = None) -> dict:
    check_rate_limit(f"ingest:{key}", get_settings().rate_limit_ingest_per_minute)
    check_rate_limit(f"ingest-ip:{client_ip(request)}", 1200)
    # The SDK sends navigator.userAgent in the body: beacon/keepalive requests can be issued by the
    # browser process after unload, and some environments don't apply UA overrides there. Both values
    # are client-supplied, so the body value is no less trustworthy than the header.
    ua = (body_ua or request.headers.get("user-agent", ""))[:1000]
    try:
        res = ingest_events(key, events, ua, _headers(request))
    except PermissionError:
        raise HTTPException(401, "Unknown project key") from None
    if res.reason == "monthly event quota exceeded":
        raise HTTPException(429, res.reason)
    return res.model_dump(exclude_none=True)


@router.post("/ingest/batch")
async def ingest_batch(request: Request) -> dict:
    body = await _read_body(request)
    key = _require_key(body)
    events = body.get("events")
    if not isinstance(events, list):
        raise HTTPException(400, "events must be an array")
    ua = body.get("ua") if isinstance(body.get("ua"), str) else None
    return await _ingest(request, events, key, ua)


@router.post("/ingest/events")
async def ingest_single(request: Request) -> dict:
    body = await _read_body(request)
    key = _require_key(body)
    if not isinstance(body.get("event"), dict):
        raise HTTPException(400, "event must be an object")
    return await _ingest(request, [body["event"]], key)


@router.post("/ingest/sessions")
async def ingest_sessions(request: Request) -> dict:
    """Session lifecycle events ($session_start / $session_end / $identify) - same pipeline as batch."""
    return await ingest_batch(request)


@router.post("/ingest/replay")
async def ingest_replay(request: Request) -> dict:
    body = await _read_body(request)
    key = _require_key(body)
    check_rate_limit(f"replay:{key}", get_settings().rate_limit_ingest_per_minute)
    project = resolve_project(key)
    if project is None:
        raise HTTPException(401, "Unknown project key")
    if not project["settings"].get("replay_enabled", True):
        return {"stored": False, "reason": "replay disabled"}
    session_id, visitor_id = str(body.get("session_id", "")), str(body.get("visitor_id", ""))
    if not SAFE_ID.match(session_id) or not SAFE_ID.match(visitor_id):
        raise HTTPException(400, "invalid session_id/visitor_id")
    try:
        chunk_index = int(body.get("chunk_index", 0))
    except (TypeError, ValueError):
        raise HTTPException(400, "chunk_index must be an integer") from None
    events = body.get("events")
    if not isinstance(events, list) or not events or len(events) > 20000:
        raise HTTPException(400, "events must be a non-empty array (max 20000)")
    events = [e for e in events if isinstance(e, dict) and isinstance(e.get("type"), int) and isinstance(e.get("timestamp"), (int, float))]
    if not events:
        raise HTTPException(400, "no valid replay events")
    ts = [int(e["timestamp"]) for e in events]
    blob_key = f"replay/{project['id']}/{session_id}/{chunk_index:06d}.json.gz"
    size = get_blobstore().put_json(blob_key, events)
    row = [
        uuid.UUID(project["id"]), session_id, visitor_id, max(0, chunk_index),
        datetime.fromtimestamp(min(ts) / 1000, tz=timezone.utc), datetime.fromtimestamp(max(ts) / 1000, tz=timezone.utc),
        len(events), size, blob_key, 1 if any(e["type"] == 2 for e in events) else 0, str(body.get("url", ""))[:2048],
    ]
    get_ch().insert("replay_chunks", [row], column_names=REPLAY_COLUMNS)
    return {"stored": True, "bytes": size}
