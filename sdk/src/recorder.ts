/**
 * Session replay recorder, loaded lazily as /recorder.js only when replay is enabled and sampled.
 * Uses InsightFlow's own recorder (./replay): DOM snapshot + incremental mutations, input, scroll, pointer.
 * Events are chunked (every 5s / 500 events), gzip-compressed and uploaded to /ingest/replay with a
 * session-wide chunk index so multi-page sessions reassemble in order.
 */
import { record, type Recorder } from "./replay/record";
import { gzipString } from "./transport";

interface StartOpts {
  apiHost: string;
  apiKey: string;
  getSession: () => { sessionId: string; visitorId: string };
  maskAllInputs: boolean;
  maskAllText: boolean;
  maskSelectors: string[];
  blockSelectors: string[];
  debug: boolean;
}

const FLUSH_MS = 5000;
const MAX_EVENTS = 500;
const MAX_UNLOAD_BYTES = 60 * 1024;
const MAX_SESSION_CHUNKS = 2000;
const CHECKOUT_MS = 10 * 60 * 1000;

let stopFn: (() => void) | undefined;
let buffer: unknown[] = [];
let opts: StartOpts | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let currentSession = "";

function nextChunkIndex(sessionId: string): number {
  const key = `if_rc_${sessionId}`;
  let n = 0;
  try {
    n = parseInt(localStorage.getItem(key) || "0", 10) || 0;
    localStorage.setItem(key, String(n + 1));
  } catch {
    n = Math.floor(Date.now() / 1000) % 1_000_000; // storage blocked: still unique-ish and ordered
  }
  return n;
}

async function flush(unloading = false): Promise<void> {
  if (!opts || !buffer.length) return;
  const { sessionId, visitorId } = opts.getSession();
  const events = buffer;
  buffer = [];
  const chunk = nextChunkIndex(sessionId);
  if (chunk > MAX_SESSION_CHUNKS) return;
  const body = JSON.stringify({ api_key: opts.apiKey, session_id: sessionId, visitor_id: visitorId, chunk_index: chunk, url: location.href.split("?")[0], events });
  const url = `${opts.apiHost}/ingest/replay`;
  if (unloading) {
    if (body.length <= MAX_UNLOAD_BYTES) {
      try {
        if (navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }))) return;
      } catch {
        /* fall through */
      }
      void fetch(url, { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain" }, credentials: "omit" }).catch(() => undefined);
    }
    return; // too large to send during unload; the next chunk carries a fresh snapshot anyway
  }
  try {
    const gz = await gzipString(body);
    await fetch(url, {
      method: "POST",
      body: gz ?? body,
      headers: { "Content-Type": "text/plain" },
      credentials: "omit",
      keepalive: (gz?.size ?? body.length) < MAX_UNLOAD_BYTES,
    });
  } catch (err) {
    if (opts.debug) console.warn("[InsightFlow] replay upload failed", err);
  }
}

function start(o: StartOpts): void {
  if (stopFn) return;
  opts = o;
  currentSession = o.getSession().sessionId;
  const blockSelector = ["[data-if-block]", ".if-block", ...o.blockSelectors].join(",");
  const maskTextSelector = o.maskAllText ? "*" : ["[data-if-mask]", ".if-mask", ...o.maskSelectors].join(",");
  let rec: Recorder | null = null;
  rec = record({
    emit(event) {
      // Session rotated (30 min idle): start the new session with its own full snapshot.
      const sid = opts!.getSession().sessionId;
      if (sid !== currentSession) {
        currentSession = sid;
        void flush();
        setTimeout(() => rec?.snapshot(), 0);
      }
      buffer.push(event);
      if (buffer.length >= MAX_EVENTS) void flush();
    },
    blockSelector,
    maskTextSelector,
    // Passwords, payment, email/phone fields stay masked even when maskAllInputs is false.
    maskAllInputs: o.maskAllInputs,
  });
  // Periodic full snapshot keeps long sessions seekable without replaying everything from the start.
  const checkout = setInterval(() => rec?.snapshot(), CHECKOUT_MS);
  stopFn = () => {
    clearInterval(checkout);
    rec?.stop();
    rec = null;
  };
  timer = setInterval(() => void flush(), FLUSH_MS);
  const onHide = () => {
    if (document.visibilityState === "hidden") void flush(true);
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", () => void flush(true));
}

function stop(): void {
  stopFn?.();
  stopFn = undefined;
  if (timer) clearInterval(timer);
  buffer = [];
}

window.__insightflowRecorder = { start, stop };

declare global {
  interface Window {
    __insightflowRecorder?: { start: typeof start; stop: typeof stop };
  }
}
