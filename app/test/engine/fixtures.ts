/**
 * Builds session records the way production does: raw tracker events run through the Worker's sessionizer
 * (worker/do/sessionize.ts) and heat accumulator, then grouped into day files like GET /api/data/days returns.
 */
import { HeatAcc, indexEntry } from "../../shared/heat";
import { dayOf, pathOf, type AppInfo, type DayFile, type DeviceType, type HeatPart, type LogEvent, type Props, type SessionRecord, type VisitorDevice, type VisitorGeo } from "../../shared/model";
import type { Source } from "../../src/engine/ctx";
import { trafficSource } from "../../worker/enrich";
import { applyEvent, finishSession, markReplay, newSession } from "../../worker/do/sessionize";
import type { CleanEvent, IngestBatch } from "../../worker/do/types";

export const T = (iso: string) => Date.parse(iso);

export interface VisitOpts {
  vid: string;
  start: number;
  device?: DeviceType;
  browser?: string;
  os?: string;
  country?: string;
  firstSeen?: number;
  newVisitor?: boolean;
  referrer?: string;
  uid?: string;
  /** Set for a session in an app. */
  app?: AppInfo;
  deviceInfo?: VisitorDevice;
  geo?: VisitorGeo;
}

/** [offset seconds, event name, props, url (pageviews)] */
export type Step = [number, string, Props?, string?];

export interface Built {
  record: SessionRecord;
  log: LogEvent[];
  heat: HeatAcc;
}

let seq = 0;

export function visit(o: VisitOpts, steps: Step[], replayFrames = 0): Built {
  const sid = `${o.start.toString(36)}-${(++seq).toString(36).padStart(12, "0")}`;
  const heat = new HeatAcc();
  const batch = {
    ua: { browser: o.browser ?? "Chrome", os: o.os ?? "Windows", device: o.device ?? "desktop" },
    country: o.country ?? "IN",
    firstSeen: o.firstSeen ?? o.start,
    app: o.app,
    device: o.deviceInfo,
    geo: o.geo,
  } as IngestBatch;
  let url = o.app ? `app://${o.app.id}/Home` : "https://shop.test/";
  let pvid: string | null = null;
  let st: ReturnType<typeof newSession> | null = null;
  let first = true;
  steps.forEach(([sec, name, props, u], i) => {
    if (name === "$pageview") {
      url = u ?? url;
      pvid = `pv-${sid}-${i}`;
    }
    const path = pathOf(url);
    const ev: CleanEvent = {
      uuid: `${sid}-${i}`,
      name,
      ts: o.start + sec * 1000,
      vid: o.vid,
      sid,
      pvid,
      uid: o.uid ?? null,
      url,
      path,
      vh: 800,
      dh: 2400,
      dw: o.device === "mobile" ? 390 : 1280,
      nv: o.newVisitor ?? true,
      ss: o.start,
      props: props ?? null,
      src: name === "$pageview" ? trafficSource(url, first ? (o.referrer ?? "") : url) : undefined,
    };
    if (name === "$pageview") first = false;
    if (!st) st = newSession(ev, batch);
    applyEvent(st, ev, heat, true);
    if (i === 0 && replayFrames) markReplay(st, replayFrames, heat);
  });
  finishSession(st!);
  return { record: st!.rec, log: st!.log, heat };
}

/** In-memory Source over built sessions (one day file per session start day). */
export class MemorySource implements Source {
  projectId = "p1";
  replays = new Map<string, Uint8Array>();
  requests: string[] = [];
  private byDay = new Map<string, Built[]>();

  constructor(
    built: Built[],
    private conv: string[],
    private nowMs: number,
  ) {
    for (const b of built) {
      const d = dayOf(b.record.s);
      this.byDay.set(d, [...(this.byDay.get(d) ?? []), b]);
    }
  }

  now() {
    return this.nowMs;
  }

  private heatOf(day: string) {
    const acc = new HeatAcc();
    for (const b of this.byDay.get(day) ?? []) acc.absorb(b.heat.parts());
    return acc;
  }

  async days(from: string, to: string): Promise<DayFile[]> {
    this.requests.push(`days ${from}..${to}`);
    return [...this.byDay.keys()]
      .filter((d) => d >= from && d <= to)
      .map((day) => {
        const parts = this.heatOf(day).parts();
        const hx: DayFile["hx"] = {};
        for (const p of parts) hx[p.path] = indexEntry(p);
        // A copy, as a fetch would return.
        return JSON.parse(JSON.stringify({ day, final: true, hx, sessions: this.byDay.get(day)!.map((b) => b.record) })) as DayFile;
      });
  }

  async conversionEvents() {
    return this.conv;
  }

  async heat(path: string, days: string[]): Promise<HeatPart[]> {
    this.requests.push(`heat ${path} ${days.join(",")}`);
    return days.map((d) => this.heatOf(d).part(path)).filter((p): p is HeatPart => !!p);
  }

  async session(id: string, day: string) {
    const b = (this.byDay.get(day) ?? []).find((x) => x.record.id === id);
    return b ? { live: false, record: structuredClone(b.record), log: structuredClone(b.log) } : null;
  }

  async replay(id: string, day: string) {
    const b = (this.byDay.get(day) ?? []).find((x) => x.record.id === id);
    return b ? (this.replays.get(id) ?? null) : null;
  }
}
