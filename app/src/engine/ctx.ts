/**
 * Query context: the date range, filters and conversion events of one report, with the project's session records
 * for that range already loaded. Every report module is a pure function of a Ctx.
 */
import { ApiError } from "@/api/client";
import { modelLabel, osVersionOf } from "@/lib/device";
import { FILTER_KEYS, type Filter, type FilterKey } from "@/api/types";
import {
  DAY_MS,
  dayOf,
  daysBetween,
  type DayFile,
  type HeatIndex,
  type HeatPart,
  type LogEvent,
  type SessionRecord,
} from "../../shared/model";

/** Where report data comes from: the Worker's /api/data endpoints in the app, plain arrays in tests. */
export interface Source {
  projectId: string;
  /** Day files for every day in [from, to] that has data. */
  days(from: string, to: string): Promise<DayFile[]>;
  /** Event names counted as conversions (project settings + event definitions marked as conversions). */
  conversionEvents(): Promise<string[]>;
  /** Heatmap parts of one page for the given days. */
  heat(path: string, days: string[]): Promise<HeatPart[]>;
  session(id: string, day: string): Promise<{ live: boolean; record: SessionRecord; log: LogEvent[] } | null>;
  replay(id: string, day: string): Promise<Uint8Array | null>;
  /** Current time, epoch ms. */
  now(): number;
}

export interface Ctx {
  src: Source;
  from: string;
  to: string;
  /** Range as epoch ms, end exclusive. */
  start: number;
  end: number;
  interval: "hour" | "day";
  filters: Filter[];
  conv: Set<string>;
  /** Sessions that started in the range and match the filters. */
  sessions: SessionRecord[];
  /** Sessions that started after the range (within `extraDays`) and match the filters; used by funnels. */
  tail: SessionRecord[];
  /** Heatmap index per day in the range. */
  hx: Map<string, HeatIndex>;
  now: number;
}

export const MAX_RANGE_DAYS = 731;

export function parseRange(from: string | undefined, to: string | undefined, now: number, defaultDays = 7): [string, string] {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const dTo = to && re.test(to) ? to : dayOf(now);
  const dFrom = from && re.test(from) ? from : dayOf(Date.parse(dTo + "T00:00:00Z") - (defaultDays - 1) * DAY_MS);
  if (dFrom > dTo) throw new ApiError(422, "date_from must be <= date_to");
  if ((Date.parse(dTo) - Date.parse(dFrom)) / DAY_MS > MAX_RANGE_DAYS - 1) throw new ApiError(422, "date range too large (max 2 years)");
  return [dFrom, dTo];
}

export function parseFilters(raw: unknown): Filter[] {
  if (raw == null || raw === "") return [];
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new ApiError(422, "filters must be a JSON array of {key, op, value}");
    }
  }
  if (!Array.isArray(data)) throw new ApiError(422, "filters must be a JSON array of {key, op, value}");
  return data.slice(0, 20).map((f) => {
    const key = f?.key as FilterKey;
    const op = f?.op ?? "eq";
    if (!FILTER_KEYS.includes(key) || !["eq", "neq", "contains"].includes(op) || f?.value == null) {
      throw new ApiError(422, `unsupported filter ${JSON.stringify(f?.key)}/${JSON.stringify(op)}`);
    }
    return { key, op, value: String(f.value).slice(0, 500) };
  });
}

const FIELD: Record<Exclude<FilterKey, "path">, (r: SessionRecord) => string> = {
  device_type: (r) => r.dv,
  browser: (r) => r.br,
  os: (r) => r.os,
  country: (r) => r.co,
  channel: (r) => r.ch || "direct",
  referrer_domain: (r) => r.rf,
  utm_source: (r) => r.us,
  utm_medium: (r) => r.um,
  utm_campaign: (r) => r.uc,
  city: (r) => r.gx?.ci ?? "",
  network: (r) => r.gx?.isp ?? "",
  model: (r) => modelLabel(r.dx),
  os_version: osVersionOf,
  language: (r) => r.dx?.ln ?? "",
};

function matchValue(v: string, f: Filter): boolean {
  if (f.op === "eq") return v === f.value;
  if (f.op === "neq") return v !== f.value;
  return v.toLowerCase().includes(f.value.toLowerCase());
}

/**
 * Filters apply to whole sessions. Session attributes (device, channel, UTM...) are fixed per session; a path
 * filter keeps sessions that viewed a matching page (eq/contains) or never viewed that page (neq).
 */
export function matchSession(r: SessionRecord, filters: Filter[]): boolean {
  for (const f of filters) {
    if (f.key === "path") {
      const hit = r.pv.some((p) => (f.op === "contains" ? p.p.toLowerCase().includes(f.value.toLowerCase()) : p.p === f.value));
      if (f.op === "neq" ? hit : !hit) return false;
    } else if (!matchValue(FIELD[f.key](r), f)) return false;
  }
  return true;
}

export const dimension = FIELD;

/** Collects session records from day files; later copies of a session replace earlier ones. */
export function collect(files: DayFile[]): { sessions: SessionRecord[]; hx: Map<string, HeatIndex> } {
  const byId = new Map<string, SessionRecord>();
  const hx = new Map<string, HeatIndex>();
  for (const f of [...files].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))) {
    for (const r of f.sessions) {
      if (!r.ch) r.ch = "direct";
      byId.set(r.id, r);
    }
    hx.set(f.day, f.hx ?? {});
  }
  return { sessions: [...byId.values()], hx };
}

