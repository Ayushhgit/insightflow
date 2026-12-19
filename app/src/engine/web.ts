/** Overview, traffic, pages and engagement reports. */
import type { DetailKey, EngagementResponse, OverviewResponse, PagesResponse, PageRow, TrafficResponse } from "@/api/types";
import type { SessionRecord } from "../../shared/model";
import { bounced, bucketLabel, bucketStart, converted, dimension, entryPath, exitPath, fillBuckets, measured, sessionMs, type Ctx } from "./ctx";
import { avg, changePct, group, iso, median, pct, round } from "./util";

type Metrics = OverviewResponse["metrics"];
type MetricKey = keyof Metrics;

export function coreMetrics(ctx: Pick<Ctx, "sessions" | "conv">): Record<MetricKey, number | null> {
  const ss = ctx.sessions;
  const visitors = new Set<string>();
  const returning = new Set<string>();
  let pageviews = 0;
  let engaged = 0;
  let bounces = 0;
  let conv = 0;
  let crashed = 0;
  for (const r of ss) {
    visitors.add(r.vid);
    if (!r.nw) returning.add(r.vid);
    pageviews += r.pv.length;
    engaged += r.en;
    if (bounced(r, ctx.conv)) bounces++;
    if (converted(r, ctx.conv)) conv++;
    if (r.cr) crashed++;
  }
  const n = ss.length;
  return {
    visitors: visitors.size,
    sessions: n,
    pageviews,
    avg_engagement_s: n ? round(engaged / n / 1000, 1) : null,
    pages_per_session: n ? round(pageviews / n, 2) : null,
    bounce_rate: pct(bounces, n),
    returning_pct: pct(returning.size, visitors.size),
    conversion_rate: ctx.conv.size ? pct(conv, n) : null,
    crash_free_pct: ss.some((r) => r.ax) ? pct(n - crashed, n, 2) : null,
  };
}

export function timeseries(ctx: Ctx) {
  const visitors = new Map<number, Set<string>>();
  const sessions = new Map<number, Set<string>>();
  const pageviews = new Map<number, number>();
  const touch = (b: number, r: SessionRecord) => {
    if (!visitors.has(b)) {
      visitors.set(b, new Set());
      sessions.set(b, new Set());
    }
    visitors.get(b)!.add(r.vid);
    sessions.get(b)!.add(r.id);
  };
  for (const r of ctx.sessions) {
    touch(bucketStart(ctx, r.s), r);
    for (const p of r.pv) {
      const b = bucketStart(ctx, r.s + p.t);
      touch(b, r);
      pageviews.set(b, (pageviews.get(b) ?? 0) + 1);
    }
  }
  const values = new Map<number, Record<"visitors" | "sessions" | "pageviews", number>>();
  for (const [b, v] of visitors) values.set(b, { visitors: v.size, sessions: sessions.get(b)!.size, pageviews: pageviews.get(b) ?? 0 });
  return fillBuckets(ctx, values, ["visitors", "sessions", "pageviews"]);
}

/** Visitors and sessions per value of a session attribute, sessions with pageviews only. */
function bySession(ss: SessionRecord[], key: (r: SessionRecord) => string) {
  return group(
    ss.filter((r) => r.pv.length > 0),
    key,
    () => ({ v: new Set<string>(), s: [] as SessionRecord[] }),
    (a, r) => {
      a.v.add(r.vid);
      a.s.push(r);
    },
  );
}

/** Unique visitors per value of a session attribute. */
function visitorsBy(ss: SessionRecord[], key: (r: SessionRecord) => string, limit = 50) {
  const g = group(ss, key, () => new Set<string>(), (a, r) => a.add(r.vid));
  return [...g].map(([k, v]) => ({ k, visitors: v.size })).sort((a, b) => b.visitors - a.visitors).slice(0, limit);
}

export function overview(ctx: Ctx, prev: Ctx | null): OverviewResponse {
  const cur = coreMetrics(ctx);
  const before = prev ? coreMetrics(prev) : null;
  const metrics = {} as Metrics;
  for (const k of Object.keys(cur) as MetricKey[]) {
    metrics[k] = { value: cur[k], previous: before ? before[k] : null, change_pct: before ? changePct(cur[k], before[k]) : null };
  }
  const sources = [...bySession(ctx.sessions, (r) => r.ch)]
    .map(([channel, a]) => ({ channel, visitors: a.v.size, sessions: a.s.length }))
    .sort((a, b) => b.sessions - a.sessions);
  const devices = visitorsBy(ctx.sessions, (r) => r.dv).map((r) => ({ device_type: r.k, visitors: r.visitors }));
  const inApp = ctx.sessions.filter((r) => r.ax);
  return {
    range: {
      from: iso(ctx.start)!,
      to: iso(ctx.end)!,
      prev_from: prev ? (iso(prev.start) ?? undefined) : undefined,
      prev_to: prev ? (iso(prev.end) ?? undefined) : undefined,
    },
    interval: ctx.interval,
    metrics,
    timeseries: timeseries(ctx),
    previous_timeseries: prev ? timeseries(prev) : [],
    sources,
    devices,
    versions: visitorsBy(inApp, (r) => r.br, 10).map((r) => ({ version: r.k, visitors: r.visitors })),
    platforms: visitorsBy(inApp, (r) => r.os, 10).map((r) => ({ os: r.k, visitors: r.visitors })),
    top_pages: pageStats(ctx.sessions)
      .slice(0, 10)
      .map((p) => ({ path: p.path, pageviews: p.pageviews, visitors: p.visitors })),
  };
}

