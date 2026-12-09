/**
 * One analysis scope (project, range, filters) with lazily loaded contexts, and every report as a method. The
 * dashboard pages, the insight rules and the AI tools all go through this class.
 */
import type { DeviceType, Filter, FunnelBreakdown, FunnelResult, FunnelStep, Identity } from "@/api/types";
import { DAY_MS, dayOf, type HeatPart } from "../../shared/model";
import { mergeParts } from "../../shared/heat";
import { loadCtx, previousRange, type Ctx, type Source } from "./ctx";
import { eventDetail, listEvents } from "./events";
import { computeFunnel } from "./funnels";
import { clickMap, heatmapPages, movementMap, pageHeat, scrollMap, snapshot } from "./heatmaps";
import { journeys } from "./journeys";
import { performance } from "./performance";
import { dayNRetention, retention } from "./retention";
import { listSessions, type SessionQuery } from "./sessions";
import { engagement, overview, pages, timeseries, traffic } from "./web";

export class Analysis {
  private memo = new Map<string, Promise<Ctx>>();

  constructor(
    readonly src: Source,
    readonly from: string,
    readonly to: string,
    readonly filters: Filter[],
  ) {}

  private load(key: string, f: () => Promise<Ctx>): Promise<Ctx> {
    let p = this.memo.get(key);
    if (!p) {
      p = f();
      this.memo.set(key, p);
      p.catch(() => this.memo.delete(key));
    }
    return p;
  }

  ctx(): Promise<Ctx> {
    return this.load("cur", () => loadCtx(this.src, this.from, this.to, this.filters));
  }

  /** Context without filters (heatmaps ignore filters). */
  unfiltered(): Promise<Ctx> {
    if (!this.filters.length) return this.ctx();
    return this.load("raw", () => loadCtx(this.src, this.from, this.to, []));
  }

  async prev(): Promise<Ctx> {
    const cur = await this.ctx();
    const [f, t] = previousRange(this.from, this.to);
    return this.load("prev", () => loadCtx(this.src, f, t, this.filters, { conv: [...cur.conv] }));
  }

  async overview(compare = true) {
    const [c, p] = await Promise.all([this.ctx(), compare ? this.prev() : null]);
    return overview(c, p);
  }

  async timeseries() {
    const c = await this.ctx();
    return { interval: c.interval, series: timeseries(c) };
  }

  traffic = async () => traffic(await this.ctx());
  pages = async () => pages(await this.ctx());
  engagement = async () => engagement(await this.ctx());
  events = async () => listEvents(await this.ctx());
  event = async (name: string) => eventDetail(await this.ctx(), name);
  sessions = async (q: SessionQuery) => listSessions(await this.ctx(), q);
  performance = async () => performance(await this.ctx());
  journeys = async (page: string | null, steps?: number) => journeys((await this.ctx()).sessions, page, steps);
  retention = (interval: string, identity: string, periods?: number) =>
    retention(this.src, this.from, this.to, this.filters, interval, identity, periods);

  async funnel(
    steps: FunnelStep[],
    windowDays = 7,
    breakdown: FunnelBreakdown | null = null,
    identity: Identity = "visitor",
    withPrevious = false,
  ): Promise<FunnelResult> {
    const win = Math.max(1, Math.min(90, Math.floor(windowDays) || 7));
    const conv = (await this.ctx()).conv;
    const cur = await this.load(`funnel:${win}`, () => loadCtx(this.src, this.from, this.to, this.filters, { extraDays: win, conv: [...conv] }));
    const result = computeFunnel(cur, steps, { windowDays: win, breakdown, identity });
    if (withPrevious) {
      const [f, t] = previousRange(this.from, this.to);
      const prev = await this.load(`pfunnel:${win}`, () => loadCtx(this.src, f, t, this.filters, { extraDays: win, conv: [...conv] }));
      result.previous = { steps: computeFunnel(prev, steps, { windowDays: win, identity }).steps.map((s) => ({ count: s.count })) };
    }
    return result;
  }

  heatmapPages = async (device: DeviceType) => heatmapPages(await this.unfiltered(), device);
  clicks = async (path: string, device: DeviceType) => clickMap(await pageHeat(await this.unfiltered(), path, device));
  scrolls = async (path: string, device: DeviceType) => scrollMap(await pageHeat(await this.unfiltered(), path, device));
  movement = async (path: string, device: DeviceType) => movementMap(await pageHeat(await this.unfiltered(), path, device));
  async snapshot(path: string, device: DeviceType) {
    const c = await this.unfiltered();
    return snapshot(c, path, await pageHeat(c, path, device));
  }

  /** Heat for a page across all devices (AI click-target tool). */
  async pageHeatAll(path: string): Promise<HeatPart> {
    const c = await this.unfiltered();
    const days = [...c.hx].filter(([, hx]) => hx[path]).map(([d]) => d);
    const parts: HeatPart[] = [];
    for (let i = 0; i < days.length; i += 14) parts.push(...(await this.src.heat(path, days.slice(i, i + 14))));
    return mergeParts(path, parts);
  }

  /** D7 visitor retention for this range and the previous one (insights). */
  async d7Pair(): Promise<[number | null, number | null]> {
    const [pf] = previousRange(this.from, this.to);
    const now = this.src.now();
    const start = Date.parse(this.from + "T00:00:00Z");
    const end = Date.parse(this.to + "T00:00:00Z") + DAY_MS;
    const prevStart = Date.parse(pf + "T00:00:00Z");
    const last = dayOf(Math.min(end + 8 * DAY_MS, now));
    const all = (await this.load("d7", () => loadCtx(this.src, pf, last < this.to ? this.to : last, [], { conv: [] }))).sessions;
    return [dayNRetention(all, "visitor", start, end, now, 7), dayNRetention(all, "visitor", prevStart, start, now, 7)];
  }
}
