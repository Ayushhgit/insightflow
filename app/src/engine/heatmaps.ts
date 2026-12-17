/**
 * Heatmaps. The Worker keeps pre-aggregated heat per (day, page, device): click cells, movement cells, scroll reach
 * and candidate sessions whose replay can serve as the page background. The engine merges the days in range.
 */
import { EventType, FORMAT_VERSION, type ReplayEvent } from "@insightflow/replay";
import { ApiError } from "@/api/client";
import type { ClickHeatmap, DeviceType, HeatmapPage, MovementHeatmap, ScrollHeatmap, SnapshotResponse } from "@/api/types";
import { emptyDevice, mergeParts, SCROLL_BUCKETS } from "../../shared/heat";
import { isAppUrl, pathOf, type HeatDevice } from "../../shared/model";
import type { Ctx } from "./ctx";
import { replay } from "./sessions";
import { iso, round } from "./util";

const DEVICES: DeviceType[] = ["desktop", "tablet", "mobile"];
const DAYS_PER_REQUEST = 14;

export function checkDevice(d: string): DeviceType {
  if (!DEVICES.includes(d as DeviceType)) throw new ApiError(422, "device_type must be desktop|tablet|mobile");
  return d as DeviceType;
}

export function heatmapPages(ctx: Ctx, device: DeviceType): HeatmapPage[] {
  const views = new Map<string, number>();
  const scrolled = new Set<string>();
  for (const r of ctx.sessions) {
    if (r.dv !== device) continue;
    for (const p of r.pv) {
      views.set(p.p, (views.get(p.p) ?? 0) + 1);
      if (p.sc > 0) scrolled.add(p.p);
    }
  }
  const clicks = new Map<string, number>();
  const snaps = new Set<string>();
  for (const hx of ctx.hx.values()) {
    for (const [path, devs] of Object.entries(hx)) {
      const v = devs[device];
      if (!v) continue;
      clicks.set(path, (clicks.get(path) ?? 0) + v[0]);
      if (v[2]) snaps.add(path);
    }
  }
  return [...views]
    .map(([path, pageviews]) => ({ path, pageviews, clicks: clicks.get(path) ?? 0, has_snapshot: snaps.has(path), scrolls: scrolled.has(path) }))
    .sort((a, b) => b.pageviews - a.pageviews || (a.path < b.path ? -1 : 1))
    .slice(0, 200);
}

/** Merged heat for one page and device across the range. */
export async function pageHeat(ctx: Ctx, path: string, device: DeviceType): Promise<HeatDevice> {
  const days = [...ctx.hx].filter(([, hx]) => hx[path]?.[device]).map(([d]) => d);
  const chunks: string[][] = [];
  for (let i = 0; i < days.length; i += DAYS_PER_REQUEST) chunks.push(days.slice(i, i + DAYS_PER_REQUEST));
  const parts = (await Promise.all(chunks.map((c) => ctx.src.heat(path, c)))).flat();
  return mergeParts(path, parts).d[device] ?? emptyDevice();
}

export function clickMap(h: HeatDevice): ClickHeatmap {
  const points = h.c
    .filter((c) => c[7] > 0)
    .map(([selector, ex, ey, xs, ys, dws, dhs, n]) => ({
      x: Math.round(xs / n),
      y: Math.round(ys / n),
      doc_w: Math.round(dws / n),
      doc_h: Math.round(dhs / n),
      selector,
      ex,
      ey,
      count: n,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5000);
  const total = points.reduce((s, p) => s + p.count, 0);
  const bySel = new Map<string, { clicks: number; rage: number; dead: number }>();
  for (const c of h.c) {
    const a = bySel.get(c[0]) ?? { clicks: 0, rage: 0, dead: 0 };
    a.clicks += c[7];
    a.rage += c[8];
    a.dead += c[9];
    bySel.set(c[0], a);
  }
  return {
    total_clicks: total,
    points,
    top_elements: [...bySel]
      .map(([selector, a]) => ({
        selector,
        text: h.t[selector] ?? null,
        clicks: a.clicks,
        rage_clicks: a.rage,
        dead_clicks: a.dead,
        pct: total ? round((100 * a.clicks) / total, 1) : 0,
      }))
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 30),
  };
}

export function scrollMap(h: HeatDevice): ScrollHeatmap {
  const n = h.pv;
  return {
    pageviews: n,
    avg_fold_px: h.f[2] ? Math.round(h.f[0] / h.f[2]) : null,
    avg_doc_height: h.f[2] ? Math.round(h.f[1] / h.f[2]) : null,
    buckets: Array.from({ length: SCROLL_BUCKETS }, (_, i) => ({ depth_pct: i * 5, reached_pct: n ? round((100 * (h.s[i] ?? 0)) / n, 1) : 0 })),
  };
}

export function movementMap(h: HeatDevice): MovementHeatmap {
  const points = h.m.map(([x, y, doc_w, count]) => ({ x, y, doc_w, count })).sort((a, b) => b.count - a.count);
  return { total_points: points.reduce((s, p) => s + p.count, 0), points };
}

/**
 * The page as recorded in a replay: the Meta + Snapshot pair for this page, plus DOM and style changes in the next
 * 1.5 s (content rendered just after load completes the picture). App screens mostly load their data after they appear,
 * so for them it is up to 5 s, or until the first tap.
 */
export function snapshotFrom(events: ReplayEvent[], path: string): { meta: ReplayEvent; events: ReplayEvent[] } | null {
  let meta: number | null = null;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === EventType.Meta) {
      const d = e.data as { v?: number; href?: string };
      meta = d?.v === FORMAT_VERSION && pathOf(d.href) === path ? i : null;
    } else if (e.type === EventType.Snapshot && meta !== null) {
      const app = isAppUrl((events[meta].data as { href?: string }).href);
      const rest = events.slice(i + 1);
      const end = app ? rest.findIndex((x) => x.type === EventType.Click || x.type === EventType.Meta) : -1;
      const tail = (end < 0 ? rest : rest.slice(0, end)).filter(
        (x) => (x.type === EventType.Mutation || x.type === EventType.Style) && x.timestamp - e.timestamp < (app ? 5000 : 1500),
      );
      return { meta: events[meta], events: [events[meta], e, ...tail] };
    }
  }
  return null;
}

export async function snapshot(ctx: Ctx, path: string, h: HeatDevice): Promise<SnapshotResponse> {
  const candidates = [...h.snap].sort((a, b) => b[1] - a[1]);
  const clicked = h.c.filter((c) => c[7] > 0);
  const clicks = clicked.reduce((s, c) => s + c[7], 0);
  const avgW = clicks ? clicked.reduce((s, c) => s + c[5], 0) / clicks : 0;
  for (const [sid, ts] of candidates) {
    let events: ReplayEvent[];
    try {
      events = (await replay(ctx.src, sid)).events as ReplayEvent[];
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) continue;
      throw e;
    }
    const found = snapshotFrom(events, path);
    if (!found) continue;
    const md = found.meta.data as { width?: number; height?: number };
    return {
      session_id: sid,
      timestamp: iso(ts)!,
      doc_w: Math.round(md.width || avgW || 1280),
      doc_h: Math.round((h.f[2] ? h.f[1] / h.f[2] : 0) || md.height || 800),
      events: found.events,
    };
  }
  throw new ApiError(404, "No page snapshot recorded yet for this page/device. Enable session replay to capture one.");
}
