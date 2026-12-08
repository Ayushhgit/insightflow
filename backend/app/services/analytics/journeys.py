"""User journey / path analysis from ordered pageview sequences per session."""
from __future__ import annotations

from collections import Counter
from typing import Any

from app.db.clickhouse import query_rows
from app.services.analytics.common import QueryCtx

MAX_SESSIONS = 50000
NODES_PER_STEP = 8


def journeys(ctx: QueryCtx, page: str | None = None, steps: int = 4) -> dict[str, Any]:
    steps = max(2, min(5, steps))
    rows = query_rows(
        f"""
        SELECT session_id, arrayMap(x -> x.2, arraySort(x -> x.1, groupArray((timestamp, path)))) AS paths
        FROM events WHERE {ctx.where(extra="event = '$pageview'")}
        GROUP BY session_id LIMIT {MAX_SESSIONS}
        """,
        ctx.params(),
    )
    seqs: list[list[str]] = []
    for r in rows:
        seq: list[str] = []
        for pth in r["paths"]:
            if not seq or seq[-1] != pth:  # collapse reloads / duplicate SPA pageviews
                seq.append(pth)
        if seq:
            seqs.append(seq)

    top_paths = Counter(tuple(s[:steps]) for s in seqs)
    entries = Counter(s[0] for s in seqs)
    exits = Counter(s[-1] for s in seqs)

    # Step-indexed Sankey (acyclic by construction). Less common pages per step fold into "Other".
    per_step: list[Counter[str]] = [Counter() for _ in range(steps)]
    for s in seqs:
        for i, pth in enumerate(s[:steps]):
            per_step[i][pth] += 1
    keep = [{p for p, _ in c.most_common(NODES_PER_STEP)} for c in per_step]
    node_index: dict[tuple[int, str], int] = {}
    nodes: list[dict[str, str]] = []

    def node(i: int, pth: str) -> int:
        name = pth if pth in keep[i] else "Other"
        key = (i, name)
        if key not in node_index:
            node_index[key] = len(nodes)
            nodes.append({"name": f"{i + 1}. {name}"})
        return node_index[key]

    link_counts: Counter[tuple[int, int]] = Counter()
    for s in seqs:
        for i in range(min(len(s), steps) - 1):
            link_counts[(node(i, s[i]), node(i + 1, s[i + 1]))] += 1
    links = [{"source": a, "target": b, "value": v} for (a, b), v in link_counts.most_common(200)]

    result: dict[str, Any] = {
        "top_paths": [{"path": list(p), "sessions": n} for p, n in top_paths.most_common(20)],
        "entries": [{"path": p, "sessions": n} for p, n in entries.most_common(20)],
        "exits": [{"path": p, "sessions": n} for p, n in exits.most_common(20)],
        "sankey": {"nodes": nodes, "links": links},
        "sessions_analyzed": len(seqs),
    }
    if page:
        prev: Counter[str] = Counter()
        nxt: Counter[str] = Counter()
        for s in seqs:
            for i, pth in enumerate(s):
                if pth != page:
                    continue
                prev["(entrance)" if i == 0 else s[i - 1]] += 1
                nxt["(exit)" if i == len(s) - 1 else s[i + 1]] += 1
        result["page"] = {
            "path": page,
            "previous": [{"path": p, "count": n} for p, n in prev.most_common(15)],
            "next": [{"path": p, "count": n} for p, n in nxt.most_common(15)],
            "exit_count": nxt.get("(exit)", 0),
        }
    return result
