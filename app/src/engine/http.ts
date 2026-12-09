/**
 * The dashboard's data source: the Worker's /api/data endpoints. Finished days never change (until a visitor deletion
 * bumps the project's epoch), so they are kept in memory and in IndexedDB; days that can still change are re-fetched
 * after a short time.
 */
import { api, apiResponse, ApiError } from "@/api/client";
import type { EventDefinition, Project } from "@/api/types";
import type { DataIndex, DayFile, HeatPart, LogEvent, SessionRecord } from "../../shared/model";
import type { Source } from "./ctx";

const INDEX_TTL_MS = 15_000;
const OPEN_DAY_TTL_MS = 20_000;
const PROJECT_TTL_MS = 30_000;
const DAYS_PER_REQUEST = 14;
const PARALLEL_REQUESTS = 4;

// ------------------------------------------------------------------ IndexedDB (best effort: private windows may refuse)

const DB_NAME = "insightflow-engine";
const STORE = "days";
let dbp: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  if (!dbp) {
    dbp = new Promise((resolve) => {
      try {
        if (typeof indexedDB === "undefined") return resolve(null);
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbp;
}

interface Stored {
  epoch: number;
  file: DayFile;
}

async function idbGet(keys: string[]): Promise<(Stored | undefined)[]> {
  const d = await db();
  if (!d || !keys.length) return keys.map(() => undefined);
  return new Promise((resolve) => {
    try {
      const tx = d.transaction(STORE, "readonly");
      const st = tx.objectStore(STORE);
      const out: (Stored | undefined)[] = new Array(keys.length);
      keys.forEach((k, i) => {
        const r = st.get(k);
        r.onsuccess = () => (out[i] = r.result as Stored | undefined);
      });
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve(keys.map(() => undefined));
    } catch {
      resolve(keys.map(() => undefined));
    }
  });
}

async function idbPut(entries: [string, Stored][]): Promise<void> {
  const d = await db();
  if (!d || !entries.length) return;
  try {
    const tx = d.transaction(STORE, "readwrite");
    const st = tx.objectStore(STORE);
    for (const [k, v] of entries) st.put(v, k);
  } catch {
    /* quota or private mode: the memory cache still works */
  }
}

async function idbDropProject(projectId: string): Promise<void> {
  const d = await db();
  if (!d) return;
  try {
    const tx = d.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(IDBKeyRange.bound(`${projectId}|`, `${projectId}|￿`));
  } catch {
    /* ignore */
  }
}

// ------------------------------------------------------------------ source

async function getOr404<T>(path: string, query: Record<string, string>): Promise<T | null> {
  try {
    return await api<T>(path, { query });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export class HttpSource implements Source {
  private idx: { at: number; data: Promise<DataIndex> } | null = null;
  private epoch: number | null = null;
  private files = new Map<string, { at: number; file: DayFile }>();
  private proj: { at: number; data: Promise<{ project: Project; conv: string[] }> } | null = null;

  constructor(readonly projectId: string) {}

  now() {
    return Date.now();
  }

  index(): Promise<DataIndex> {
    if (!this.idx || Date.now() - this.idx.at > INDEX_TTL_MS) {
      const data = api<DataIndex>("/data/index", { query: { project_id: this.projectId } });
      this.idx = { at: Date.now(), data };
      data.catch(() => (this.idx = null));
    }
    return this.idx.data;
  }

  private setEpoch(epoch: number) {
    if (this.epoch !== null && this.epoch !== epoch) {
      this.files.clear();
      void idbDropProject(this.projectId);
    }
    this.epoch = epoch;
  }

  async days(from: string, to: string): Promise<DayFile[]> {
    const idx = await this.index();
    this.setEpoch(idx.epoch);
    const want = idx.days.filter((d) => d >= from && d <= to);
    const now = Date.now();
    const out: DayFile[] = [];
    let missing: string[] = [];
    for (const d of want) {
      const m = this.files.get(d);
      if (m && (m.file.final || now - m.at < OPEN_DAY_TTL_MS)) out.push(m.file);
      else missing.push(d);
    }
    if (missing.length) {
      const stored = await idbGet(missing.map((d) => `${this.projectId}|${d}`));
      const still: string[] = [];
      missing.forEach((d, i) => {
        const s = stored[i];
        if (s && s.epoch === idx.epoch && s.file.final) {
          this.files.set(d, { at: now, file: s.file });
          out.push(s.file);
        } else still.push(d);
      });
      missing = still;
    }
    if (missing.length) {
      const chunks: string[][] = [];
      for (let i = 0; i < missing.length; i += DAYS_PER_REQUEST) chunks.push(missing.slice(i, i + DAYS_PER_REQUEST));
      const results = await pool(chunks, PARALLEL_REQUESTS, (c) =>
        api<{ epoch: number; days: DayFile[] }>("/data/days", { query: { project_id: this.projectId, days: c.join(",") } }),
      );
      const save: [string, Stored][] = [];
      for (const r of results) {
        this.setEpoch(r.epoch);
        for (const f of r.days) {
          this.files.set(f.day, { at: Date.now(), file: f });
          out.push(f);
          if (f.final) save.push([`${this.projectId}|${f.day}`, { epoch: r.epoch, file: f }]);
        }
      }
      void idbPut(save);
    }
    return out;
  }

  private projectData() {
    if (!this.proj || Date.now() - this.proj.at > PROJECT_TTL_MS) {
      const data = Promise.all([
        api<Project>(`/projects/${this.projectId}`),
        api<EventDefinition[]>(`/projects/${this.projectId}/event-definitions`),
      ]).then(([project, defs]) => ({
        project,
        conv: [...new Set([...(project.settings?.conversion_events ?? []), ...defs.filter((d) => d.is_conversion).map((d) => d.name)])].sort(),
      }));
      this.proj = { at: Date.now(), data };
      data.catch(() => (this.proj = null));
    }
    return this.proj.data;
  }

  async conversionEvents(): Promise<string[]> {
    return (await this.projectData()).conv;
  }

  async project(): Promise<Project> {
    return (await this.projectData()).project;
  }

  /** Forget cached settings (after the project or its event definitions change). */
  invalidateSettings() {
    this.proj = null;
  }

  /** Forget everything (after a visitor's data was deleted). */
  invalidateData() {
    this.idx = null;
    this.files.clear();
  }

  async heat(path: string, days: string[]): Promise<HeatPart[]> {
    if (!days.length) return [];
    const r = await api<{ path: string; parts: HeatPart[] }>("/data/heat", { query: { project_id: this.projectId, path, days: days.join(",") } });
    return r.parts;
  }

  session(id: string, day: string) {
    return getOr404<{ live: boolean; record: SessionRecord; log: LogEvent[] }>("/data/session", { project_id: this.projectId, id, day });
  }

  async replay(id: string, day: string): Promise<Uint8Array | null> {
    const res = await apiResponse("/data/replay", { query: { project_id: this.projectId, id, day } });
    if (res.status === 404) return null;
    return new Uint8Array(await res.arrayBuffer());
  }
}

const sources = new Map<string, HttpSource>();

export function sourceFor(projectId: string): HttpSource {
  let s = sources.get(projectId);
  if (!s) {
    s = new HttpSource(projectId);
    sources.set(projectId, s);
  }
  return s;
}
