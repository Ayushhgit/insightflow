"""Redis Streams consumer: drains enriched rows into ClickHouse in batches.

Run standalone:  python -m app.workers.ingest_worker
At-least-once: messages are XACKed only after a successful ClickHouse insert; pending messages from
crashed consumers are reclaimed with XAUTOCLAIM. Duplicates collapse via ReplacingMergeTree(uuid).
Also runs periodic data-retention enforcement and queued deletion requests.
"""
from __future__ import annotations

import json
import logging
import os
import signal
import socket
import threading
import time
from datetime import datetime, timedelta, timezone

import redis
from sqlalchemy import select

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.clickhouse import get_ch, run_migrations
from app.db.postgres import SessionLocal
from app.db.redis import get_redis
from app.models import DataDeletionRequest, Project
from app.services.ingest import deserialize_event_row, deserialize_heat_row, insert_rows

log = logging.getLogger("insightflow.worker")
RETENTION_EVERY_S = 3600


def _ensure_group(r: redis.Redis, stream: str, group: str) -> None:
    try:
        r.xgroup_create(stream, group, id="0", mkstream=True)
    except redis.ResponseError as e:
        if "BUSYGROUP" not in str(e):
            raise


def _process(r: redis.Redis, stream: str, group: str, messages: list) -> int:
    ev_rows, heat_rows, ids = [], [], []
    for msg_id, fields in messages:
        ids.append(msg_id)
        try:
            payload = json.loads(fields["p"])
            ev_rows.extend(deserialize_event_row(x) for x in payload.get("e", []))
            heat_rows.extend(deserialize_heat_row(x) for x in payload.get("h", []))
        except Exception:  # noqa: BLE001 - poison message: log and drop
            log.exception("dropping malformed stream message %s", msg_id)
    if ev_rows or heat_rows:
        insert_rows(ev_rows, heat_rows)
    if ids:
        r.xack(stream, group, *ids)
        r.xdel(stream, *ids)
    return len(ev_rows)


def drain_once(consumer: str, block_ms: int | None = None) -> int:
    """Read and persist one batch. Returns number of event rows inserted."""
    s = get_settings()
    r = get_redis()
    _ensure_group(r, s.ingest_stream, s.ingest_group)
    total = 0
    # Reclaim messages left pending by dead consumers for > 60s.
    _, claimed, *_ = r.xautoclaim(s.ingest_stream, s.ingest_group, consumer, min_idle_time=60_000, count=s.worker_batch_size)
    if claimed:
        total += _process(r, s.ingest_stream, s.ingest_group, claimed)
    resp = r.xreadgroup(
        s.ingest_group, consumer, {s.ingest_stream: ">"}, count=s.worker_batch_size,
        block=s.worker_block_ms if block_ms is None else block_ms,
    )
    for _stream, messages in resp or []:
        total += _process(r, s.ingest_stream, s.ingest_group, messages)
    return total


def enforce_retention() -> None:
    """Delete data older than each project's retention_days and process deletion requests."""
    ch = get_ch()
    with SessionLocal() as db:
        for p in db.scalars(select(Project)):
            days = int(p.effective_settings().get("retention_days") or 365)
            cutoff = datetime.now(timezone.utc) - timedelta(days=days)
            params = {"pid": p.id, "cutoff": cutoff}
            for table, col in (("events", "timestamp"), ("heatmap_points", "timestamp"), ("replay_chunks", "first_ts")):
                ch.command(
                    f"DELETE FROM {table} WHERE project_id = {{pid:UUID}} AND {col} < {{cutoff:DateTime64(3)}}",
                    parameters=params,
                )
        from app.services.deletion import execute_deletion

        for req in db.scalars(select(DataDeletionRequest).where(DataDeletionRequest.status == "scheduled")):
            execute_deletion(req.project_id, req.visitor_id, req.user_id)
            req.status = "completed"
            req.completed_at = datetime.now(timezone.utc)
        db.commit()


class WorkerThread(threading.Thread):
    """Embeddable worker loop (used by the API process when EMBEDDED_WORKER=true)."""

    def __init__(self) -> None:
        super().__init__(daemon=True, name="ingest-worker")
        self.stop_event = threading.Event()
        self.consumer = f"{socket.gethostname()}-{os.getpid()}-{threading.get_ident()}"

    def run(self) -> None:
        last_retention = 0.0
        while not self.stop_event.is_set():
            try:
                drain_once(self.consumer)
                if time.time() - last_retention > RETENTION_EVERY_S:
                    last_retention = time.time()
                    enforce_retention()
            except Exception:  # noqa: BLE001
                log.exception("worker iteration failed; backing off")
                self.stop_event.wait(2.0)

    def stop(self) -> None:
        self.stop_event.set()


def main() -> None:
    s = get_settings()
    configure_logging(s.log_level)
    run_migrations()
    worker = WorkerThread()
    signal.signal(signal.SIGTERM, lambda *_: worker.stop())
    signal.signal(signal.SIGINT, lambda *_: worker.stop())
    log.info("ingest worker started", extra={"path": worker.consumer})
    worker.start()
    while worker.is_alive():
        worker.join(1.0)


if __name__ == "__main__":
    main()
