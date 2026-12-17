/**
 * AI analyst. The model (reached through the Worker's /api/ai/messages proxy, which adds the fixed system prompt and
 * tool list) can only call the whitelisted tools below; this module runs them over the project's data in the browser
 * and sends back the results. Without a model configured, a rules engine answers from the same tools.
 */
import { termsFor, type Terms } from "@/lib/terms";
import { AI_MAX_RESULT_CHARS, AI_MAX_ROUNDS } from "../../shared/ai";
import type { AskResponse, FunnelBreakdown, FunnelStep } from "@/api/types";
import { ApiError } from "@/api/client";
import type { Analysis } from "./analysis";
import { converted, dimension } from "./ctx";
import { findSessions, sessionOut, sortSessions } from "./sessions";
import { count, group, round } from "./util";

type Args = Record<string, unknown>;
type Result = Record<string, unknown> & { error?: string };
type Row = Record<string, unknown>;
type Chart = AskResponse["charts"][number];

const top = <T>(rows: T[], n = 12) => rows.slice(0, n);

function bar(title: string, x: string, y: string, rows: Row[]): Chart | null {
  const data = rows.filter((r) => r[x] !== null && r[x] !== undefined).slice(0, 12);
  return data.length ? { kind: "bar", title, x, y, data } : null;
}

interface Tool {
  run: (a: Analysis, args: Args) => Promise<Result>;
  chart?: (r: Result) => Chart | null;
  sessions?: (r: Result) => { session_id: string; reason: string }[];
}

const CONV_DIMS: Record<string, (r: import("../../shared/model").SessionRecord) => string> = {
  channel: dimension.channel,
  device_type: dimension.device_type,
  browser: dimension.browser,
  country: dimension.country,
  landing_page: (r) => r.pv[0]?.p ?? "",
};