const DETAILS: DetailKey[] = ["city", "network", "model", "os_version", "language"];

/** Visitors per value; visits that do not tell are left out rather than shown as a large "unknown". */
function detail(ss: SessionRecord[], key: DetailKey) {
  const of = dimension[key];
  return visitorsBy(ss.filter((r) => of(r)), of).map((r) => ({ value: r.k, visitors: r.visitors }));
}

export function traffic(ctx: Ctx): TrafficResponse {
  const ss = ctx.sessions;
  const hasConv = ctx.conv.size > 0;
  const channels = [...bySession(ss, (r) => r.ch)]
    .map(([channel, a]) => ({
      channel,
      visitors: a.v.size,
      sessions: a.s.length,
      bounce_rate: pct(a.s.filter((r) => bounced(r, ctx.conv)).length, a.s.length),
      conversion_rate: hasConv ? pct(a.s.filter((r) => converted(r, ctx.conv)).length, a.s.length) : null,
    }))
    .sort((a, b) => b.sessions - a.sessions);
  const referrers = [...bySession(ss.filter((r) => r.rf && r.ch !== "direct"), (r) => r.rf)]
    .map(([referrer_domain, a]) => ({ referrer_domain, visitors: a.v.size, sessions: a.s.length }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 50);
  const utm = [...group(ss.filter((r) => r.us || r.uc), (r) => JSON.stringify([r.us, r.um, r.uc]), () => ({ v: new Set<string>(), n: 0 }), (a, r) => {
    a.v.add(r.vid);
    a.n++;
  })]
    .map(([k, a]) => {
      const [utm_source, utm_medium, utm_campaign] = JSON.parse(k) as string[];
      return { utm_source, utm_medium, utm_campaign, visitors: a.v.size, sessions: a.n };
    })
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 50);
  const landing = [...bySession(ss, (r) => entryPath(r)!)]
    .map(([path, a]) => ({ path, sessions: a.s.length, bounce_rate: pct(a.s.filter((r) => bounced(r, ctx.conv)).length, a.s.length) }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 50);
  const views = new Map<string, number>();
  for (const r of ss) for (const p of r.pv) views.set(p.p, (views.get(p.p) ?? 0) + 1);
  const exits = [...bySession(ss, (r) => exitPath(r)!)]
    .map(([path, a]) => ({ path, exits: a.s.length, exit_rate: round((100 * a.s.length) / Math.max(views.get(path) ?? 0, 1), 1) }))
    .sort((a, b) => b.exits - a.exits)
    .slice(0, 50);
  return {
    channels,
    referrers,
    utm,
    countries: visitorsBy(ss, (r) => r.co).map((r) => ({ country: r.k, visitors: r.visitors })),
    devices: visitorsBy(ss, (r) => r.dv).map((r) => ({ device_type: r.k, visitors: r.visitors })),
    browsers: visitorsBy(ss, (r) => r.br).map((r) => ({ browser: r.k, visitors: r.visitors })),
    os: visitorsBy(ss, (r) => r.os).map((r) => ({ os: r.k, visitors: r.visitors })),
    details: Object.fromEntries(DETAILS.map((k) => [k, detail(ss, k)])) as TrafficResponse["details"],
    landing_pages: landing,
    exit_pages: exits,
  };
}

export function pageStats(ss: SessionRecord[]): PageRow[] {
  const g = new Map<string, { pv: number; v: Set<string>; en: number[]; sc: number[]; entries: number; exits: number }>();
  const get = (p: string) => {
    let a = g.get(p);
    if (!a) {
      a = { pv: 0, v: new Set(), en: [], sc: [], entries: 0, exits: 0 };
      g.set(p, a);
    }
    return a;
  };
  for (const r of ss) {
    for (const p of r.pv) {
      const a = get(p.p);
      a.pv++;
      a.v.add(r.vid);
      if (measured(p)) {
        a.en.push(p.en);
        a.sc.push(p.sc);
      }
    }
    if (r.pv.length) {
      get(entryPath(r)!).entries++;
      get(exitPath(r)!).exits++;
    }
  }
  return [...g]
    .map(([path, a]) => {
      const en = avg(a.en);
      const sc = avg(a.sc);
      return {
        path,
        pageviews: a.pv,
        visitors: a.v.size,
        avg_engagement_s: en === null ? null : round(en / 1000, 1),
        avg_scroll_pct: sc === null ? null : round(sc, 1),
        entries: a.entries,
        exits: a.exits,
      };
    })
    .sort((a, b) => b.pageviews - a.pageviews || (a.path < b.path ? -1 : 1));
}

export function pages(ctx: Ctx): PagesResponse {
  return { pages: pageStats(ctx.sessions).slice(0, 200) };
}

const DURATION_BUCKETS: [string, number, number][] = [
  ["0-10s", 0, 10],
  ["10-30s", 10, 30],
  ["30-60s", 30, 60],
  ["1-3m", 60, 180],
  ["3-10m", 180, 600],
  ["10m+", 600, Infinity],
];

/** Rage or dead clicked elements, by selector and page. */
export function frustratedElements(ss: SessionRecord[], kind: "r" | "d", limit = 20) {
  const g = new Map<string, { selector: string; text: string | null; path: string; count: number }>();
  for (const r of ss) {
    for (const [sel, text, idx, k] of r.el) {
      if (k !== kind) continue;
      const path = r.pv[idx]?.p ?? "/";
      const key = sel + "\u0000" + path;
      const a = g.get(key);
      if (a) {
        a.count++;
        if (!a.text && text) a.text = text;
      } else g.set(key, { selector: sel, text: text || null, path, count: 1 });
    }
  }
  return [...g.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

export function engagement(ctx: Ctx): EngagementResponse {
  const ss = ctx.sessions;
  const n = ss.length;
  const durs = ss.map((r) => sessionMs(r) / 1000);
  const r1 = (v: number | null) => (n && v !== null ? round(v, 1) : null);
  const f = { rage_clicks: 0, dead_clicks: 0, errors: 0, quickbacks: 0, sessions_with_rage: 0, sessions_with_errors: 0, total_sessions: n };
  for (const r of ss) {
    f.rage_clicks += r.n.rage;
    f.dead_clicks += r.n.dead;
    f.errors += r.n.err;
    f.quickbacks += r.n.qb;
    if (r.n.rage > 0) f.sessions_with_rage++;
    if (r.n.err > 0) f.sessions_with_errors++;
  }
  const scrolls: number[] = [];
  for (const r of ss) for (const p of r.pv) if (measured(p)) scrolls.push(p.sc);
  const scrollMap = new Map<number, number>();
  for (const s of scrolls) {
    const b = Math.min(100, Math.floor(s / 10) * 10);
    scrollMap.set(b, (scrollMap.get(b) ?? 0) + 1);
  }
  const ts = group(ss, (r) => String(bucketStart(ctx, r.s)), () => ({ en: [] as number[], d: [] as number[] }), (a, r) => {
    a.en.push(r.en / 1000);
    a.d.push(sessionMs(r) / 1000);
  });
  const forms = group(
    ss.flatMap((r) => r.fm.map(([form, idx, sub]) => ({ form, path: r.pv[idx]?.p ?? "/", sub }))),
    (x) => x.form + "\u0000" + x.path,
    () => ({ form: "", path: "", starts: 0, submits: 0 }),
    (a, x) => {
      a.form = x.form;
      a.path = x.path;
      a.starts++;
      if (x.sub) a.submits++;
    },
  );
  const scrollAvg = avg(scrolls);
  return {
    avg_engagement_s: r1(avg(ss.map((r) => r.en / 1000))),
    avg_session_duration_s: r1(avg(durs)),
    median_session_duration_s: r1(median(durs)),
    avg_scroll_pct: scrollAvg === null ? null : round(scrollAvg, 1),
    interactions_per_session: r1(avg(ss.map((r) => r.n.clk))),
    frustration: f,
    timeseries: [...ts]
      .map(([b, a]) => ({ t: Number(b), a }))
      .sort((x, y) => x.t - y.t)
      .map(({ t, a }) => ({
        date: bucketLabel(ctx, t),
        avg_engagement_s: round(avg(a.en) ?? 0, 1),
        avg_session_duration_s: round(avg(a.d) ?? 0, 1),
      })),
    scroll_distribution: Array.from({ length: 11 }, (_, i) => ({ bucket: i * 10, pageviews: scrollMap.get(i * 10) ?? 0 })),
    duration_distribution: DURATION_BUCKETS.map(([bucket, lo, hi]) => ({ bucket, sessions: durs.filter((d) => d >= lo && d < hi).length })),
    top_rage_elements: frustratedElements(ss, "r"),
    top_dead_elements: frustratedElements(ss, "d"),
    forms: [...forms.values()]
      .map((a) => ({ ...a, abandons: a.starts - a.submits, completion_rate: pct(a.submits, a.starts) }))
      .sort((a, b) => b.starts - a.starts)
      .slice(0, 50),
  };
}
