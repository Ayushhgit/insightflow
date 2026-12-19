/**
 * The dashboard's analytics engine (app/src/engine), run in Node against the live Worker's /api/data endpoints.
 * The e2e suite asserts on exactly what the dashboard would compute and show.
 */
import { readFileSync } from "node:fs";
import type { Source } from "../app/src/engine/ctx";
import { Analysis } from "../app/src/engine/analysis";
import type { DataIndex, DayFile, HeatPart, LogEvent, SessionRecord } from "../app/shared/model";

export const APP = (process.env.APP_URL || "http://localhost:5190").replace(/\/+$/, "");
export const API = `${APP}/api`;

export function loadState() {
  return JSON.parse(readFileSync(new URL("./.state.json", import.meta.url), "utf8")) as {
    email: string;
    password: string;
    token: string;
    projectId: string;
    publicKey: string;
  };
}

export class HttpSource implements Source {
  constructor(
    readonly projectId: string,
    /** Replaceable: a token outlives neither a long build nor a slow device. */
    public token: string,
  ) {}

  now() {
    return Date.now();
  }

  async get(path: string, q: Record<string, string>): Promise<Response> {
    const qs = new URLSearchParams({ project_id: this.projectId, ...q });
    return fetch(`${API}${path}?${qs}`, { headers: { Authorization: `Bearer ${this.token}` } });
  }

  async json<T>(path: string, q: Record<string, string> = {}): Promise<T> {
    const r = await this.get(path, q);
    if (!r.ok) throw new Error(`${path} → ${r.status} ${await r.text()}`);
    return r.json() as Promise<T>;
  }

  index() {
    return this.json<DataIndex>("/data/index");
  }

  async days(from: string, to: string): Promise<DayFile[]> {
    const idx = await this.index();
    const want = idx.days.filter((d) => d >= from && d <= to);
    const out: DayFile[] = [];
    for (let i = 0; i < want.length; i += 14) {
      out.push(...(await this.json<{ days: DayFile[] }>("/data/days", { days: want.slice(i, i + 14).join(",") })).days);
    }
    return out;
  }

  async conversionEvents(): Promise<string[]> {
    const r = await fetch(`${API}/projects/${this.projectId}`, { headers: { Authorization: `Bearer ${this.token}` } });
    return ((await r.json()) as { settings: { conversion_events: string[] } }).settings.conversion_events;
  }

  async heat(path: string, days: string[]): Promise<HeatPart[]> {
    return (await this.json<{ parts: HeatPart[] }>("/data/heat", { path, days: days.join(",") })).parts;
  }

  async session(id: string, day: string) {
    const r = await this.get("/data/session", { id, day });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`/data/session → ${r.status}`);
    return (await r.json()) as { live: boolean; record: SessionRecord; log: LogEvent[] };
  }

  async replay(id: string, day: string) {
    const r = await this.get("/data/replay", { id, day });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`/data/replay → ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }
}

/** Analysis over today's data (UTC), as the dashboard's default "today" range computes it. */
export function today(src: Source, filters = []) {
  const d = new Date().toISOString().slice(0, 10);
  return new Analysis(src, d, d, filters);
}