export const TOOLS: Record<string, Tool> = {
  get_overview: {
    async run(a) {
      const o = await a.overview(true);
      return { range: o.range, metrics: o.metrics, top_sources: top(o.sources, 6), devices: o.devices, top_pages: top(o.top_pages, 8) };
    },
  },
  get_timeseries: {
    run: async (a) => a.timeseries(),
    chart: (r) => ({ kind: "line", title: "Traffic over time", x: "date", y: "visitors", data: r.series as Row[] }),
  },
  get_traffic_breakdown: {
    async run(a, args) {
      const dim = String(args.dimension ?? "channel");
      const t = await a.traffic();
      const map: Record<string, Row[]> = {
        channel: t.channels,
        device_type: t.devices,
        browser: t.browsers,
        os: t.os,
        country: t.countries,
        referrer_domain: t.referrers,
        landing_page: t.landing_pages,
        exit_page: t.exit_pages,
        utm_campaign: t.utm,
        ...t.details,
      };
      return { dimension: dim, rows: top(map[dim] ?? t.channels, 15) };
    },
    chart(r) {
      const rows = r.rows as Row[];
      const x = rows.length ? Object.keys(rows[0])[0] : "value";
      const y = ["sessions", "visitors", "exits"].find((k) => rows.length && k in rows[0]) ?? "visitors";
      return bar(`By ${r.dimension}`, x, y, rows);
    },
  },
  get_conversion_by_dimension: {
    async run(a, args) {
      const c = await a.ctx();
      if (!c.conv.size) return { error: "No conversion events configured for this project (Settings → conversion events)." };
      const dim = String(args.dimension ?? "channel");
      const key = CONV_DIMS[dim] ?? CONV_DIMS.channel;
      const g = group(c.sessions.filter((r) => r.pv.length), key, () => ({ n: 0, c: 0 }), (acc, r) => {
        acc.n++;
        if (converted(r, c.conv)) acc.c++;
      });
      const rows = [...g]
        .map(([value, x]) => ({ value, sessions: x.n, converted: x.c, conversion_rate: round((100 * x.c) / x.n, 2) }))
        .sort((x, y) => y.sessions - x.sessions)
        .slice(0, 15);
      return { dimension: dim, conversion_events: [...c.conv].sort(), rows };
    },
    chart: (r) => bar(`Conversion rate by ${r.dimension}`, "value", "conversion_rate", (r.rows as Row[]) ?? []),
  },
  get_pages: {
    async run(a, args) {
      let rows = (await a.pages()).pages as unknown as Row[];
      const sort = String(args.sort_by ?? "pageviews");
      if (sort === "exit_rate") {
        rows = rows
          .filter((p) => (p.pageviews as number) >= 5)
          .map((p) => ({ ...p, exit_rate: round((100 * (p.exits as number)) / (p.pageviews as number), 1) }))
          .sort((x, y) => (y.exit_rate as number) - (x.exit_rate as number));
      } else if (sort === "engagement") {
        rows = [...rows].sort((x, y) => ((y.avg_engagement_s as number) ?? 0) - ((x.avg_engagement_s as number) ?? 0));
      }
      return { sort_by: sort, pages: top(rows, 15) };
    },
    chart: (r) => bar("Pages", "path", r.sort_by === "exit_rate" ? "exit_rate" : "pageviews", r.pages as Row[]),
  },
  get_frustration_signals: {
    async run(a) {
      const e = await a.engagement();
      return { frustration: e.frustration, top_rage_elements: top(e.top_rage_elements, 8), top_dead_elements: top(e.top_dead_elements, 8), forms: top(e.forms, 8) };
    },
    chart: (r) => bar("Rage-clicked elements", "selector", "count", r.top_rage_elements as Row[]),
  },
  find_sessions: {
    async run(a, args) {
      const c = await a.ctx();
      const limit = Math.max(1, Math.min(25, Math.floor(Number(args.limit ?? 10)) || 10));
      const matched = sortSessions(findSessions(c.sessions, args), args.sort ?? "start", "desc");
      const keep = ["session_id", "start", "duration_s", "pageviews", "clicks", "rage_clicks", "dead_clicks", "errors", "entry_path", "exit_path", "device_type", "browser", "has_replay"] as const;
      return {
        total_matching: matched.length,
        sessions: matched.slice(0, limit).map((r) => {
          const s = sessionOut(r);
          return Object.fromEntries(keep.map((k) => [k, s[k]]));
        }),
      };
    },
    sessions: (r) =>
      (r.sessions as Row[]).map((s) => ({
        session_id: String(s.session_id),
        reason: `${count(Number(s.rage_clicks), "rage click")}, ${count(Number(s.errors), "error")}, ${count(Number(s.pageviews), "page")} on ${s.device_type}`,
      })),
  },
  get_click_targets: {
    async run(a, args) {
      const c = await a.unfiltered();
      let paths: string[];
      if (typeof args.path === "string" && args.path) paths = [args.path];
      else {
        const clicks = new Map<string, number>();
        for (const hx of c.hx.values()) for (const [p, devs] of Object.entries(hx)) for (const v of Object.values(devs)) clicks.set(p, (clicks.get(p) ?? 0) + (v?.[0] ?? 0));
        paths = [...clicks].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([p]) => p);
      }
      const rows: Row[] = [];
      for (const path of paths) {
        const part = await a.pageHeatAll(path);
        const bySel = new Map<string, { clicks: number; rage: number; dead: number; text: string | null }>();
        for (const d of Object.values(part.d)) {
          if (!d) continue;
          for (const cell of d.c) {
            const x = bySel.get(cell[0]) ?? { clicks: 0, rage: 0, dead: 0, text: d.t[cell[0]] ?? null };
            x.clicks += cell[7];
            x.rage += cell[8];
            x.dead += cell[9];
            bySel.set(cell[0], x);
          }
        }
        for (const [selector, x] of bySel) rows.push({ selector, text: x.text, path, clicks: x.clicks, rage_clicks: x.rage, dead_clicks: x.dead });
      }
      rows.sort((x, y) => (y.clicks as number) - (x.clicks as number));
      return { path: args.path ?? null, elements: top(rows, 15) };
    },
    chart: (r) => bar("Most clicked elements", "selector", "clicks", r.elements as Row[]),
  },
  run_funnel: {
    async run(a, args) {
      const steps = (Array.isArray(args.steps) ? args.steps : []) as FunnelStep[];
      const bd = typeof args.breakdown === "string" ? (args.breakdown as FunnelBreakdown) : null;
      return (await a.funnel(steps, Number(args.window_days ?? 7), bd, "visitor", true)) as unknown as Result;
    },
    chart: (r) => bar("Funnel", "label", "count", r.steps as Row[]),
  },
  get_retention: {
    async run(a, args) {
      const r = await a.retention(String(args.interval ?? "day"), String(args.identity ?? "visitor"), 8);
      return { summary: r.summary, identity: r.identity, cohorts: r.cohorts.slice(-10) };
    },
  },
  get_performance: {
    async run(a) {
      const p = await a.performance();
      return {
        ...(p.app ? { app_health: { ...p.app, timeseries: undefined, by_version: top(p.app.by_version, 8), by_model: top(p.app.by_model, 8) } } : {}),
        vitals: p.vitals,
        slowest_pages: p.by_page
          .filter((x) => x.lcp)
          .sort((x, y) => (y.lcp ?? 0) - (x.lcp ?? 0))
          .slice(0, 8),
        by_device: p.by_device,
        errors: top(p.errors, 8),
        failed_resources: top(p.failed_resources, 8),
      };
    },
    chart: (r) => bar("Slowest pages (LCP p75, ms)", "path", "lcp", r.slowest_pages as Row[]),
  },
  list_events: {
    run: async (a) => ({ events: top((await a.events()).events, 30) }),
  },
  get_user_journeys: {
    async run(a, args) {
      const j = await a.journeys(typeof args.page === "string" && args.page ? args.page : null, 4);
      const out: Result = { top_paths: top(j.top_paths, 10), entries: top(j.entries, 8), exits: top(j.exits, 8) };
      if (j.page) out.page = j.page;
      return out;
    },
  },
};

