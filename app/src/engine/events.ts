/** Event explorer: every event name with counts, and per-event detail with property breakdowns. */
import type { EventDetailResponse, EventListResponse } from "@/api/types";
import type { Props, SessionRecord } from "../../shared/model";
import { bucketStart, fillBuckets, type Ctx } from "./ctx";
import { iso } from "./util";

interface Occurrence {
  ts: number;
  r: SessionRecord;
  path: string | null;
  props: Props | null;
}

/**
 * Every occurrence of an event in the sessions. Custom events come from the session's custom-event list (which keeps
 * their properties); built-in events from the session timeline. Web Vitals and page-load timings are stored on the
 * pageview, so they are counted from there.
 */
export function occurrences(ss: SessionRecord[], name: string | null): Occurrence[] {
  const out: Occurrence[] = [];
  for (const r of ss) {
    for (const [t, ev, idx] of r.ev) {
      if (ev.startsWith("$") && (name === null || ev === name)) out.push({ ts: r.s + t, r, path: r.pv[idx]?.p ?? null, props: null });
    }
    for (const [t, ev, props] of r.x) {
      if (name === null || ev === name) out.push({ ts: r.s + t, r, path: pathAt(r, t), props });
    }
    if (name === null || name === "$web_vitals" || name === "$performance") {
      for (const p of r.pv) {
        if ((name === null || name === "$web_vitals") && p.v) {
          for (const [k, v] of Object.entries(p.v)) out.push({ ts: r.s + p.t, r, path: p.p, props: { name: k.toUpperCase(), value: v } });
        }
        if ((name === null || name === "$performance") && p.ld) {
          out.push({ ts: r.s + p.t, r, path: p.p, props: { load_ms: p.ld[0], dom_ready_ms: p.ld[1], ttfb_ms: p.ld[2] } });
        }
      }
    }
  }
  return out;
}

/** Page the visitor was on at offset t. */
function pathAt(r: SessionRecord, t: number): string | null {
  let path: string | null = null;
  for (const p of r.pv) {
    if (p.t <= t) path = p.p;
    else break;
  }
  return path ?? r.pv[0]?.p ?? null;
}

export function listEvents(ctx: Ctx): EventListResponse {
  const agg = new Map<string, { count: number; v: Set<string>; last: number }>();
  const add = (name: string, ts: number, vid: string) => {
    let a = agg.get(name);
    if (!a) {
      a = { count: 0, v: new Set(), last: 0 };
      agg.set(name, a);
    }
    a.count++;
    a.v.add(vid);
    if (ts > a.last) a.last = ts;
  };
  for (const r of ctx.sessions) {
    for (const [t, ev] of r.ev) if (ev.startsWith("$")) add(ev, r.s + t, r.vid);
    for (const [t, ev] of r.x) add(ev, r.s + t, r.vid);
    for (const p of r.pv) {
      if (p.v) for (let i = 0; i < Object.keys(p.v).length; i++) add("$web_vitals", r.s + p.t, r.vid);
      if (p.ld) add("$performance", r.s + p.t, r.vid);
    }
  }
  return {
    events: [...agg]
      .map(([event, a]) => ({ event, count: a.count, visitors: a.v.size, last_seen: iso(a.last), is_custom: !event.startsWith("$") }))
      .sort((a, b) => b.count - a.count || (a.event < b.event ? -1 : 1))
      .slice(0, 500),
  };
}

function propValue(v: unknown): unknown {
  if (v === null || ["string", "number", "boolean"].includes(typeof v)) return v;
  return JSON.stringify(v);
}

export function eventDetail(ctx: Ctx, event: string): EventDetailResponse {
  const occ = occurrences(ctx.sessions, event);
  const visitors = new Set(occ.map((o) => o.r.vid));
  const buckets = new Map<number, { count: number; v: Set<string> }>();
  for (const o of occ) {
    const b = bucketStart(ctx, o.ts);
    let a = buckets.get(b);
    if (!a) {
      a = { count: 0, v: new Set() };
      buckets.set(b, a);
    }
    a.count++;
    a.v.add(o.r.vid);
  }
  const series = new Map([...buckets].map(([b, a]) => [b, { count: a.count, visitors: a.v.size }]));
  const props = new Map<string, Map<string, { value: unknown; count: number }>>();
  for (const o of occ) {
    if (!o.props) continue;
    for (const [k, raw] of Object.entries(o.props)) {
      const value = propValue(raw);
      const key = JSON.stringify(value);
      let m = props.get(k);
      if (!m) {
        m = new Map();
        props.set(k, m);
      }
      const cur = m.get(key);
      if (cur) cur.count++;
      else m.set(key, { value, count: 1 });
    }
  }
  return {
    event,
    total: occ.length,
    visitors: visitors.size,
    timeseries: fillBuckets(ctx, series, ["count", "visitors"]),
    properties: [...props.keys()]
      .sort()
      .slice(0, 30)
      .map((key) => ({ key, values: [...props.get(key)!.values()].sort((a, b) => b.count - a.count).slice(0, 20) })),
    recent: occ
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 50)
      .map((o) => ({ timestamp: iso(o.ts)!, visitor_id: o.r.vid, session_id: o.r.id, path: o.path, props: o.props ?? {} })),
  };
}
