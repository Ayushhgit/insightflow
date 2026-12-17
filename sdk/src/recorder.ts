/**
 * Session replay recorder, loaded lazily as /recorder.js only when replay is enabled and sampled.
 * Uses InsightFlow's own recorder (./replay): DOM snapshot + incremental mutations, input, scroll, pointer.
 *
 * Events are cut into chunks (every 5 s or 500 events), encoded as frames (replay/frames.ts) and handed to the
 * tracker, which uploads them together with its analytics events in one request. Each chunk gets a session-wide
 * index so multi-page sessions reassemble in order.
 */
import { canCompress, encodeFrame, encodeFrameSync } from "./replay/frames";
import { record, type Recorder } from "./replay/record";
import type { RecorderStartOptions } from "./types";

type StartOpts = RecorderStartOptions;

const FLUSH_MS = 5000;
const MAX_EVENTS = 500;
const MAX_SESSION_CHUNKS = 2000;
const CHECKOUT_MS = 10 * 60 * 1000;
/** Wait this long after a route change, so the new page has rendered, before snapshotting it. */
const ROUTE_SNAPSHOT_MS = 800;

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

/** Sends the buffered events as one frame of `sessionId`. */
function flush(sessionId: string, mode: "normal" | "hidden" | "unload"): void {
  if (!opts || !buffer.length) return;
  const events = buffer;
  buffer = [];
  const index = nextChunkIndex(sessionId);
  if (index > MAX_SESSION_CHUNKS) return;
  const o = opts;
  if (mode === "unload") {
    // No time for async compression while the page goes away.
    o.send(sessionId, encodeFrameSync(index, events), true);
    return;
  }
  encodeFrame(index, events)
    .then((frame) => o.send(sessionId, frame, mode === "hidden"))
    .catch((err) => {
      if (o.debug) console.warn("[InsightFlow] replay frame encoding failed", err);
    });
}

function start(o: StartOpts): void {
  if (stopFn) return;
  if (!canCompress() && o.debug) console.info("[InsightFlow] CompressionStream unavailable; replay frames sent uncompressed");
  opts = o;
  currentSession = o.getSession().sessionId;
  const blockSelector = ["[data-if-block]", ".if-block", ...o.blockSelectors].join(",");
  const maskTextSelector = o.maskAllText ? "*" : ["[data-if-mask]", ".if-mask", ...o.maskSelectors].join(",");
  let rec: Recorder | null = null;
  rec = record({
    emit(event) {
      // Session rotated (30 min idle): close the old session's chunk, start the new one with a full snapshot.
      const sid = opts!.getSession().sessionId;
      if (sid !== currentSession) {
        flush(currentSession, "normal");
        currentSession = sid;
        setTimeout(() => rec?.snapshot(), 0);
      }
      buffer.push(event);
      if (buffer.length >= MAX_EVENTS) flush(currentSession, "normal");
    },
    blockSelector,
    maskTextSelector,
    // Passwords, payment, email/phone fields stay masked even when maskAllInputs is false.
    maskAllInputs: o.maskAllInputs,
    href: o.href,
    insideApp: o.insideApp,
  });
  // Periodic full snapshot keeps long sessions seekable without replaying everything from the start.
  const checkout = setInterval(() => rec?.snapshot(), CHECKOUT_MS);
  timer = setInterval(() => flush(currentSession, "normal"), FLUSH_MS);
  const onHide = () => {
    if (document.visibilityState === "hidden") flush(currentSession, "hidden");
  };
  const onPageHide = () => flush(currentSession, "unload");
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onPageHide);
  // In-app navigation: once the new route has rendered, take a full snapshot tagged with its URL. Heatmaps use it as
  // the page picture, and the replay can seek to it.
  const address = o.href ?? (() => location.pathname);
  let last = address();
  let routeTimer: ReturnType<typeof setTimeout> | null = null;
  const onRoute = () => {
    if (routeTimer) clearTimeout(routeTimer);
    routeTimer = setTimeout(() => {
      routeTimer = null;
      if (address() === last) return;
      last = address();
      rec?.snapshot();
    }, ROUTE_SNAPSHOT_MS);
  };
  const routeEvents = ["popstate", "hashchange", "if:locationchange"];
  for (const t of routeEvents) window.addEventListener(t, onRoute);
  stopFn = () => {
    clearInterval(checkout);
    if (routeTimer) clearTimeout(routeTimer);
    for (const t of routeEvents) window.removeEventListener(t, onRoute);
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onPageHide);
    rec?.stop();
    rec = null;
  };
}

function stop(): void {
  stopFn?.();
  stopFn = undefined;
  if (timer) clearInterval(timer);
  timer = null;
  buffer = [];
  opts = null;
}

window.__insightflowRecorder = { start, stop };