const compact = (v: unknown) => {
  const s = JSON.stringify(v);
  return s.length <= AI_MAX_RESULT_CHARS ? s : s.slice(0, AI_MAX_RESULT_CHARS) + '..."(truncated)"';
};
const summarize = (v: unknown) => {
  const s = JSON.stringify(v);
  return s.slice(0, 400) + (s.length > 400 ? "…" : "");
};

/** Runs tools and keeps the evidence, charts and session links for the answer. */
export class EvidenceLog {
  evidence: AskResponse["evidence"] = [];
  charts: Chart[] = [];
  sessions = new Map<string, string>();

  async run(a: Analysis, name: string, args: Args): Promise<Result> {
    const tool = TOOLS[name];
    if (!tool) throw new Error(`unknown tool ${name}`);
    const result = await tool.run(a, args);
    this.evidence.push({ tool: name, args, summary: summarize(result) });
    if (tool.chart && !result.error && this.charts.length < 4) {
      try {
        const c = tool.chart(result);
        if (c) this.charts.push(c);
      } catch {
        /* a chart is optional */
      }
    }
    for (const s of tool.sessions?.(result) ?? []) if (!this.sessions.has(s.session_id)) this.sessions.set(s.session_id, s.reason);
    return result;
  }
}

// ------------------------------------------------------------------ rules engine

/** Words in a question that ask who the people are, and the breakdown that answers it. */
const WHO: [RegExp, string][] = [
  [/\bcountr(y|ies)\b/, "country"],
  [/\b(city|cities|towns?)\b/, "city"],
  [/\blanguages?\b/, "language"],
  [/\b(phones?|models?)\b/, "model"],
  [/\bversions?\b/, "browser"],
];

