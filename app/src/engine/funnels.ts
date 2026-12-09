/**
 * Funnels: ordered steps completed by the same visitor (or identified user) within a conversion window.
 *
 * For each identity, every step-1 event inside the range starts a candidate chain; later steps are matched in order
 * while they fall inside the window from that start. The identity's level is the longest chain. Median step times use
 * the chain that starts at the identity's first step-1 event.
 */
import { ApiError } from "@/api/client";
import type { FunnelBreakdown, FunnelResult, FunnelStep, Identity } from "@/api/types";
import type { SessionRecord } from "../../shared/model";
import { DAY_MS } from "../../shared/model";
import type { Ctx } from "./ctx";
import { median, pct, round } from "./util";

const BREAKDOWNS: Record<FunnelBreakdown, (r: SessionRecord) => string> = {
  device_type: (r) => r.dv,
  browser: (r) => r.br,
  channel: (r) => r.ch || "direct",
  country: (r) => r.co,
};
const MAX_EVENTS_PER_IDENTITY = 5000;

export function stepLabel(s: FunnelStep): string {
  if (s.label) return s.label;
  if (s.event === "$pageview" && s.path) return `Viewed ${s.path}`;
  return s.event + (s.path ? ` on ${s.path}` : "");
}

function pathMatches(want: string | undefined, path: string | null): boolean {
  if (!want) return true;
  if (path === null) return false;
  return want.endsWith("*") ? path.startsWith(want.slice(0, -1)) : path === want;
}

interface Hit {
  ts: number;
  mask: number;
  r: SessionRecord;
}

/** Step matches in one session, as (timestamp, bitmask of matched steps). */
function sessionHits(r: SessionRecord, steps: FunnelStep[]): Hit[] {
  const out: Hit[] = [];
  const pageSteps = steps.map((s, i) => (s.event === "$pageview" ? i : -1)).filter((i) => i >= 0);
  if (pageSteps.length) {
    for (const p of r.pv) {
      let mask = 0;
      for (const i of pageSteps) if (pathMatches(steps[i].path, p.p)) mask |= 1 << i;
      if (mask) out.push({ ts: r.s + p.t, mask, r });
    }
  }
  const other = steps.map((s, i) => (s.event !== "$pageview" ? i : -1)).filter((i) => i >= 0);
  if (other.length) {
    for (const [t, name, idx] of r.ev) {
      if (name === "$pageview") continue;
      let mask = 0;
      for (const i of other) if (steps[i].event === name && pathMatches(steps[i].path, r.pv[idx]?.p ?? null)) mask |= 1 << i;
      if (mask) out.push({ ts: r.s + t, mask, r });
    }
  }
  return out;
}

function chainFrom(hits: Hit[], i: number, n: number, windowMs: number): { level: number; times: number[] } {
  const t0 = hits[i].ts;
  const times = [t0];
  let step = 1;
  for (let k = i + 1; k < hits.length && step < n; k++) {
    if (hits[k].ts - t0 > windowMs) break;
    if (hits[k].mask & (1 << step)) {
      times.push(hits[k].ts);
      step++;
    }
  }
  return { level: step, times };
}

export interface FunnelOptions {
  windowDays?: number;
  breakdown?: FunnelBreakdown | null;
  identity?: Identity;
}

/** Funnel counts over ctx.sessions (entries) plus ctx.tail (completions after the range end). */
export function computeFunnel(ctx: Pick<Ctx, "sessions" | "tail" | "end">, steps: FunnelStep[], opts: FunnelOptions = {}): FunnelResult {
  if (steps.length < 2 || steps.length > 10) throw new ApiError(422, "A funnel needs 2-10 steps");
  for (const s of steps) if (!s?.event || typeof s.event !== "string") throw new ApiError(422, "Each step needs an event");
  const breakdown = opts.breakdown ?? null;
  if (breakdown && !(breakdown in BREAKDOWNS)) throw new ApiError(422, `breakdown must be one of ${Object.keys(BREAKDOWNS).sort().join(", ")}`);
  const windowMs = Math.max(1, Math.min(90, Math.floor(opts.windowDays ?? 7))) * DAY_MS;
  const ident = opts.identity === "user" ? (r: SessionRecord) => r.uid ?? "" : (r: SessionRecord) => r.vid;
  const n = steps.length;

  const byIdent = new Map<string, Hit[]>();
  for (const r of [...ctx.sessions, ...ctx.tail]) {
    const id = ident(r);
    if (!id) continue;
    const hits = sessionHits(r, steps);
    if (!hits.length) continue;
    const list = byIdent.get(id);
    if (list) list.push(...hits);
    else byIdent.set(id, hits);
  }

  const counts = new Array<number>(n).fill(0);
  const bd = new Map<string, number[]>();
  const deltas: number[][] = steps.map(() => []);
  for (const hits of byIdent.values()) {
    hits.sort((a, b) => a.ts - b.ts);
    if (hits.length > MAX_EVENTS_PER_IDENTITY) hits.length = MAX_EVENTS_PER_IDENTITY;
    let level = 0;
    let first = -1;
    for (let i = 0; i < hits.length && level < n; i++) {
      if (!(hits[i].mask & 1) || hits[i].ts >= ctx.end) continue;
      if (first < 0) first = i;
      level = Math.max(level, chainFrom(hits, i, n, windowMs).level);
    }
    if (first < 0) continue;
    for (let k = 0; k < level; k++) counts[k]++;
    if (breakdown) {
      const v = BREAKDOWNS[breakdown](hits[first].r) || "(none)";
      const arr = bd.get(v) ?? new Array<number>(n).fill(0);
      for (let k = 0; k < level; k++) arr[k]++;
      bd.set(v, arr);
    }
    const { times } = chainFrom(hits, first, n, windowMs);
    for (let k = 1; k < times.length; k++) deltas[k].push((times[k] - times[k - 1]) / 1000);
  }

  return {
    total_entered: counts[0],
    steps: steps.map((s, i) => {
      const m = median(deltas[i]);
      return {
        index: i,
        label: stepLabel(s),
        count: counts[i],
        conversion_from_start: counts[0] ? pct(counts[i], counts[0]) : 0,
        conversion_from_prev: i ? (counts[i - 1] ? pct(counts[i], counts[i - 1]) : 0) : 100,
        dropoff: i ? counts[i - 1] - counts[i] : 0,
        median_time_from_prev_s: i && m !== null ? round(m, 1) : null,
      };
    }),
    breakdown: [...bd]
      .map(([value, c]) => ({ value, counts: c, conversion: c[0] ? pct(c[n - 1], c[0]) : 0 }))
      .sort((a, b) => b.counts[0] - a.counts[0]),
  };
}
