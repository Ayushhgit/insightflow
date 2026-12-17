/**
 * Batched delivery to POST {apiHost}/i. Events wait here until the server has them, and the client keeps a copy on the
 * device, so a lost connection or a killed app loses nothing (the server drops repeats by event id). Replay frames are
 * large and only kept in memory.
 */
import { strToU8 } from "fflate";
import type { Props, RemoteConfig } from "./config";

const MAX_BATCH = 100;
const MAX_EVENTS = 500;
const MAX_AGE_MS = 3 * 24 * 60 * 60_000;
const FLUSH_FRAMES = 192 * 1024;
const MAX_FRAME_BATCH = 512 * 1024;
const MAX_FRAME_MEMORY = 2 * 1024 * 1024;
const QUOTA_PAUSE_MS = 60 * 60_000;
const TIMEOUT_MS = 20_000;

/** An event on the wire; see docs/app-protocol.md. */
export interface WireEvent {
  u: string;
  n: string;
  t: number;
  s: string;
  p?: string;
  i?: string;
  url: string;
  r?: string;
  vh?: number;
  dh?: number;
  dw?: number;
  nv?: 1;
  pr?: Props;
}

/** A waiting event with the visitor it belongs to: reset() can change the visitor while events wait. */
export interface Queued {
  v: string;
  f: number;
  e: WireEvent;
}

export interface UploadResponse {
  status: number;
  config?: RemoteConfig;
  quota?: boolean;
}

interface Frame {
  sid: string;
  bytes: Uint8Array;
}

/** Fields of the first line that describe the app and the device rather than the visitor. */
export interface UploadContext {
  tz?: string;
  a: object;
  d: object;
}

async function post(url: string, body: string | Uint8Array): Promise<UploadResponse> {
  const abort = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => abort?.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: body as BodyInit,
      signal: abort?.signal,
    });
    const data = (await res.json().catch(() => ({}))) as { config?: RemoteConfig; quota?: number };
    return { status: res.status, config: data.config, quota: data.quota === 1 };
  } finally {
    clearTimeout(timer);
  }
}

/** Asks for the project's settings without sending anything about the visitor. Null when the request fails. */
export async function fetchConfig(apiHost: string, key: string): Promise<UploadResponse | null> {
  try {
    return await post(`${apiHost}/i`, JSON.stringify({ k: key, t: Date.now(), e: [] }) + "\n");
  } catch {
    return null;
  }
}

export class Uploader {
  private queue: Queued[] = [];
  private frames: Frame[] = [];
  private frameBytes = 0;
  private lastVisitor: { v: string; f: number } | null = null;
  private sending: Promise<void> | null = null;
  private retryAt = 0;
  private failures = 0;
  private stopped = false;

  constructor(
    private url: string,
    private key: string,
    private context: () => UploadContext,
    private onResponse: (r: UploadResponse) => void,
    private log: (msg: string) => void,
  ) {}

  /** Events left over from an earlier run go first. */
  restore(saved: unknown): void {
    if (!Array.isArray(saved)) return;
    const ok = (saved as Queued[]).filter((q) => q && q.e && typeof q.v === "string" && Date.now() - q.e.t < MAX_AGE_MS);
    this.queue.unshift(...ok.slice(-MAX_EVENTS));
  }

  get pending(): Queued[] {
    return this.queue;
  }

  add(v: string, f: number, e: WireEvent): void {
    if (this.stopped) return;
    this.lastVisitor = { v, f };
    this.queue.push({ v, f, e });
    if (this.queue.length > MAX_EVENTS) this.queue.shift();
    if (this.queue.length >= MAX_BATCH) void this.flush();
  }

  addFrame(sid: string, bytes: Uint8Array): void {
    if (this.stopped || this.frameBytes + bytes.byteLength > MAX_FRAME_MEMORY) return; // long offline: events matter more
    this.frames.push({ sid, bytes });
    this.frameBytes += bytes.byteLength;
    if (this.frameBytes >= FLUSH_FRAMES) void this.flush();
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
    this.frames = [];
    this.frameBytes = 0;
  }

  /** Sends everything that waits. Resolves when it is sent, or when sending failed and will be retried later. */
  flush(): Promise<void> {
    if (this.sending) return this.sending;
    if (this.stopped || Date.now() < this.retryAt || (!this.queue.length && !this.frames.length)) return Promise.resolve();
    this.sending = this.send().finally(() => {
      this.sending = null;
    });
    return this.sending;
  }

  private async send(): Promise<void> {
    while (!this.stopped && (this.queue.length || this.frames.length)) {
      const who = this.queue[0] ?? this.lastVisitor;
      if (!who) return;
      const batch: Queued[] = [];
      for (const q of this.queue) {
        if (q.v !== who.v || batch.length >= MAX_BATCH) break;
        batch.push(q);
      }
      const frames = this.nextFrames();
      const c = this.context();
      const head =
        JSON.stringify({ k: this.key, v: who.v, fs: who.f, t: Date.now(), tz: c.tz, a: c.a, d: c.d, rs: frames[0]?.sid, e: batch.map((q) => q.e) }) + "\n";
      let res: UploadResponse;
      try {
        res = await post(this.url, frames.length ? join(strToU8(head), frames) : head);
        if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      } catch (e) {
        this.failures++;
        this.retryAt = Date.now() + Math.min(120_000, 1000 * 2 ** this.failures);
        this.log(`upload failed, will retry: ${String(e)}`);
        return;
      }
      this.failures = 0;
      this.dropFrames(frames);
      if (res.status === 413 && frames.length) continue; // too big: the events go again without the pictures
      const sent = new Set(batch.map((q) => q.e.u));
      this.queue = this.queue.filter((q) => !sent.has(q.e.u));
      if (res.status >= 400) this.log(`upload rejected: HTTP ${res.status}`);
      if (res.quota) this.retryAt = Date.now() + QUOTA_PAUSE_MS;
      this.onResponse(res);
      if (res.quota) return;
    }
  }

  /** Frames of the first waiting session, up to the size one upload should have. */
  private nextFrames(): Frame[] {
    const out: Frame[] = [];
    let size = 0;
    for (const f of this.frames) {
      if (f.sid !== this.frames[0].sid) continue;
      if (out.length && size + f.bytes.byteLength > MAX_FRAME_BATCH) break;
      out.push(f);
      size += f.bytes.byteLength;
    }
    return out;
  }

  private dropFrames(sent: Frame[]): void {
    if (!sent.length) return;
    this.frames = this.frames.filter((f) => !sent.includes(f));
    this.frameBytes = this.frames.reduce((n, f) => n + f.bytes.byteLength, 0);
  }
}

function join(head: Uint8Array, frames: Frame[]): Uint8Array {
  const out = new Uint8Array(head.byteLength + frames.reduce((n, f) => n + f.bytes.byteLength, 0));
  out.set(head);
  let o = head.byteLength;
  for (const f of frames) {
    out.set(f.bytes, o);
    o += f.bytes.byteLength;
  }
  return out;
}
