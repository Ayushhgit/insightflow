import type { Store } from "./identity";
import type { TrackedEvent } from "./types";

const FLUSH_INTERVAL_MS = 5000;
const MAX_BATCH = 50;
const MAX_QUEUE = 1000;
const MAX_PERSISTED = 200;
const BEACON_LIMIT = 60 * 1024; // browsers cap beacon / keepalive bodies at 64KB

/**
 * Batched delivery: events queue in memory and flush every 5s, at 50 events, and on page hide.
 * Uses fetch(keepalive) with a text/plain body (no CORS preflight); sendBeacon while unloading.
 * Failed batches retry with exponential backoff and survive navigation via localStorage.
 */
export class Transport {
  private queue: TrackedEvent[] = [];
  // Captured once: some browsers/emulators report a different navigator.userAgent during unload.
  private readonly ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  private timer: ReturnType<typeof setInterval> | null = null;
  private inflight = false;
  private backoffUntil = 0;
  private failures = 0;

  constructor(private apiHost: string, private apiKey: string, private store: Store, private debug: boolean) {
    const persisted = this.store.json<TrackedEvent[]>("q");
    if (persisted?.length) this.queue.push(...persisted.slice(-MAX_PERSISTED));
    this.store.remove("q");
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
  }

  enqueue(e: TrackedEvent): void {
    this.queue.push(e);
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
    if (this.queue.length >= MAX_BATCH) void this.flush();
  }

  async flush(): Promise<void> {
    if (this.inflight || !this.queue.length || Date.now() < this.backoffUntil) return;
    const batch = this.queue.splice(0, MAX_BATCH);
    this.inflight = true;
    try {
      const res = await fetch(`${this.apiHost}/ingest/batch`, {
        method: "POST",
        body: JSON.stringify({ api_key: this.apiKey, sent_at: Date.now(), ua: this.ua, events: batch }),
        headers: { "Content-Type": "text/plain" },
        keepalive: true,
        credentials: "omit",
      });
      if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
      if (!res.ok && this.debug) console.warn("[InsightFlow] batch rejected", res.status);
      this.failures = 0;
    } catch (err) {
      // Network error / server error: requeue at the front and back off (max ~2 min).
      this.queue.unshift(...batch);
      this.failures++;
      this.backoffUntil = Date.now() + Math.min(120_000, 1000 * 2 ** this.failures);
      if (this.debug) console.warn("[InsightFlow] flush failed, will retry", err);
    } finally {
      this.inflight = false;
    }
  }

  /** Synchronous best-effort flush during unload. Unsent remainder is persisted for the next page. */
  flushOnUnload(): void {
    while (this.queue.length) {
      const batch: TrackedEvent[] = [];
      let size = 64;
      while (this.queue.length && batch.length < MAX_BATCH) {
        const s = JSON.stringify(this.queue[0]).length + 1;
        if (size + s > BEACON_LIMIT && batch.length) break;
        batch.push(this.queue.shift()!);
        size += s;
      }
      const body = JSON.stringify({ api_key: this.apiKey, sent_at: Date.now(), ua: this.ua, events: batch });
      let ok = false;
      try {
        ok = typeof navigator.sendBeacon === "function" && navigator.sendBeacon(`${this.apiHost}/ingest/batch`, new Blob([body], { type: "text/plain" }));
      } catch {
        ok = false;
      }
      if (!ok) {
        this.queue.unshift(...batch);
        break;
      }
    }
    if (this.queue.length) this.store.set("q", JSON.stringify(this.queue.slice(-MAX_PERSISTED)));
  }

  get pending(): number {
    return this.queue.length;
  }
}

/** gzip via CompressionStream when available (Chrome 80+, Firefox 113+, Safari 16.4+). */
export async function gzipString(s: string): Promise<Blob | null> {
  const CS = (globalThis as { CompressionStream?: typeof CompressionStream }).CompressionStream;
  if (!CS) return null;
  try {
    const stream = new Blob([s]).stream().pipeThrough(new CS("gzip"));
    return await new Response(stream).blob();
  } catch {
    return null;
  }
}
