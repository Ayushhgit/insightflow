/**
 * ProjectDO: the live state of one project. Every tracker upload for the project lands here.
 *
 * In memory: open sessions, heatmap deltas and replay buffers. An alarm runs at most once a minute while there is
 * unsaved work and writes it out in batches: closed sessions, replay and heatmap parts go to StoreDO(project, day).
 * Every upload is also made durable here before it is acknowledged: the sessions it touched are snapshotted, and its
 * replay chunk and heatmap delta go to pending tables that are cleared once a StoreDO has them. An eviction or
 * restart therefore loses nothing; the constructor rebuilds the buffers from those tables.
 */
import { DurableObject } from "cloudflare:workers";
import { HeatAcc, indexEntry } from "../../shared/heat";
import {
  DAY_MS,
  dayOf,
  SESSION_IDLE_MS,
  SESSION_MAX_MS,
  type DataIndex,
  type HeatIndex,
  type HeatPart,
  type LogEvent,
  type SessionRecord,
} from "../../shared/model";
import { storeStub } from "../projects-cache";
import { applyEvent, fillDetails, finishSession, markReplay, newSession } from "./sessionize";
import type { CleanEvent, IngestBatch, IngestResult, OpenSessionState, ProjectConfig, StoreApply } from "./types";

const FLUSH_MS = 60_000;
const HEAT_FLUSH_MS = 5 * 60_000;
const REPLAY_FLUSH_BYTES = 256 * 1024;
const REPLAY_FLUSH_MS = 5 * 60_000;
/** No upload for this long: write everything out, since an idle object may be evicted from memory. */
const QUIET_MS = 30_000;
const REPLAY_SESSION_CAP = 20 * 1024 * 1024;
/** Events up to 3 days old are accepted, so a day can change for that long. */
const LATE_MS = 3 * DAY_MS + 3_600_000;
const JOB_DAYS_PER_RUN = 20;
const SNAPSHOT_MAX = 1_900_000;

interface ReplayBuf {
  day: string;
  chunks: Uint8Array[];
  bytes: number;
  since: number;
  /** Highest pending_replay row id included in this buffer. */
  upto: number;
}
interface Meta {
  month: string;
  n: number;
  total: number;
  lastAt: number | null;
  lastUrl: string | null;
  /** AI questions today: [UTC day, calls]. */
  ai?: [string, number];
}
type Job =
  | { kind: "delete"; reqId: string | null; vid: string | null; uid: string | null; days: string[]; sessions: number }
  | { kind: "destroy"; days: string[] };

const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);