export interface LoadOpts {
  /** Also load sessions that start up to this many days after the range (funnel conversion windows). */
  extraDays?: number;
  conv?: string[];
}

export async function loadCtx(src: Source, from: string, to: string, filters: Filter[], opts: LoadOpts = {}): Promise<Ctx> {
  const now = src.now();
  const start = Date.parse(from + "T00:00:00Z");
  const end = Date.parse(to + "T00:00:00Z") + DAY_MS;
  const extra = Math.max(0, opts.extraDays ?? 0);
  const today = dayOf(now);
  let lastDay = extra ? dayOf(end - DAY_MS + extra * DAY_MS) : to;
  if (lastDay > today) lastDay = today < to ? to : today;
  const [files, conv] = await Promise.all([src.days(from, lastDay), opts.conv ? Promise.resolve(opts.conv) : src.conversionEvents()]);
  const { sessions, hx } = collect(files);
  const tailEnd = end + extra * DAY_MS;
  const inRange: SessionRecord[] = [];
  const tail: SessionRecord[] = [];
  for (const r of sessions) {
    if (!matchSession(r, filters)) continue;
    if (r.s >= start && r.s < end) inRange.push(r);
    else if (r.s >= end && r.s < tailEnd) tail.push(r);
  }
  const rangeHx = new Map([...hx].filter(([d]) => d >= from && d <= to));
  return {
    src,
    from,
    to,
    start,
    end,
    interval: end - start <= 2 * DAY_MS ? "hour" : "day",
    filters,
    conv: new Set(conv),
    sessions: inRange,
    tail,
    hx: rangeHx,
    now,
  };
}

/** The same-length range right before [from, to]. */
export function previousRange(from: string, to: string): [string, string] {
  const span = daysBetween(from, to).length;
  const start = Date.parse(from + "T00:00:00Z");
  return [dayOf(start - span * DAY_MS), dayOf(start - DAY_MS)];
}

export async function previousCtx(ctx: Ctx, opts: LoadOpts = {}): Promise<Ctx> {
  const [f, t] = previousRange(ctx.from, ctx.to);
  return loadCtx(ctx.src, f, t, ctx.filters, { conv: [...ctx.conv], ...opts });
}

// ------------------------------------------------------------------ time buckets

const HOUR_MS = 3_600_000;

export function bucketStart(ctx: Pick<Ctx, "interval">, ms: number): number {
  const step = ctx.interval === "hour" ? HOUR_MS : DAY_MS;
  return Math.floor(ms / step) * step;
}

export function bucketLabel(ctx: Pick<Ctx, "interval">, t: number): string {
  return ctx.interval === "hour" ? new Date(t).toISOString().replace(".000Z", "+00:00") : dayOf(t);
}

/** Dense series over the range (up to now), zero-filled. */
export function fillBuckets<K extends string>(
  ctx: Pick<Ctx, "interval" | "start" | "end" | "now">,
  values: Map<number, Record<K, number>>,
  keys: K[],
): ({ date: string } & Record<K, number>)[] {
  const step = ctx.interval === "hour" ? HOUR_MS : DAY_MS;
  const out: ({ date: string } & Record<K, number>)[] = [];
  for (let t = ctx.start; t < ctx.end && t <= ctx.now; t += step) {
    const v = values.get(t);
    const row = { date: bucketLabel(ctx, t) } as { date: string } & Record<K, number>;
    for (const k of keys) (row as Record<string, unknown>)[k] = v?.[k] ?? 0;
    out.push(row);
  }
  return out;
}

// ------------------------------------------------------------------ session helpers

/**
 * Length of a session. An app session can span a stay in the background, which is not use: the time between leaving the
 * app and opening it again is taken out. The time reported as active is a lower bound.
 */
export function sessionMs(r: SessionRecord): number {
  const span = Math.max(0, r.e - r.s);
  if (!r.ax) return span;
  let away = 0;
  let left: number | null = null;
  for (const [t, name] of r.ev) {
    if (name === "$app_background") left = t;
    else if (name === "$app_open" && left !== null) {
      away += Math.max(0, t - left);
      left = null;
    }
  }
  return Math.max(Math.min(r.en, span), span - away);
}

/** True when a session fired one of the conversion events. */
export function converted(r: SessionRecord, conv: Set<string>): boolean {
  if (!conv.size) return false;
  for (const e of r.ev) if (conv.has(e[1])) return true;
  for (const x of r.x) if (conv.has(x[1])) return true;
  return false;
}

/** GA4-style: a session is engaged with >= 10 s of engaged time, >= 2 pageviews, or a conversion. */
export function bounced(r: SessionRecord, conv: Set<string>): boolean {
  return r.pv.length <= 1 && r.en < 10_000 && !converted(r, conv);
}

export const entryPath = (r: SessionRecord): string | null => r.pv[0]?.p ?? null;
export const exitPath = (r: SessionRecord): string | null => r.pv[r.pv.length - 1]?.p ?? null;

/** Pageviews for which the tracker reported time or scroll (the denominator for engagement and scroll depth). */
export const measured = (p: SessionRecord["pv"][number]) => p.d > 0 || p.en > 0 || p.sc > 0;

/** Session start day from a session id (base-36 start time prefix), used to locate stored session data. */
export function dayFromSessionId(id: string): string | null {
  const head = id.split("-")[0];
  const ms = parseInt(head, 36);
  return Number.isFinite(ms) && ms > 1_500_000_000_000 && ms < 4_000_000_000_000 ? dayOf(ms) : null;
}
