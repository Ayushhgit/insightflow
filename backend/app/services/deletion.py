"""Data deletion (GDPR-style erasure) across ClickHouse tables and replay blob storage."""
from __future__ import annotations

import uuid

from app.db.blobstore import get_blobstore
from app.db.clickhouse import get_ch, query_rows


def execute_deletion(project_id: uuid.UUID, visitor_id: str | None = None, user_id: str | None = None) -> None:
    ch = get_ch()
    params: dict = {"pid": project_id}
    if not visitor_id and not user_id:
        for table in ("events", "heatmap_points", "replay_chunks", "session_summaries"):
            ch.command(f"DELETE FROM {table} WHERE project_id = {{pid:UUID}}", parameters=params)
        get_blobstore().delete_prefix(f"replay/{project_id}/")
        return

    # Resolve all sessions for the identity first so replays and heatmap points are erased too.
    cond = []
    if visitor_id:
        params["vid"] = visitor_id
        cond.append("visitor_id = {vid:String}")
    if user_id:
        params["uid"] = user_id
        cond.append("user_id = {uid:String}")
    where = " OR ".join(cond)
    sessions = [
        r["session_id"]
        for r in query_rows(
            f"SELECT DISTINCT session_id FROM events WHERE project_id = {{pid:UUID}} AND ({where})", params
        )
    ]
    visitors = [
        r["visitor_id"]
        for r in query_rows(
            f"SELECT DISTINCT visitor_id FROM events WHERE project_id = {{pid:UUID}} AND ({where})", params
        )
    ]
    params["sids"] = sessions or [""]
    params["vids"] = visitors or [""]
    ch.command(
        "DELETE FROM events WHERE project_id = {pid:UUID} AND visitor_id IN {vids:Array(String)}", parameters=params
    )
    ch.command(
        "DELETE FROM heatmap_points WHERE project_id = {pid:UUID} AND session_id IN {sids:Array(String)}",
        parameters=params,
    )
    ch.command(
        "DELETE FROM session_summaries WHERE project_id = {pid:UUID} AND session_id IN {sids:Array(String)}",
        parameters=params,
    )
    ch.command(
        "DELETE FROM replay_chunks WHERE project_id = {pid:UUID} AND session_id IN {sids:Array(String)}",
        parameters=params,
    )
    store = get_blobstore()
    for sid in sessions:
        store.delete_prefix(f"replay/{project_id}/{sid}/")