function concat(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

function finishedCopy(st: OpenSessionState): SessionRecord {
  const copy: OpenSessionState = { ...st, rec: structuredClone(st.rec) };
  finishSession(copy);
  return copy.rec;
}

export class ProjectDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private cfg: ProjectConfig | null;
  private cfgJson = "";
  private open = new Map<string, OpenSessionState>();
  /** Closed sessions not yet confirmed written to their StoreDO. */
  private closing = new Map<string, OpenSessionState>();
  private heat = new Map<string, HeatAcc>();
  private heatSince = 0;
  /** Highest pending_heat row id folded into each day's accumulator. */
  private heatUpto = new Map<string, number>();
  private replay = new Map<string, ReplayBuf>();
  private reopening = new Map<string, Promise<OpenSessionState | null>>();
  private meta: Meta;
  private metaDirty = false;
  private days: Set<string>;
  private jobs: Job[];
  private lastIngest = 0;
  private metaSavedAt = 0;
  private alarmSet = false;
  private destroyed = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS open_sessions (id TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pending_replay (id INTEGER PRIMARY KEY, sid TEXT NOT NULL, day TEXT NOT NULL, data BLOB NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pending_heat (id INTEGER PRIMARY KEY, day TEXT NOT NULL, data TEXT NOT NULL)");
    const kv = ctx.storage.kv;
    this.cfg = kv.get<ProjectConfig>("cfg") ?? null;
    this.cfgJson = this.cfg ? JSON.stringify(this.cfg) : "";
    this.meta = kv.get<Meta>("meta") ?? { month: monthOf(Date.now()), n: 0, total: 0, lastAt: null, lastUrl: null };
    this.days = new Set(kv.get<string[]>("days") ?? []);
    this.jobs = kv.get<Job[]>("jobs") ?? [];
    for (const row of this.sql.exec<{ data: string }>("SELECT data FROM open_sessions")) {
      const st = JSON.parse(row.data) as OpenSessionState;
      this.open.set(st.rec.id, st);
    }
    // Rebuild the buffers an eviction would otherwise have lost.
    for (const row of this.sql.exec<{ id: number; sid: string; day: string; data: ArrayBuffer }>("SELECT id, sid, day, data FROM pending_replay ORDER BY id")) {
      const data = new Uint8Array(row.data);
      let buf = this.replay.get(row.sid);
      if (!buf) {
        buf = { day: row.day, chunks: [], bytes: 0, since: Date.now(), upto: 0 };
        this.replay.set(row.sid, buf);
      }
      buf.chunks.push(data);
      buf.bytes += data.byteLength;
      buf.upto = row.id;
    }
    for (const row of this.sql.exec<{ id: number; day: string; data: string }>("SELECT id, day, data FROM pending_heat ORDER BY id")) {
      this.heatFor(row.day).absorb(JSON.parse(row.data) as HeatPart[]);
      this.heatUpto.set(row.day, row.id);
    }
    ctx.blockConcurrencyWhile(async () => {
      this.alarmSet = (await ctx.storage.getAlarm()) !== null;
      if (!this.alarmSet && (this.open.size || this.jobs.length || this.replay.size || this.heat.size)) await this.ensureAlarm();
    });
  }

  // ------------------------------------------------------------------ configuration

  configure(cfg: ProjectConfig): void {
    this.setCfg(cfg);
  }

  private setCfg(cfg: ProjectConfig) {
    const j = JSON.stringify(cfg);
    if (j === this.cfgJson) return;
    this.cfg = cfg;
    this.cfgJson = j;
    this.ctx.storage.kv.put("cfg", cfg);
  }

  private addDay(day: string) {
    if (this.days.has(day)) return;
    this.days.add(day);
    this.ctx.storage.kv.put("days", [...this.days].sort());
  }

  private heatFor(day: string): HeatAcc {
    let h = this.heat.get(day);
    if (!h) {
      if (!this.heat.size) this.heatSince = Date.now();
      h = new HeatAcc();
      this.heat.set(day, h);
    }
    return h;
  }

  private async ensureAlarm() {
    if (this.alarmSet) return;
    this.alarmSet = true;
    await this.ctx.storage.setAlarm(Date.now() + FLUSH_MS);
  }

  // ------------------------------------------------------------------ ingest

  async ingest(b: IngestBatch): Promise<IngestResult> {
    this.setCfg(b.cfg);
    const settings = b.cfg.settings;
    if (this.destroyed) return { accepted: 0, quotaExceeded: false, settings };
    const now = Date.now();
    this.lastIngest = now;
    const month = monthOf(now);
    if (this.meta.month !== month) {
      this.meta = { ...this.meta, month, n: 0 };
      this.metaDirty = true;
    }
    if (this.meta.n >= b.cfg.quota) return { accepted: 0, quotaExceeded: true, settings };

    let accepted = 0;
    let lastUrl: string | null = null;
    // This upload's own heat delta, persisted below and then merged into the day's accumulator.
    const batchHeat = new Map<string, HeatAcc>();
    const heatOf = (day: string) => {
      let h = batchHeat.get(day);
      if (!h) {
        h = new HeatAcc();
        batchHeat.set(day, h);
      }
      return h;
    };
    const touched = new Set<OpenSessionState>();
    const events = [...b.events].sort((a, c) => a.ts - c.ts);
    for (const ev of events) {
      const st = await this.sessionFor(ev, b);
      if (!st || ev.ts - st.rec.s > SESSION_MAX_MS) continue;
      const day = dayOf(st.rec.s);
      if (applyEvent(st, ev, heatOf(day), settings.replay_enabled)) {
        accepted++;
        st.dirty = true;
        if (!touched.has(st)) fillDetails(st.rec, b);
        touched.add(st);
        lastUrl = ev.url;
        this.addDay(day);
      }
    }

    if (b.replay && settings.replay_enabled) {
      const r = b.replay;
      const st = this.open.get(r.sid);
      if (st && st.rpBytes + r.data.byteLength <= REPLAY_SESSION_CAP) {
        const day = dayOf(st.rec.s);
        let buf = this.replay.get(r.sid);
        if (!buf) {
          buf = { day, chunks: [], bytes: 0, since: now, upto: 0 };
          this.replay.set(r.sid, buf);
        }
        buf.chunks.push(r.data);
        buf.bytes += r.data.byteLength;
        buf.upto = this.sql.exec<{ id: number }>("INSERT INTO pending_replay (sid, day, data) VALUES (?, ?, ?) RETURNING id", r.sid, day, r.data).one().id;
        st.rpBytes += r.data.byteLength;
        markReplay(st, r.frames, heatOf(day));
        st.dirty = true;
        touched.add(st);
        this.addDay(day);
      }
    }

    // Make the upload durable before acknowledging it.
    for (const [day, acc] of batchHeat) {
      const parts = acc.parts();
      if (!parts.length) continue;
      this.heatFor(day).absorb(parts);
      const id = this.sql.exec<{ id: number }>("INSERT INTO pending_heat (day, data) VALUES (?, ?) RETURNING id", day, JSON.stringify(parts)).one().id;
      this.heatUpto.set(day, id);
    }
    for (const st of touched) if (st.dirty && this.open.get(st.rec.id) === st) this.snapshot(st);

    if (accepted) {
      this.meta.n += accepted;
      this.meta.total += accepted;
      this.meta.lastAt = now;
      if (lastUrl) this.meta.lastUrl = lastUrl;
      this.metaDirty = true;
      // Counters drive quotas and the install check; keep them at most a minute stale on disk.
      if (now - this.metaSavedAt > FLUSH_MS) this.saveMeta();
    }
    if (accepted || b.replay) await this.ensureAlarm();
    return { accepted, quotaExceeded: false, settings };
  }

  /** The open session for an event; reopens a session that was already closed when a late event arrives. */
  private async sessionFor(ev: CleanEvent, b: IngestBatch): Promise<OpenSessionState | null> {
    const cur = this.open.get(ev.sid);
    if (cur) return cur;
    const closing = this.closing.get(ev.sid);
    if (closing) {
      this.closing.delete(ev.sid);
      this.open.set(ev.sid, closing);
      return closing;
    }
    if (ev.ss !== null && Date.now() - ev.ss > SESSION_IDLE_MS && this.days.has(dayOf(ev.ss)) && this.cfg) {
      let p = this.reopening.get(ev.sid);
      if (!p) {
        p = this.loadClosed(ev.sid, dayOf(ev.ss));
        this.reopening.set(ev.sid, p);
        void p.then(() => this.reopening.delete(ev.sid));
      }
      const loaded = await p;
      const again = this.open.get(ev.sid);
      if (again) return again;
      if (loaded) {
        this.open.set(ev.sid, loaded);
        return loaded;
      }
    }
    const st = newSession(ev, b);
    this.open.set(ev.sid, st);
    return st;
  }

  private async loadClosed(sid: string, day: string): Promise<OpenSessionState | null> {
    try {
      const got = await this.store(day).session(sid);
      if (!got) return null;
      const rec = JSON.parse(got.record) as SessionRecord;
      const log = JSON.parse(got.log) as LogEvent[];
      return { rec, last: Date.now(), log, pvIds: {}, seen: log.map((l) => l.uuid).slice(-2000), rpBytes: 0, forms: {}, dirty: true };
    } catch (e) {
      console.error("reopen failed", sid, String(e));
      return null;
    }
  }

  private store(day: string) {
    return storeStub(this.env, this.cfg!.projectId, day);
  }

  // ------------------------------------------------------------------ flushing

  async alarm(): Promise<void> {
    this.alarmSet = true; // ingests during this run must not schedule a second alarm
    try {
      if (this.cfg && !this.destroyed) await this.flush(false);
      await this.runJob();
      this.pruneDays();
    } finally {
      this.alarmSet = false;
      const work = this.open.size || this.closing.size || this.replay.size || this.heat.size || this.metaDirty;
      if (this.jobs.length || (work && !this.destroyed)) {
        await this.ensureAlarm();
      }
    }
  }

  /** Writes out closed sessions, due replay buffers and heatmap deltas; snapshots open sessions. */
  private async flush(all: boolean): Promise<void> {
    const now = Date.now();
    const quiet = all || now - this.lastIngest > QUIET_MS;

    for (const [id, st] of this.open) {
      if (all || now - st.last > SESSION_IDLE_MS || now - st.rec.s > SESSION_MAX_MS + SESSION_IDLE_MS) {
        finishSession(st);
        this.open.delete(id);
        this.closing.set(id, st);
      }
    }

    const byDay = new Map<string, StoreApply>();
    const forDay = (day: string): StoreApply => {
      let a = byDay.get(day);
      if (!a) {
        a = { projectId: this.cfg!.projectId, day, retentionDays: this.cfg!.settings.retention_days, sessions: [], logs: [], replay: [], heat: [] };
        byDay.set(day, a);
      }
      return a;
    };

    const closingNow = [...this.closing.values()];
    for (const st of closingNow) {
      const a = forDay(dayOf(st.rec.s));
      a.sessions.push({ id: st.rec.id, vid: st.rec.vid, uid: st.rec.uid, json: JSON.stringify(st.rec) });
      a.logs.push({ id: st.rec.id, json: JSON.stringify(st.log) });
    }

    const replayNow = new Map<string, ReplayBuf>();
    for (const [sid, buf] of this.replay) {
      if (quiet || buf.bytes >= REPLAY_FLUSH_BYTES || now - buf.since >= REPLAY_FLUSH_MS || !this.open.has(sid)) {
        replayNow.set(sid, buf);
        this.replay.delete(sid);
        forDay(buf.day).replay.push({ id: sid, seq: now, data: concat(buf.chunks) });
      }
    }

    let heatNow = new Map<string, HeatPart[]>();
    const heatUptoNow = new Map<string, number>();
    if (this.heat.size && (quiet || now - this.heatSince >= HEAT_FLUSH_MS)) {
      for (const [day, acc] of this.heat) {
        const parts = acc.parts();
        if (parts.length) {
          heatNow.set(day, parts);
          forDay(day).heat.push(...parts);
        }
        const upto = this.heatUpto.get(day);
        if (upto !== undefined) heatUptoNow.set(day, upto);
      }
      this.heat = new Map();
    }

    // Snapshot open sessions before awaiting, so the state saved is consistent.
    for (const st of this.open.values()) if (st.dirty) this.snapshot(st);
    if (this.metaDirty) this.saveMeta();

    const results = await Promise.allSettled([...byDay.values()].map((a) => this.store(a.day).apply(a).then(() => a.day)));
    const failed = new Set<string>();
    results.forEach((r, i) => {
      if (r.status === "rejected") {
        const day = [...byDay.keys()][i];
        failed.add(day);
        console.error("store apply failed", day, String(r.reason));
      }
    });

    for (const st of closingNow) {
      const day = dayOf(st.rec.s);
      if (failed.has(day)) continue;
      if (this.closing.get(st.rec.id) === st) this.closing.delete(st.rec.id);
      if (!this.open.has(st.rec.id)) this.sql.exec("DELETE FROM open_sessions WHERE id = ?", st.rec.id);
    }
    for (const [sid, buf] of replayNow) {
      if (!failed.has(buf.day)) {
        this.sql.exec("DELETE FROM pending_replay WHERE sid = ? AND id <= ?", sid, buf.upto);
        continue;
      }
      const cur = this.replay.get(sid);
      if (cur) {
        cur.chunks.unshift(...buf.chunks);
        cur.bytes += buf.bytes;
        cur.since = Math.min(cur.since, buf.since);
        cur.upto = Math.max(cur.upto, buf.upto);
      } else this.replay.set(sid, buf);
    }
    for (const [day, parts] of heatNow) if (failed.has(day)) this.heatFor(day).absorb(parts);
    for (const [day, upto] of heatUptoNow) {
      if (failed.has(day)) continue;
      this.sql.exec("DELETE FROM pending_heat WHERE day = ? AND id <= ?", day, upto);
      if (this.heatUpto.get(day) === upto) this.heatUpto.delete(day);
    }
    heatNow = new Map();
  }

  private saveMeta() {
    this.ctx.storage.kv.put("meta", this.meta);
    this.metaDirty = false;
    this.metaSavedAt = Date.now();
  }

  private snapshot(st: OpenSessionState) {
    st.dirty = false;
    let json = JSON.stringify(st);
    if (json.length > SNAPSHOT_MAX) {
      st.log = st.log.slice(0, 100);
      json = JSON.stringify(st);
    }
    if (json.length <= SNAPSHOT_MAX) this.sql.exec("INSERT OR REPLACE INTO open_sessions (id, data) VALUES (?, ?)", st.rec.id, json);
  }

  private pruneDays() {
    const ret = this.cfg?.settings.retention_days ?? 90;
    const min = dayOf(Date.now() - (ret + 1) * DAY_MS);
    const old = [...this.days].filter((d) => d < min);
    if (!old.length) return;
    for (const d of old) this.days.delete(d);
    this.ctx.storage.kv.put("days", [...this.days].sort());
  }

  // ------------------------------------------------------------------ reads for the dashboard

  private pendingDays(): Set<string> {
    const s = new Set<string>();
    for (const st of this.open.values()) s.add(dayOf(st.rec.s));
    for (const st of this.closing.values()) s.add(dayOf(st.rec.s));
    for (const b of this.replay.values()) s.add(b.day);
    for (const d of this.heat.keys()) s.add(d);
    return s;
  }

  index(): DataIndex {
    const now = Date.now();
    const ret = this.cfg?.settings.retention_days ?? 90;
    const min = dayOf(now - ret * DAY_MS);
    const days = [...this.days].filter((d) => d >= min).sort();
    const pending = this.pendingDays();
    const open = days.filter((d) => Date.parse(d + "T00:00:00Z") + DAY_MS > now - LATE_MS || pending.has(d));
    return { epoch: this.ctx.storage.kv.get<number>("epoch") ?? 1, days, open, today: dayOf(now) };
  }

  /** Still-open (and not yet written) sessions of a day, as a comma-joined JSON list, plus unsaved heatmap counts. */
  openDay(day: string): { sessions: string; hx: HeatIndex } {
    const recs: string[] = [];
    for (const st of [...this.closing.values(), ...this.open.values()]) {
      if (dayOf(st.rec.s) === day) recs.push(JSON.stringify(finishedCopy(st)));
    }
    const hx: HeatIndex = {};
    const acc = this.heat.get(day);
    if (acc) for (const p of acc.parts()) hx[p.path] = indexEntry(p);
    return { sessions: recs.join(","), hx };
  }

  pendingHeat(days: string[], path: string): HeatPart[] {
    const out: HeatPart[] = [];
    for (const d of days) {
      const p = this.heat.get(d)?.part(path);
      if (p) out.push(p);
    }
    return out;
  }

  /** An open session's record (as if it ended now) and log, as JSON text. */
  openSession(id: string): { record: string; log: string } | null {
    const st = this.open.get(id) ?? this.closing.get(id);
    return st ? { record: JSON.stringify(finishedCopy(st)), log: JSON.stringify(st.log) } : null;
  }

  pendingReplay(id: string): Uint8Array | null {
    const b = this.replay.get(id);
    return b ? concat(b.chunks) : null;
  }

  installStatus() {
    return {
      installed: this.meta.total > 0,
      events_received: this.meta.total,
      last_event_at: this.meta.lastAt ? new Date(this.meta.lastAt).toISOString() : null,
      last_url: this.meta.lastUrl,
    };
  }

  /** Counts one AI model call; false once the daily limit is reached. */
  async aiCall(limit: number): Promise<boolean> {
    const today = dayOf(Date.now());
    const [day, n] = this.meta.ai ?? [today, 0];
    const used = day === today ? n : 0;
    if (used >= limit) return false;
    this.meta.ai = [today, used + 1];
    this.ctx.storage.kv.put("meta", this.meta);
    return true;
  }

  monthCount(): number {
    return this.meta.month === monthOf(Date.now()) ? this.meta.n : 0;
  }

  /** Test hook and graceful path: write everything out now. */
  async flushAll(): Promise<void> {
    if (this.cfg) await this.flush(true);
  }

  // ------------------------------------------------------------------ deletion

  async deleteVisitor(visitorId: string | null, userId: string | null, reqId: string | null = null): Promise<{ done: boolean; sessions: number }> {
    let removed = 0;
    for (const map of [this.open, this.closing]) {
      for (const [id, st] of map) {
        if ((visitorId && st.rec.vid === visitorId) || (userId && st.rec.uid === userId)) {
          map.delete(id);
          this.replay.delete(id);
          this.sql.exec("DELETE FROM open_sessions WHERE id = ?", id);
          this.sql.exec("DELETE FROM pending_replay WHERE sid = ?", id);
          removed++;
        }
      }
    }
    this.bumpEpoch();
    this.jobs.push({ kind: "delete", reqId, vid: visitorId, uid: userId, days: [...this.days].sort(), sessions: removed });
    this.ctx.storage.kv.put("jobs", this.jobs);
    const job = this.jobs[this.jobs.length - 1] as Extract<Job, { kind: "delete" }>;
    if (this.jobs.length === 1) await this.runJob();
    const done = !this.jobs.includes(job);
    if (!done) await this.ensureAlarm();
    return { done, sessions: job.sessions };
  }

  async destroy(): Promise<void> {
    this.destroyed = true;
    this.open.clear();
    this.closing.clear();
    this.replay.clear();
    this.heat.clear();
    this.heatUpto.clear();
    this.metaDirty = false;
    this.sql.exec("DELETE FROM open_sessions");
    this.sql.exec("DELETE FROM pending_replay");
    this.sql.exec("DELETE FROM pending_heat");
    this.jobs = [{ kind: "destroy", days: [...this.days] }];
    this.ctx.storage.kv.put("jobs", this.jobs);
    await this.runJob();
    if (this.jobs.length) await this.ensureAlarm();
  }

  private bumpEpoch() {
    const kv = this.ctx.storage.kv;
    kv.put("epoch", (kv.get<number>("epoch") ?? 1) + 1);
  }

  /** Works through the first job, at most JOB_DAYS_PER_RUN days per call. */
  private async runJob(): Promise<void> {
    const job = this.jobs[0];
    if (!job || !this.cfg) return;
    const batch = job.days.splice(0, JOB_DAYS_PER_RUN);
    if (job.kind === "delete") {
      const counts = await Promise.all(batch.map((d) => this.store(d).deleteVisitor(job.vid, job.uid)));
      job.sessions += counts.reduce((a, b) => a + b, 0);
    } else {
      await Promise.all(batch.map((d) => this.store(d).destroy()));
    }
    if (job.days.length) {
      this.ctx.storage.kv.put("jobs", this.jobs);
      return;
    }
    this.jobs.shift();
    if (job.kind === "destroy") {
      this.jobs = [];
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    this.ctx.storage.kv.put("jobs", this.jobs);
    this.bumpEpoch();
    if (job.reqId) {
      await this.env.DB.prepare("UPDATE deletion_requests SET status = 'completed', completed_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), job.reqId)
        .run();
    }
  }
}
