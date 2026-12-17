/**
 * A complete InsightFlow client in plain JavaScript with no dependencies, meant to be ported: it is the whole
 * protocol from docs/app-protocol.md except pictures. Use it as a model for a language or engine that has no SDK
 * (C#, Unity, Go, Rust, Python...). Runs as is in Node, for example in a command-line tool.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const SESSION_IDLE_MS = 30 * 60_000;
const UPLOAD_MS = 15_000;
const MAX_QUEUE = 500;
const MAX_AGE_MS = 3 * 24 * 3600_000;

export class InsightFlow {
  /** @param {{projectId: string, apiHost: string, app: {id: string, version?: string, build?: string}, dataDir?: string}} o */
  constructor(o) {
    this.o = o;
    this.url = `${o.apiHost.replace(/\/+$/, "")}/i`;
    this.file = path.join(o.dataDir ?? path.join(os.homedir(), ".insightflow"), `${o.app.id}.json`);
    const saved = existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : {};
    this.visitor = saved.visitor ?? { id: randomUUID(), firstSeen: Date.now(), userId: null, visits: 0 };
    this.session = saved.session ?? null;
    this.queue = (saved.queue ?? []).filter((e) => Date.now() - e.t < MAX_AGE_MS);
    this.screenNow = null;
    this.foregroundSince = null;
    this.retryAt = 0;
    this.failures = 0;
  }

  /** Call once when the app starts. `startMs`: how long it took to show the first screen, if you know. */
  async start(firstScreen, startMs) {
    const res = await this.#post({ k: this.o.projectId, t: Date.now(), e: [] }).catch(() => null); // settings first
    if (res?.status === 404) throw new Error("InsightFlow: unknown project key");
    this.foregroundSince = Date.now();
    this.#touch();
    this.#add("$app_open", { cold: true, ...(startMs ? { start_ms: startMs } : {}) }, firstScreen);
    this.screen(firstScreen);
    this.timer = setInterval(() => void this.flush(), UPLOAD_MS);
    this.timer.unref?.();
    await this.flush();
  }

  screen(name, props) {
    if (this.screenNow) this.#leaveScreen();
    this.screenNow = { name, id: randomUUID().slice(0, 18), shownAt: Date.now(), activeMs: 0, reportedMs: 0 };
    this.#add("$pageview", props);
  }

  track(event, props) {
    this.#add(event, props);
  }

  tap(selector, text, x, y, width, height) {
    this.#add("$click", { selector, text, x, y, ex: 0.5, ey: 0.5 }, undefined, { dw: width, dh: height, vh: height });
  }

  error(err, fatal = false) {
    this.#add("$exception", { message: `${err.name}: ${err.message}`.slice(0, 500), stack: String(err.stack ?? "").slice(0, 2000), fatal });
  }

  identify(userId, traits) {
    this.visitor.userId = String(userId);
    this.#add("$identify", traits);
  }

  /** The app went to the background (or is about to exit). */
  async background() {
    this.#reportTime();
    this.#add("$app_background");
    this.foregroundSince = null;
    await this.flush();
  }

  async foreground() {
    const name = this.screenNow?.name ?? "Home";
    this.foregroundSince = Date.now();
    const rotated = this.#touch();
    this.#add("$app_open", { cold: false });
    if (rotated) {
      this.screenNow = null;
      this.screen(name);
    }
    await this.flush();
  }

  async flush() {
    this.#reportTime();
    if (this.sending || Date.now() < this.retryAt) return;
    this.sending = true;
    try {
      while (this.queue.length) {
        const batch = this.queue.slice(0, 100);
        const res = await this.#post({
          k: this.o.projectId,
          v: this.visitor.id,
          fs: this.visitor.firstSeen,
          t: Date.now(),
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          a: { pl: { win32: "windows", darwin: "macos" }[process.platform] ?? "linux", id: this.o.app.id, v: this.o.app.version, b: this.o.app.build, fw: "node", sdk: "1.0.0" },
          d: { osv: os.release(), ff: "desktop", cpu: os.cpus().length, mem: Math.round(os.totalmem() / 2 ** 30), arch: process.arch, vn: this.visitor.visits },
          e: batch,
        });
        if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
        this.queue.splice(0, batch.length); // accepted, or rejected for good
        this.failures = 0;
        if ((await res.json().catch(() => ({}))).quota) this.retryAt = Date.now() + 3600_000;
      }
    } catch {
      this.retryAt = Date.now() + Math.min(120_000, 1000 * 2 ** ++this.failures);
    } finally {
      this.sending = false;
      this.#save();
    }
  }

  #post(head) {
    return fetch(this.url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(head) + "\n" });
  }

  /** Starts a new session when the last one ended. Returns true if it did. */
  #touch() {
    const now = Date.now();
    const fresh = !this.session || now - this.session.last > SESSION_IDLE_MS;
    if (fresh) {
      this.session = { id: `${now.toString(36)}-${randomBytes(6).toString("hex")}`, last: now };
      this.visitor.visits++;
    }
    this.session.last = now;
    return fresh;
  }

  #add(name, props, screenName = this.screenNow?.name ?? "Home", extra = {}) {
    this.#touch();
    this.queue.push({
      u: randomUUID(),
      n: name,
      t: Date.now(),
      s: this.session.id,
      p: this.screenNow?.id,
      i: this.visitor.userId ?? undefined,
      url: `app://${this.o.app.id}/${screenName.split("/").map(encodeURIComponent).join("/")}`,
      nv: this.visitor.visits === 1 ? 1 : undefined,
      pr: props,
      ...extra,
    });
    if (this.queue.length > MAX_QUEUE) this.queue.shift();
    this.#save();
  }

  /** Adds foreground time since the last report to the current screen. */
  #reportTime() {
    const s = this.screenNow;
    if (!s || this.foregroundSince === null) return;
    const now = Date.now();
    s.activeMs += now - this.foregroundSince;
    this.foregroundSince = now;
    const delta = s.activeMs - s.reportedMs;
    if (delta < 1000) return;
    s.reportedMs = s.activeMs;
    this.#add("$engagement", { engaged_ms: delta });
  }

  #leaveScreen() {
    const s = this.screenNow;
    const now = Date.now();
    if (this.foregroundSince !== null) {
      s.activeMs += now - this.foregroundSince;
      this.foregroundSince = now;
    }
    this.#add("$pageleave", { engaged_ms: s.activeMs - s.reportedMs, total_engaged_ms: s.activeMs, duration_ms: s.activeMs });
  }

  #save() {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ visitor: this.visitor, session: this.session, queue: this.queue }));
  }
}