export function route(question: string): [string, Args][] {
  const q = question.toLowerCase();
  const has = (...ws: string[]) => ws.some((w) => q.includes(w));
  const plan: [string, Args][] = [];
  if (has("conversion", "convert")) plan.push(["get_overview", {}], ["get_conversion_by_dimension", { dimension: has("device", "mobile") ? "device_type" : "channel" }]);
  if (has("abandon", "exit", "drop-off", "dropoff", "leave")) plan.push(["get_pages", { sort_by: "exit_rate" }]);
  if (has("mobile", "struggle", "frustrat", "rage", "dead click", "error")) {
    plan.push(["get_frustration_signals", {}]);
    plan.push(["find_sessions", { has_rage: true, ...(q.includes("mobile") ? { device_type: "mobile" } : {}), limit: 8 }]);
  }
  if (has("click", "tap")) plan.push(["get_click_targets", {}]);
  if (has("landing")) plan.push(["get_traffic_breakdown", { dimension: "landing_page" }]);
  if (has("source", "channel", "referr", "campaign")) plan.push(["get_conversion_by_dimension", { dimension: "channel" }], ["get_traffic_breakdown", { dimension: "channel" }]);
  if (has("slow", "performance", "vital", "speed", "lcp", "load", "crash", "start")) plan.push(["get_performance", {}]);
  for (const [words, dimension] of WHO) if (words.test(q)) plan.push(["get_traffic_breakdown", { dimension }]);
  if (has("retention", "retain", "come back", "returning")) plan.push(["get_retention", { interval: "day" }]);
  if (has("journey", "path", "navigate", "flow")) plan.push(["get_user_journeys", {}]);
  if (has("changed", "change", "last week", "compare", "trend", "decrease", "increase", "drop") || !plan.length) {
    plan.unshift(["get_overview", {}]);
    plan.push(["get_timeseries", {}]);
  }
  const seen = new Set<string>();
  return plan.filter(([n, a]) => {
    const k = n + JSON.stringify(a, Object.keys(a).sort());
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 5);
}

const fmt = (v: unknown): string => {
  if (v === null || v === undefined) return "n/a";
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return String(v);
};

const metricLabels = (t: Terms): Record<string, string> => ({
  visitors: `Unique ${t.visitors}`,
  sessions: "Sessions",
  pageviews: t.Views,
  avg_engagement_s: "Avg engagement (s)",
  pages_per_session: `${t.Pages} / session`,
  bounce_rate: "Bounce rate (%)",
  returning_pct: `Returning ${t.visitors} (%)`,
  conversion_rate: "Conversion rate (%)",
  crash_free_pct: "Crash-free sessions (%)",
});

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function askRules(a: Analysis, question: string, note?: string, t: Terms = termsFor("web")): Promise<AskResponse> {
  const on = (path: string) => (t.kind === "app" ? `the ${t.pageName(path)} screen` : path);
  const log = new EvidenceLog();
  const res: Record<string, any> = {};
  for (const [name, args] of route(question)) {
    try {
      res[name] = await log.run(a, name, args);
    } catch {
      /* skip a failing tool; the answer covers the rest */
    }
  }
  const facts: AskResponse["facts"] = [];
  const lines: string[] = [];
  const hypotheses: string[] = [];

  if (res.get_overview) {
    const m = res.get_overview.metrics;
    const moved: string[] = [];
    for (const [k, label] of Object.entries(metricLabels(t))) {
      const cur = m[k];
      if (!cur || cur.value === null) continue;
      facts.push({ label, value: `${fmt(cur.value)} (prev ${fmt(cur.previous)}, ${fmt(cur.change_pct)}% change)` });
      if (cur.change_pct !== null && Math.abs(cur.change_pct) >= 10) {
        moved.push(`**${label}** ${cur.change_pct > 0 ? "up" : "down"} ${Math.abs(cur.change_pct)}% (${fmt(cur.previous)} → ${fmt(cur.value)})`);
      }
    }
    lines.push("**Compared with the previous period:** " + (moved.length ? moved.join("; ") : "no metric moved by 10% or more."));
  }
  const conv = res.get_conversion_by_dimension;
  if (conv) {
    if (conv.error) lines.push(`Conversion analysis unavailable: ${conv.error}`);
    else if (conv.rows.length) {
      const best = conv.rows.reduce((x: any, y: any) => ((y.conversion_rate ?? 0) > (x.conversion_rate ?? 0) ? y : x));
      const worst = conv.rows.reduce((x: any, y: any) => ((y.conversion_rate ?? 0) < (x.conversion_rate ?? 0) ? y : x));
      lines.push(
        `**Conversion by ${conv.dimension}:** best \`${best.value || "(none)"}\` at ${best.conversion_rate}% (${best.sessions} sessions); lowest \`${worst.value || "(none)"}\` at ${worst.conversion_rate}%.`,
      );
      if (best !== worst) hypotheses.push(`The gap between ${best.value} and ${worst.value} may reflect differing intent or a UX issue for ${worst.value}; inspect sessions from that segment.`);
    }
  }
  if (res.get_pages) {
    const pages = res.get_pages.pages.slice(0, 5);
    if (pages.length) {
      lines.push(`**Highest exit rates (${t.pages} with ≥5 views):** ` + pages.map((p: any) => `\`${t.pageName(p.path)}\` ${p.exit_rate}%`).join(", "));
      hypotheses.push(`\`${t.pageName(pages[0].path)}\` may be losing ${t.visitors} due to content or friction; check its ${t.kind === "app" ? "tap heatmap" : "scroll and click heatmaps"}.`);
    }
  }
  if (res.get_frustration_signals) {
    const f = res.get_frustration_signals.frustration;
    lines.push(
      `**Frustration:** ${count(f.rage_clicks, `rage ${t.click}`)}, ${count(f.dead_clicks, `dead ${t.click}`)}, ${count(f.errors, t.kind === "app" ? "error" : "JavaScript error")}; ${f.sessions_with_rage} of ${count(f.total_sessions, "session")} had rage ${t.clicks}.`,
    );
    const rage = res.get_frustration_signals.top_rage_elements;
    if (rage.length) {
      lines.push(`Most rage-${t.clicked}: ` + rage.slice(0, 3).map((r: any) => `\`${r.text || r.selector}\` on ${on(r.path)} (${r.count})`).join(", "));
      hypotheses.push(`\`${rage[0].text || rage[0].selector}\` may look interactive but respond slowly or not at all.`);
    }
  }
  if (res.get_click_targets) {
    const els = res.get_click_targets.elements.slice(0, 5);
    if (els.length) lines.push(`**Most ${t.clicked}:** ` + els.map((e: any) => `\`${e.text || e.selector}\` on ${on(e.path)} (${e.clicks})`).join(", "));
  }
  if (res.get_traffic_breakdown) {
    const r = res.get_traffic_breakdown;
    const rows = r.rows.slice(0, 5);
    if (rows.length) {
      const key = Object.keys(rows[0])[0];
      const named = r.dimension === "browser" && t.kind === "app" ? "version" : r.dimension.replace("_", " ");
      lines.push(`**Top ${named}:** ` + rows.map((x: any) => `\`${x[key] || "(none)"}\` ${x.sessions ?? x.visitors}`).join(", "));
    }
  }
  if (res.get_performance) {
    const health = res.get_performance.app_health;
    if (health) {
      lines.push(
        `**App health:** ${fmt(health.crash_free_pct)}% crash-free sessions, ${count(health.crashes, "crash", "crashes")}` +
          (health.start_p50 === null ? "." : `; a typical start takes ${fmt(health.start_p50)} ms, one in ten over ${fmt(health.start_p90)} ms.`),
      );
      const crashes = res.get_performance.errors.filter((e: any) => e.crashes).slice(0, 3);
      if (crashes.length) lines.push("**What crashes:** " + crashes.map((e: any) => `\`${e.message}\` (${e.crashes})`).join(", "));
      const least = (rows: any[]) => rows.filter((r) => r.sessions >= 5 && r.crash_free_pct < 100).sort((x, y) => x.crash_free_pct - y.crash_free_pct).slice(0, 3);
      for (const [name, rows] of [["versions", least(health.by_version)], ["devices", least(health.by_model)]] as const) {
        if (rows.length) lines.push(`**Least stable ${name}:** ` + rows.map((r) => `\`${r.value}\` ${fmt(r.crash_free_pct)}% crash-free`).join(", "));
      }
    }
    const v = res.get_performance.vitals;
    if (!health || Object.values(v).some((x: any) => x.samples)) lines.push("**Core Web Vitals (p75):** " + Object.entries(v).map(([k, x]: [string, any]) => `${k.toUpperCase()} ${fmt(x.p75)}`).join(", "));
    const slow = res.get_performance.slowest_pages.slice(0, 3);
    if (slow.length) lines.push("Slowest pages by LCP: " + slow.map((p: any) => `\`${p.path}\` ${fmt(p.lcp)}ms`).join(", "));
  }
  if (res.get_retention) {
    const s = res.get_retention.summary;
    lines.push(`**${t.Visitor} retention:** D1 ${fmt(s.d1)}%, D7 ${fmt(s.d7)}%, D30 ${fmt(s.d30)}%.`);
  }
  if (res.get_user_journeys) {
    const tp = res.get_user_journeys.top_paths.slice(0, 3);
    if (tp.length) lines.push("**Common journeys:** " + tp.map((p: any) => p.path.map(t.pageName).join(" → ") + ` (${p.sessions})`).join("; "));
  }
  lines.push(
    "\n_" +
      (note ?? "Answer assembled by the rules engine from live project data (no AI model configured — set ANTHROPIC_API_KEY for natural-language analysis).") +
      "_",
  );
  return {
    mode: "rules",
    model: null,
    answer_markdown: lines.join("\n\n"),
    facts: facts.slice(0, 12),
    hypotheses,
    evidence: log.evidence,
    charts: log.charts,
    sessions: [...log.sessions].slice(0, 8).map(([session_id, reason]) => ({ session_id, reason })),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ------------------------------------------------------------------ model loop

interface Block {
  type: string;
  id?: string;
  name?: string;
  input?: Args;
  text?: string;
}
export interface ModelTurn {
  model: string;
  content: Block[];
  stop_reason: string | null;
}
export type CallModel = (messages: unknown[]) => Promise<ModelTurn>;
interface FinalAnswer {
  answer_markdown: string;
  facts: { label: string; value: string }[];
  hypotheses: string[];
  session_ids: string[];
}

export async function askModel(a: Analysis, question: string, site: string, call: CallModel, t: Terms = termsFor("web")): Promise<AskResponse> {
  const c = await a.ctx();
  const context =
    (t.kind === "app"
      ? `App: ${site || "unknown"}. It is a mobile or desktop app, so pages are its screens, clicks are taps, visitors are users, and the "browser" dimension holds the app version. `
      : `Website: ${site || "unknown"}. `) +
    `Date range: ${a.from} to ${a.to} (inclusive, UTC). ` +
    `Conversion events configured: ${c.conv.size ? [...c.conv].sort().join(", ") : "none"}. ` +
    `Active filters: ${a.filters.length ? JSON.stringify(a.filters) : "none"}.`;
  const messages: unknown[] = [{ role: "user", content: `${context}\n\nQuestion: ${question}` }];
  const log = new EvidenceLog();
  let final: FinalAnswer | null = null;
  let lastText = "";
  let model = "";
  for (let round = 0; round < AI_MAX_ROUNDS; round++) {
    const turn = await call(messages);
    model = turn.model;
    if (turn.stop_reason === "refusal") throw new Error("The model declined the request");
    // Assistant content goes back unchanged (it can include thinking blocks the API expects to see again).
    messages.push({ role: "assistant", content: turn.content });
    const results: unknown[] = [];
    for (const b of turn.content) {
      if (b.type === "text" && b.text) lastText = b.text;
      if (b.type !== "tool_use" || !b.id || !b.name) continue;
      if (b.name === "final_answer") {
        final = b.input as unknown as FinalAnswer;
        results.push({ type: "tool_result", tool_use_id: b.id, content: "ok" });
        continue;
      }
      if (!TOOLS[b.name]) {
        results.push({ type: "tool_result", tool_use_id: b.id, content: "unknown tool", is_error: true });
        continue;
      }
      try {
        results.push({ type: "tool_result", tool_use_id: b.id, content: compact(await log.run(a, b.name, b.input ?? {})) });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: b.id, content: `tool error: ${e instanceof Error ? e.message : String(e)}`, is_error: true });
      }
    }
    if (final || turn.stop_reason !== "tool_use") break;
    messages.push({ role: "user", content: results });
  }
  // Guard against ungrounded answers: the model must have looked at data.
  if (!log.evidence.length) return askRules(a, question, "The AI model answered without looking at any data, so this answer comes from the rules engine instead.", t);
  const f: FinalAnswer = final ?? { answer_markdown: lastText || "I could not complete the analysis.", facts: [], hypotheses: [], session_ids: [] };
  let sessions = (f.session_ids ?? []).filter((id) => log.sessions.has(id)).map((id) => ({ session_id: id, reason: log.sessions.get(id)! }));
  if (!sessions.length) sessions = [...log.sessions].slice(0, 5).map(([session_id, reason]) => ({ session_id, reason }));
  return {
    mode: "llm",
    model: model || null,
    answer_markdown: f.answer_markdown,
    facts: f.facts ?? [],
    hypotheses: f.hypotheses ?? [],
    evidence: log.evidence,
    charts: log.charts,
    sessions: sessions.slice(0, 10),
  };
}

/** Model answer when one is configured; otherwise, or when the model call fails, the rules engine. */
export async function ask(a: Analysis, question: string, site: string, llm: boolean, call: CallModel, t: Terms = termsFor("web")): Promise<AskResponse> {
  if (!llm) return askRules(a, question, undefined, t);
  try {
    return await askModel(a, question, site, call, t);
  } catch (e) {
    const why = e instanceof ApiError || e instanceof Error ? e.message : "unknown error";
    return askRules(a, question, `The AI model could not answer (${why}), so this answer comes from the rules engine.`, t);
  }
}
