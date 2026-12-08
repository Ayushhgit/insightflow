"""Natural-language analytics assistant.

Flow: question → model picks whitelisted analytics tools (bound to the caller's project + range) →
tools run vetted ClickHouse queries → model writes an evidence-backed answer via `final_answer`,
separating observed facts from hypotheses. Without an API key, a deterministic rules engine routes
the question to the same tools and templates the answer, so every number still comes from real data.
"""
from __future__ import annotations

import json
import logging
from typing import Any

from app.core.config import get_settings
from app.services.ai.tools import TOOL_MAP, TOOLS
from app.services.analytics.common import QueryCtx

log = logging.getLogger(__name__)
MAX_TOOL_ROUNDS = 8
MAX_RESULT_CHARS = 12000

SYSTEM_PROMPT = """You are InsightFlow's website analytics analyst. You answer questions about ONE website's \
analytics data, using only the tools provided. Every tool is already scoped to the user's project and date range.

Rules:
- Never state a number you did not get from a tool result in this conversation. If data is missing or zero, say so.
- Call tools to gather evidence before answering; prefer 2-5 targeted calls. Compare against the previous period \
(get_overview includes it) when the question is about change.
- Separate what the data shows (facts) from possible explanations (hypotheses). Hypotheses must be phrased as \
possibilities to verify, with the evidence that suggests them.
- When frustration, errors or specific behaviour is relevant, call find_sessions so the user gets replay links.
- If the question needs something no tool provides, say what is missing.
- Finish by calling final_answer exactly once. answer_markdown: concise (under ~250 words), lead with the direct answer, \
use short bullet lists, include concrete metric values. facts: the key numbers you relied on."""

FINAL_TOOL = {
    "name": "final_answer",
    "description": "Submit the final, evidence-backed answer. Call exactly once, after gathering evidence.",
    "strict": True,
    "input_schema": {
        "type": "object",
        "properties": {
            "answer_markdown": {"type": "string"},
            "facts": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"label": {"type": "string"}, "value": {"type": "string"}},
                    "required": ["label", "value"],
                    "additionalProperties": False,
                },
            },
            "hypotheses": {"type": "array", "items": {"type": "string"}},
            "session_ids": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["answer_markdown", "facts", "hypotheses", "session_ids"],
        "additionalProperties": False,
    },
}


def _compact(obj: Any) -> str:
    s = json.dumps(obj, default=str, separators=(",", ":"))
    return s if len(s) <= MAX_RESULT_CHARS else s[:MAX_RESULT_CHARS] + '..."(truncated)"'


def _summarize(result: dict[str, Any]) -> str:
    s = json.dumps(result, default=str)
    return s[:400] + ("…" if len(s) > 400 else "")


class EvidenceLog:
    def __init__(self) -> None:
        self.evidence: list[dict[str, Any]] = []
        self.charts: list[dict[str, Any]] = []
        self.sessions: dict[str, str] = {}

    def run(self, ctx: QueryCtx, name: str, args: dict[str, Any]) -> dict[str, Any]:
        spec = TOOL_MAP[name]
        result = spec.fn(ctx, args)
        self.evidence.append({"tool": name, "args": args, "summary": _summarize(result)})
        if spec.chart and "error" not in result:
            try:
                chart = spec.chart(result)
                if chart and len(self.charts) < 4:
                    self.charts.append(chart)
            except (KeyError, IndexError, TypeError):
                pass
        if spec.sessions:
            for s in spec.sessions(result):
                self.sessions.setdefault(s["session_id"], s["reason"])
        return result


def ask(ctx: QueryCtx, question: str, site: str) -> dict[str, Any]:
    s = get_settings()
    if s.anthropic_api_key:
        try:
            return _ask_llm(ctx, question, site)
        except Exception:  # noqa: BLE001
            log.exception("LLM assistant failed; falling back to rules engine")
    return _ask_rules(ctx, question)


