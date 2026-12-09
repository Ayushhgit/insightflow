/** Core Web Vitals, page-load timing, JavaScript errors and failed resources. */
import type { PerformanceResponse, VitalKey, VitalSummary } from "@/api/types";
import type { SessionRecord } from "../../shared/model";
import { bucketLabel, bucketStart, type Ctx } from "./ctx";
import { avg, iso, quantile, round } from "./util";

/** web.dev thresholds: good <= first, poor > second. LCP/INP/FCP/TTFB in ms, CLS unitless. */
export const THRESHOLDS: Record<VitalKey, [number, number]> = {
  lcp: [2500, 4000],
  inp: [200, 500],
  cls: [0.1, 0.25],
  fcp: [1800, 3000],
  ttfb: [800, 1800],
};
const KEYS = Object.keys(THRESHOLDS) as VitalKey[];

interface Sample {
  key: VitalKey;
  value: number;
  path: string;
  device: string;
  browser: string;
  ts: number;
}

const clean = (v: number | null, key: VitalKey) => (v === null ? null : round(v, key === "cls" ? 3 : 0));

function samples(ss: SessionRecord[]): Sample[] {
  const out: Sample[] = [];
  for (const r of ss) {
    for (const p of r.pv) {
      if (!p.v) continue;
      for (const k of KEYS) {
        const v = p.v[k];
        if (typeof v === "number") out.push({ key: k, value: v, path: p.p, device: r.dv, browser: r.br, ts: r.s + p.t });
      }
    }
  }
  return out;
}

function p75s(list: Sample[]): Record<VitalKey, number | null> & { samples: number } {
  const by: Record<VitalKey, number[]> = { lcp: [], inp: [], cls: [], fcp: [], ttfb: [] };
  for (const s of list) by[s.key].push(s.value);
  const out = { samples: list.length } as Record<VitalKey, number | null> & { samples: number };
  for (const k of KEYS) out[k] = clean(quantile(by[k], 0.75), k);
  return out;
}

function grouped<K extends string>(list: Sample[], key: (s: Sample) => string, name: K, limit = 30) {
  const g = new Map<string, Sample[]>();
  for (const s of list) {
    const k = key(s);
    const arr = g.get(k);
    if (arr) arr.push(s);
    else g.set(k, [s]);
  }
  return [...g]
    .map(([k, l]) => ({ [name]: k, ...p75s(l) }) as { [P in K]: string } & ReturnType<typeof p75s>)
    .sort((a, b) => b.samples - a.samples)
    .slice(0, limit);
}

export function performance(ctx: Ctx): PerformanceResponse {
  const all = samples(ctx.sessions);
  const vitals = {} as Record<VitalKey, VitalSummary>;
  for (const k of KEYS) {
    const vals = all.filter((s) => s.key === k).map((s) => s.value);
    const [good, poor] = THRESHOLDS[k];
    const total = vals.length;
    const g = vals.filter((v) => v <= good).length;
    const p = vals.filter((v) => v > poor).length;
    vitals[k] = {
      p75: total ? clean(quantile(vals, 0.75), k) : null,
      good_pct: total ? round((100 * g) / total, 1) : null,
      needs_pct: total ? round((100 * (total - g - p)) / total, 1) : null,
      poor_pct: total ? round((100 * p) / total, 1) : null,
      samples: total,
    };
  }
  const ts = new Map<number, Sample[]>();
  for (const s of all) {
    const b = bucketStart(ctx, s.ts);
    const arr = ts.get(b);
    if (arr) arr.push(s);
    else ts.set(b, [s]);
  }
  const errors = new Map<string, { message: string; source: string | null; count: number; s: Set<string>; last: number }>();
  const failed = new Map<string, { url: string; resource_type: string | null; count: number }>();
  const load = new Map<string, { l: number[]; d: number[]; t: number[] }>();
  for (const r of ctx.sessions) {
    for (const [message, source] of r.er) {
      const k = message + "\u0000" + source;
      const a = errors.get(k) ?? { message, source: source || null, count: 0, s: new Set<string>(), last: 0 };
      a.count++;
      a.s.add(r.id);
      a.last = Math.max(a.last, r.e);
      errors.set(k, a);
    }
    for (const [url, type] of r.rs) {
      const k = url + "\u0000" + type;
      const a = failed.get(k) ?? { url, resource_type: type || null, count: 0 };
      a.count++;
      failed.set(k, a);
    }
    for (const p of r.pv) {
      if (!p.ld) continue;
      const a = load.get(p.p) ?? { l: [], d: [], t: [] };
      a.l.push(p.ld[0]);
      a.d.push(p.ld[1]);
      a.t.push(p.ld[2]);
      load.set(p.p, a);
    }
  }
  const r0 = (v: number | null) => (v === null ? null : Math.round(v));
  const devices = grouped(all, (s) => s.device, "device_type");
  const browsers = grouped(all, (s) => s.browser, "browser");
  return {
    vitals,
    timeseries: [...ts]
      .sort((a, b) => a[0] - b[0])
      .map(([b, list]) => {
        const { samples: _n, ...v } = p75s(list);
        return { date: bucketLabel(ctx, b), ...v };
      }),
    by_page: grouped(all, (s) => s.path, "path"),
    by_device: devices.map((d) => ({ device_type: d.device_type, lcp: d.lcp, inp: d.inp, cls: d.cls, samples: d.samples })),
    by_browser: browsers.map((d) => ({ browser: d.browser, lcp: d.lcp, inp: d.inp, cls: d.cls, samples: d.samples })),
    errors: [...errors.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 50)
      .map((e) => ({ message: e.message, source: e.source, count: e.count, sessions: e.s.size, last_seen: iso(e.last) })),
    failed_resources: [...failed.values()].sort((a, b) => b.count - a.count).slice(0, 50),
    page_load: [...load]
      .map(([path, a]) => ({ path, avg_load_ms: r0(avg(a.l)), avg_dom_ready_ms: r0(avg(a.d)), avg_ttfb_ms: r0(avg(a.t)), samples: a.l.length }))
      .sort((a, b) => b.samples - a.samples)
      .slice(0, 50),
  };
}
