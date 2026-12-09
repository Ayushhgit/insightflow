/**
 * Cohort retention. A visitor's cohort is the period of their first visit (the first-seen time the tracker keeps in
 * the browser). An identified user's cohort is the period of their first identified session in the loaded data,
 * which starts at the beginning of the selected range.
 */
import { ApiError } from "@/api/client";
import type { Filter, Identity, RetentionInterval, RetentionResponse } from "@/api/types";
import { DAY_MS, dayOf, type SessionRecord } from "../../shared/model";
import { loadCtx, matchSession, type Source } from "./ctx";
import { iso, round } from "./util";

const INTERVALS: RetentionInterval[] = ["day", "week", "month"];

/** Start of the period containing ms (UTC); weeks start on Monday. */
export function periodStart(ms: number, interval: RetentionInterval): number {
  const d = new Date(Math.floor(ms / DAY_MS) * DAY_MS);
  if (interval === "week") return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS;
  if (interval === "month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return d.getTime();
}

export function addPeriods(ms: number, interval: RetentionInterval, k: number): number {
  if (interval === "day") return ms + k * DAY_MS;
  if (interval === "week") return ms + k * 7 * DAY_MS;
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1);
}

function periodDiff(a: number, b: number, interval: RetentionInterval): number {
  if (interval === "day") return Math.round((b - a) / DAY_MS);
  if (interval === "week") return Math.round((b - a) / (7 * DAY_MS));
  const x = new Date(a);
  const y = new Date(b);
  return (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + y.getUTCMonth() - x.getUTCMonth();
}

type IdentFn = (r: SessionRecord) => string;
const identOf = (identity: Identity): IdentFn => (identity === "user" ? (r) => r.uid ?? "" : (r) => r.vid);

/** First-seen time per identity among `all` sessions. */
function firstSeen(all: SessionRecord[], identity: Identity): Map<string, number> {
  const out = new Map<string, number>();
  const ident = identOf(identity);
  for (const r of all) {
    const id = ident(r);
    if (!id) continue;
    const t = identity === "user" ? r.s : Math.min(r.fs || r.s, r.s);
    const cur = out.get(id);
    if (cur === undefined || t < cur) out.set(id, t);
  }
  return out;
}

export interface RetentionInput {
  start: number;
  end: number;
  now: number;
  interval: RetentionInterval;
  identity: Identity;
  periods: number;
  /** All loaded sessions (range start through the last period), unfiltered. */
  all: SessionRecord[];
  filters: Filter[];
}

export function computeRetention(inp: RetentionInput): Omit<RetentionResponse, "summary"> & { cohorts: RetentionResponse["cohorts"] } {
  const { interval, identity, periods } = inp;
  const ident = identOf(identity);
  const first = firstSeen(inp.all, identity);
  const active = new Map<string, Set<number>>();
  for (const r of inp.all) {
    const id = ident(r);
    if (!id || !matchSession(r, inp.filters)) continue;
    let s = active.get(id);
    if (!s) {
      s = new Set();
      active.set(id, s);
    }
    s.add(periodStart(r.s, interval));
  }
  const cohorts = new Map<number, number[]>();
  for (const [id, t] of first) {
    if (t < inp.start || t >= inp.end) continue;
    const periodsActive = active.get(id);
    if (!periodsActive) continue;
    const c = periodStart(t, interval);
    for (const p of periodsActive) {
      const k = periodDiff(c, p, interval);
      if (k < 0 || k >= periods) continue;
      const arr = cohorts.get(c) ?? new Array<number>(periods).fill(0);
      arr[k]++;
      cohorts.set(c, arr);
    }
  }
  const today = Math.floor(inp.now / DAY_MS) * DAY_MS;
  return {
    interval,
    identity,
    cohorts: [...cohorts]
      .sort((a, b) => a[0] - b[0])
      .map(([c, vals]) => ({
        cohort: dayOf(c),
        size: vals[0] ?? 0,
        // Periods that have not started yet are unknown, not zero.
        values: vals.map((v, k) => (addPeriods(c, interval, k) <= today ? v : null)) as number[],
      })),
  };
}

/** % of identities first seen in the range (and at least n days ago) that were active exactly n days later. */
export function dayNRetention(all: SessionRecord[], identity: Identity, start: number, end: number, now: number, n: number): number | null {
  const cutoff = Math.min(end, now - n * DAY_MS);
  if (cutoff <= start) return null;
  const ident = identOf(identity);
  const first = firstSeen(all, identity);
  const days = new Map<string, Set<number>>();
  for (const r of all) {
    const id = ident(r);
    if (!id) continue;
    let s = days.get(id);
    if (!s) {
      s = new Set();
      days.set(id, s);
    }
    s.add(Math.floor(r.s / DAY_MS));
  }
  let cohort = 0;
  let retained = 0;
  for (const [id, t] of first) {
    if (t < start || t >= cutoff) continue;
    cohort++;
    if (days.get(id)?.has(Math.floor(t / DAY_MS) + n)) retained++;
  }
  return cohort ? round((100 * retained) / cohort, 1) : null;
}

export async function retention(
  src: Source,
  from: string,
  to: string,
  filters: Filter[],
  intervalIn: string,
  identityIn: string,
  periodsIn = 8,
): Promise<RetentionResponse & { range: { from: string | null; to: string | null } }> {
  const interval = intervalIn as RetentionInterval;
  if (!INTERVALS.includes(interval)) throw new ApiError(422, "interval must be day|week|month");
  if (identityIn !== "visitor" && identityIn !== "user") throw new ApiError(422, "identity must be visitor|user");
  const identity = identityIn as Identity;
  const periods = Math.max(2, Math.min(31, Math.floor(periodsIn) || 8));
  const now = src.now();
  const start = Date.parse(from + "T00:00:00Z");
  const end = Date.parse(to + "T00:00:00Z") + DAY_MS;
  // Activity is needed up to the last period of the last cohort, and 30 days on for the D30 summary.
  const actEnd = Math.max(addPeriods(periodStart(end - 1, interval), interval, periods), end + 31 * DAY_MS);
  const lastDay = dayOf(Math.min(actEnd - 1, now));
  const ctx = await loadCtx(src, from, lastDay < to ? to : lastDay, [], { conv: [] });
  const all = ctx.sessions;
  const base = computeRetention({ start, end, now, interval, identity, periods, all, filters });
  return {
    ...base,
    summary: {
      d1: dayNRetention(all, identity, start, end, now, 1),
      d7: dayNRetention(all, identity, start, end, now, 7),
      d30: dayNRetention(all, identity, start, end, now, 30),
    },
    range: { from: iso(start), to: iso(end) },
  };
}