def _ask_llm(ctx: QueryCtx, question: str, site: str) -> dict[str, Any]:
    import anthropic

    s = get_settings()
    client = anthropic.Anthropic(api_key=s.anthropic_api_key)
    tools = [{"name": t.name, "description": t.description, "input_schema": t.schema} for t in TOOLS] + [FINAL_TOOL]
    log_ = EvidenceLog()
    context = (
        f"Website: {site or 'unknown'}. Date range: {ctx.start.date()} to {(ctx.end).date()} (exclusive end, UTC). "
        f"Conversion events configured: {ctx.conversion_events or 'none'}. Active filters: "
        f"{[f.__dict__ for f in ctx.filters] or 'none'}."
    )
    messages: list[dict[str, Any]] = [{"role": "user", "content": f"{context}\n\nQuestion: {question}"}]
    final: dict[str, Any] | None = None
    last_text = ""
    for _ in range(MAX_TOOL_ROUNDS):
        response = client.beta.messages.create(
            model=s.ai_model,
            max_tokens=16000,
            system=SYSTEM_PROMPT,
            tools=tools,
            messages=messages,
            output_config={"effort": "medium"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
        if response.stop_reason == "refusal":
            raise RuntimeError("model declined the request")
        messages.append({"role": "assistant", "content": response.content})
        tool_results = []
        for block in response.content:
            if block.type == "text":
                last_text = block.text
            if block.type != "tool_use":
                continue
            if block.name == "final_answer":
                final = dict(block.input)
                tool_results.append({"type": "tool_result", "tool_use_id": block.id, "content": "ok"})
                continue
            if block.name not in TOOL_MAP:
                tool_results.append({"type": "tool_result", "tool_use_id": block.id, "content": "unknown tool", "is_error": True})
                continue
            try:
                result = log_.run(ctx, block.name, dict(block.input or {}))
                tool_results.append({"type": "tool_result", "tool_use_id": block.id, "content": _compact(result)})
            except Exception as e:  # noqa: BLE001
                log.warning("assistant tool %s failed: %s", block.name, e)
                tool_results.append({"type": "tool_result", "tool_use_id": block.id, "content": f"tool error: {e}", "is_error": True})
        if final is not None or response.stop_reason != "tool_use":
            break
        messages.append({"role": "user", "content": tool_results})

    if final is None:
        final = {"answer_markdown": last_text or "I could not complete the analysis.", "facts": [], "hypotheses": [], "session_ids": []}
    if not log_.evidence:
        # Guard against ungrounded answers: the model must have looked at data.
        return _ask_rules(ctx, question)
    sessions = [{"session_id": sid, "reason": log_.sessions.get(sid, "Referenced by analysis")} for sid in final.get("session_ids", []) if sid in log_.sessions]
    if not sessions:
        sessions = [{"session_id": k, "reason": v} for k, v in list(log_.sessions.items())[:5]]
    return {
        "mode": "llm",
        "model": s.ai_model,
        "answer_markdown": final["answer_markdown"],
        "facts": final.get("facts", []),
        "hypotheses": final.get("hypotheses", []),
        "evidence": log_.evidence,
        "charts": log_.charts,
        "sessions": sessions[:10],
    }


# ------------------------------------------------------------------ rules engine (no API key)


def _route(q: str) -> list[tuple[str, dict[str, Any]]]:
    q = q.lower()
    has = lambda *ws: any(w in q for w in ws)  # noqa: E731
    plan: list[tuple[str, dict[str, Any]]] = []
    if has("conversion", "convert"):
        plan += [("get_overview", {}), ("get_conversion_by_dimension", {"dimension": "device_type" if has("device", "mobile") else "channel"})]
    if has("abandon", "exit", "drop-off", "dropoff", "leave"):
        plan.append(("get_pages", {"sort_by": "exit_rate"}))
    if has("mobile", "struggle", "frustrat", "rage", "dead click", "error"):
        plan.append(("get_frustration_signals", {}))
        plan.append(("find_sessions", {"has_rage": True, **({"device_type": "mobile"} if "mobile" in q else {}), "limit": 8}))
    if has("click"):
        plan.append(("get_click_targets", {}))
    if has("landing"):
        plan.append(("get_traffic_breakdown", {"dimension": "landing_page"}))
    if has("source", "channel", "referr", "campaign"):
        plan.append(("get_conversion_by_dimension", {"dimension": "channel"}))
        plan.append(("get_traffic_breakdown", {"dimension": "channel"}))
    if has("slow", "performance", "vital", "speed", "lcp", "load"):
        plan.append(("get_performance", {}))
    if has("retention", "retain", "come back", "returning"):
        plan.append(("get_retention", {"interval": "day"}))
    if has("journey", "path", "navigate", "flow"):
        plan.append(("get_user_journeys", {}))
    if has("changed", "change", "last week", "compare", "trend", "decrease", "increase", "drop") or not plan:
        plan.insert(0, ("get_overview", {}))
        plan.append(("get_timeseries", {}))
    seen, out = set(), []
    for name, args in plan:
        key = (name, json.dumps(args, sort_keys=True))
        if key not in seen:
            seen.add(key)
            out.append((name, args))
    return out[:5]


def _fmt(v: Any) -> str:
    if v is None:
        return "n/a"
    if isinstance(v, float):
        return f"{v:,.1f}"
    if isinstance(v, int):
        return f"{v:,}"
    return str(v)


METRIC_LABELS = {
    "visitors": "Unique visitors", "sessions": "Sessions", "pageviews": "Pageviews", "avg_engagement_s": "Avg engagement (s)",
    "pages_per_session": "Pages / session", "bounce_rate": "Bounce rate (%)", "returning_pct": "Returning visitors (%)",
    "conversion_rate": "Conversion rate (%)",
}


def _ask_rules(ctx: QueryCtx, question: str) -> dict[str, Any]:
    log_ = EvidenceLog()
    results: dict[str, dict[str, Any]] = {}
    for name, args in _route(question):
        try:
            results[name] = log_.run(ctx, name, args)
        except Exception as e:  # noqa: BLE001
            log.warning("rules tool %s failed: %s", name, e)
    facts: list[dict[str, str]] = []
    lines: list[str] = []
    hypotheses: list[str] = []

    if "get_overview" in results:
        m = results["get_overview"]["metrics"]
        moved = []
        for k, label in METRIC_LABELS.items():
            cur = m[k]
            if cur["value"] is None:
                continue
            facts.append({"label": label, "value": f"{_fmt(cur['value'])} (prev {_fmt(cur['previous'])}, {_fmt(cur['change_pct'])}% change)"})
            if cur["change_pct"] is not None and abs(cur["change_pct"]) >= 10:
                moved.append(f"**{label}** {'up' if cur['change_pct'] > 0 else 'down'} {abs(cur['change_pct'])}% ({_fmt(cur['previous'])} → {_fmt(cur['value'])})")
        lines.append("**Compared with the previous period:** " + ("; ".join(moved) if moved else "no metric moved by 10% or more."))
    if "get_conversion_by_dimension" in results:
        r = results["get_conversion_by_dimension"]
        if "error" in r:
            lines.append(f"Conversion analysis unavailable: {r['error']}")
        elif r["rows"]:
            best = max(r["rows"], key=lambda x: x["conversion_rate"] or 0)
            worst = min(r["rows"], key=lambda x: x["conversion_rate"] or 0)
            lines.append(f"**Conversion by {r['dimension']}:** best `{best['value'] or '(none)'}` at {best['conversion_rate']}% ({best['sessions']} sessions); lowest `{worst['value'] or '(none)'}` at {worst['conversion_rate']}%.")
            if best is not worst:
                hypotheses.append(f"The gap between {best['value']} and {worst['value']} may reflect differing intent or a UX issue for {worst['value']}; inspect sessions from that segment.")
    if "get_pages" in results:
        pages = results["get_pages"]["pages"][:5]
        if pages:
            lines.append("**Highest exit rates (pages with ≥5 views):** " + ", ".join(f"`{p['path']}` {p.get('exit_rate')}%" for p in pages))
            hypotheses.append(f"`{pages[0]['path']}` may be losing visitors due to content or friction; check its scroll and click heatmaps.")
    if "get_frustration_signals" in results:
        f = results["get_frustration_signals"]["frustration"]
        lines.append(f"**Frustration:** {f['rage_clicks']} rage clicks, {f['dead_clicks']} dead clicks, {f['errors']} JS errors; {f['sessions_with_rage']} of {f['total_sessions']} sessions had rage clicks.")
        rage = results["get_frustration_signals"]["top_rage_elements"]
        if rage:
            lines.append("Most rage-clicked: " + ", ".join(f"`{r['selector']}` on {r['path']} ({r['count']})" for r in rage[:3]))
            hypotheses.append(f"`{rage[0]['selector']}` may look interactive but respond slowly or not at all.")
    if "get_click_targets" in results:
        els = results["get_click_targets"]["elements"][:5]
        if els:
            lines.append("**Most clicked:** " + ", ".join(f"`{e['text'] or e['selector']}` on {e['path']} ({e['clicks']})" for e in els))
    if "get_traffic_breakdown" in results:
        r = results["get_traffic_breakdown"]
        rows = r["rows"][:5]
        if rows:
            key = list(rows[0].keys())[0]
            lines.append(f"**Top {r['dimension']}:** " + ", ".join(f"`{x[key] or '(none)'}` {x.get('sessions', x.get('visitors'))}" for x in rows))
    if "get_performance" in results:
        v = results["get_performance"]["vitals"]
        lines.append("**Core Web Vitals (p75):** " + ", ".join(f"{k.upper()} {_fmt(x['p75'])}" for k, x in v.items()))
        slow = results["get_performance"]["slowest_pages"][:3]
        if slow:
            lines.append("Slowest pages by LCP: " + ", ".join(f"`{p['path']}` {_fmt(p['lcp'])}ms" for p in slow))
    if "get_retention" in results:
        sm = results["get_retention"]["summary"]
        lines.append(f"**Visitor retention:** D1 {_fmt(sm['d1'])}%, D7 {_fmt(sm['d7'])}%, D30 {_fmt(sm['d30'])}%.")
    if "get_user_journeys" in results:
        tp = results["get_user_journeys"]["top_paths"][:3]
        if tp:
            lines.append("**Common journeys:** " + "; ".join(" → ".join(p["path"]) + f" ({p['sessions']})" for p in tp))

    lines.append("\n_Answer assembled by the rules engine from live project data (no AI model configured — set ANTHROPIC_API_KEY for natural-language analysis)._")
    return {
        "mode": "rules",
        "model": None,
        "answer_markdown": "\n\n".join(lines),
        "facts": facts[:12],
        "hypotheses": hypotheses,
        "evidence": log_.evidence,
        "charts": log_.charts,
        "sessions": [{"session_id": k, "reason": v} for k, v in list(log_.sessions.items())[:8]],
    }
