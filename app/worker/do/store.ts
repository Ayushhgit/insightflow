/**
 * StoreDO: the archive for one project-day ("<projectId>:<YYYY-MM-DD>").
 * Holds closed session records, their event logs, replay frames and heatmap parts in SQLite.
 * Data expires on its own: replay after REPLAY_DAYS, everything after the project's retention period.
 */
import { DurableObject } from "cloudflare:workers";
import { indexEntry, mergeParts } from "../../shared/heat";
import { DAY_MS, type HeatIndex, type HeatPart } from "../../shared/model";
import type { StoreApply } from "./types";

const REPLAY_DAYS = 30;

export class StoreDO extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, vid TEXT NOT NULL, uid TEXT, data TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS logs (id TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS replay (id TEXT NOT NULL, seq INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, seq)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS heat (path TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID;
    `);
  }

  /** Writes one flush from the ProjectDO. Idempotent per session id / replay (id, seq). */
  async apply(a: StoreApply): Promise<void> {
    const kv = this.ctx.storage.kv;
    if (!kv.get("day")) {
      kv.put("day", a.day);
      kv.put("project", a.projectId);
    }
    for (const s of a.sessions) {
      this.sql.exec("INSERT OR REPLACE INTO sessions (id, vid, uid, data) VALUES (?, ?, ?, ?)", s.id, s.vid, s.uid, s.json);
    }
    for (const l of a.logs) this.sql.exec("INSERT OR REPLACE INTO logs (id, data) VALUES (?, ?)", l.id, l.json);
    for (const r of a.replay) this.sql.exec("INSERT OR REPLACE INTO replay (id, seq, data) VALUES (?, ?, ?)", r.id, r.seq, r.data);
    if (a.heat.length) {
      const hx = (kv.get<HeatIndex>("hx") ?? {}) as HeatIndex;
      for (const part of a.heat) {
        const row = this.sql.exec<{ data: string }>("SELECT data FROM heat WHERE path = ?", part.path).toArray()[0];
        const merged = row ? mergeParts(part.path, [JSON.parse(row.data) as HeatPart, part]) : part;
        this.sql.exec("INSERT OR REPLACE INTO heat (path, data) VALUES (?, ?)", part.path, JSON.stringify(merged));
        hx[part.path] = indexEntry(merged);
      }
      kv.put("hx", hx);
    }
    await this.scheduleExpiry(a.day, a.retentionDays);
  }

  private async scheduleExpiry(day: string, retentionDays: number) {
    const start = Date.parse(day + "T00:00:00Z");
    const replayAt = start + (Math.min(REPLAY_DAYS, retentionDays) + 1) * DAY_MS;
    const allAt = start + (retentionDays + 1) * DAY_MS;
    const kv = this.ctx.storage.kv;
    if (kv.get("expires") === allAt) return;
    kv.put("expires", allAt);
    kv.put("replayExpires", replayAt);
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, kv.get<number>("replayDone") ? allAt : replayAt));
  }

  async alarm(): Promise<void> {
    const kv = this.ctx.storage.kv;
    const now = Date.now();
    const all = kv.get<number>("expires") ?? 0;
    const replay = kv.get<number>("replayExpires") ?? 0;
    if (all && now >= all) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    if (replay && now >= replay && !kv.get("replayDone")) {
      this.sql.exec("DELETE FROM replay");
      kv.put("replayDone", 1);
    }
    if (all) await this.ctx.storage.setAlarm(all);
  }

  /** The day's session records as a JSON array body (no parsing: rows are already JSON). */
  core(): { sessions: string; hx: HeatIndex; count: number } {
    const rows = this.sql.exec<{ data: string }>("SELECT data FROM sessions").toArray();
    return { sessions: rows.map((r) => r.data).join(","), hx: (this.ctx.storage.kv.get<HeatIndex>("hx") ?? {}) as HeatIndex, count: rows.length };
  }

  heatPart(path: string): HeatPart | null {
    const row = this.sql.exec<{ data: string }>("SELECT data FROM heat WHERE path = ?", path).toArray()[0];
    return row ? (JSON.parse(row.data) as HeatPart) : null;
  }

  /** A session's record and event log, as stored JSON text. */
  session(id: string): { record: string; log: string } | null {
    const s = this.sql.exec<{ data: string }>("SELECT data FROM sessions WHERE id = ?", id).toArray()[0];
    if (!s) return null;
    const l = this.sql.exec<{ data: string }>("SELECT data FROM logs WHERE id = ?", id).toArray()[0];
    return { record: s.data, log: l ? l.data : "[]" };
  }

  /** Concatenated replay frames ([u32 index][u32 length][gzip bytes]...) for a session. */
  replay(id: string): Uint8Array {
    const rows = this.sql.exec<{ data: ArrayBuffer }>("SELECT data FROM replay WHERE id = ? ORDER BY seq", id).toArray();
    const total = rows.reduce((n, r) => n + r.data.byteLength, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const r of rows) {
      out.set(new Uint8Array(r.data), o);
      o += r.data.byteLength;
    }
    return out;
  }

  /** Deletes a visitor's sessions (by visitor id or user id). Heatmap aggregates are anonymous and kept. */
  deleteVisitor(visitorId: string | null, userId: string | null): number {
    const ids = this.sql
      .exec<{ id: string }>("SELECT id FROM sessions WHERE (? IS NOT NULL AND vid = ?) OR (? IS NOT NULL AND uid = ?)", visitorId, visitorId, userId, userId)
      .toArray()
      .map((r) => r.id);
    for (const id of ids) {
      this.sql.exec("DELETE FROM sessions WHERE id = ?", id);
      this.sql.exec("DELETE FROM logs WHERE id = ?", id);
      this.sql.exec("DELETE FROM replay WHERE id = ?", id);
    }
    return ids.length;
  }

  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
