import { collectAppHints, collectDevice, collectHints, type DeviceInfo } from "./device";
import { addressOf, firstPaint, hidePaths, pagePath, pageUrl, setUpPage, type AppInfo } from "./page";
import { VERSION } from "./version";
import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from "web-vitals";
import {
  ALWAYS_BLOCK,
  clickTarget,
  docSize,
  formId,
  isInteractive,
  isSensitiveField,
  labelFor,
  matchesAny,
  redactUrl,
  scrollPct,
  selectorFor,
} from "./dom";
import { Identity, Store, hashUnit, shortId, uuid } from "./identity";
import { Transport, fetchConfig, type UploadResult } from "./transport";
import type { InsightFlowOptions, Props, RemoteConfig, ResolvedConfig, TrackedEvent } from "./types";

const IDLE_MS = 30_000; // no input for 30s → not engaged
const HEARTBEAT_MS = 15_000;
const RAGE_WINDOW_MS = 1000;
const RAGE_RADIUS_PX = 30;
const RAGE_MIN_CLICKS = 3;
const DEAD_CLICK_MS = 1000;
const QUICKBACK_MS = 10_000;
const MOVE_SAMPLE_MS = 100;
const MOVE_FLUSH_MS = 5000;
const MAX_ERRORS_PER_MESSAGE = 5;
/** Set once per window of an app, so a page change inside it is not taken for another start. */
const OPENED_KEY = "if_opened";
/** A process that is older than its window by more than this opened it later, not at its start. */
const MAX_START_MS = 60_000;
/** Project settings arrive with every upload; a cached copy younger than this is used at page load. */
const CONFIG_TTL_MS = 24 * 60 * 60_000;

interface PageState {
  id: string;
  path: string;
  href: string;
  start: number;
  engagedMs: number;
  reportedMs: number;
  maxScroll: number;
  left: boolean;
}

function resolve(opts: InsightFlowOptions, remote: RemoteConfig): ResolvedConfig {
  const pick = <T>(local: T | undefined, rem: T | undefined, dflt: T): T => (local !== undefined ? local : rem !== undefined ? rem : dflt);
  return {
    projectId: opts.projectId,
    apiHost: (opts.apiHost || "").replace(/\/+$/, ""),
    capturePageViews: opts.capturePageViews !== false,
    captureClicks: opts.captureClicks !== false && remote.capture_clicks !== false,
    captureScrolls: opts.captureScrolls !== false && remote.capture_scroll !== false,
    // Replay needs both the site owner's code and the project setting to allow it.
    captureSessions: opts.captureSessions !== false && remote.replay_enabled !== false,
    replaySampleRate: remote.replay_sample_rate ?? 1,
    captureMouseMovement: opts.captureMouseMovement !== false && remote.capture_mousemove !== false,
    captureErrors: opts.captureErrors !== false && remote.capture_errors !== false,
    capturePerformance: opts.capturePerformance !== false && remote.capture_performance !== false,
    captureForms: opts.captureForms !== false,
    // Privacy settings are OR-ed: either side can make capture stricter, never looser.
    maskAllInputs: opts.maskAllInputs !== false || remote.mask_all_inputs === true,
    maskAllText: !!opts.maskAllText || !!remote.mask_all_text,
    maskSelectors: [...(opts.maskSelectors || []), ...(remote.mask_selectors || [])],
    blockSelectors: [...(opts.blockSelectors || []), ...(remote.block_selectors || [])],
    sampleRate: pick(opts.sampleRate, remote.sample_rate, 1),
    respectDoNotTrack: !!opts.respectDoNotTrack || !!remote.respect_dnt,
    requireConsent: !!opts.requireConsent || !!remote.require_consent,
    excludeEvents: opts.excludeEvents || [],
    beforeSend: opts.beforeSend,
    sessionTimeoutMs: (opts.sessionTimeoutMinutes ?? 30) * 60_000,
    debug: !!opts.debug,
  };
}

export class Tracker {
  private cfg!: ResolvedConfig;
  private opts!: InsightFlowOptions;
  private store = new Store("if_");
  private identity: Identity | null = null;
  private transport: Transport | null = null;
  private cur: PageState | null = null;
  private prevPages: { path: string; start: number; end: number }[] = [];
  private pending: Array<() => void> = [];
  private started = false;
  private disabled = false;
  private lastInput = Date.now();
  private lastTick = Date.now();
  private lastHeartbeat = Date.now();
  private moves: number[][] = [];
  private lastMoveSample = 0;
  private lastMoveFlush = Date.now();
  private clicks: { t: number; x: number; y: number; el: Element }[] = [];
  private rageTimer: ReturnType<typeof setTimeout> | null = null;
  private lastMutation = 0;
  private lastUrlChange = 0;
  private lastScrollAt = 0;
  private lastSelection = 0;
  private errorCounts = new Map<string, number>();
  private forms = new Map<string, { started: boolean; submitted: boolean; path: string }>();
  private cleanup: Array<() => void> = [];
  private consent: boolean | null = null;
  /** Set when the page runs inside an app. */
  private app: AppInfo | null = null;

  /** Initialise the tracker. Safe to call once; subsequent calls are ignored. */
  init(options: InsightFlowOptions): void {
    if (this.opts) return;
    if (typeof window === "undefined" || !options?.projectId) return;
    this.opts = options;
    this.app = setUpPage(options.app, VERSION);
    this.cfg = resolve(options, {});
    const stored = this.store.get("consent");
    this.consent = stored === null ? null : stored === "1";
    // Settings come back with every upload and are cached; only a first visit (or a stale cache) asks for them
    // separately, before anything about the visitor is sent.
    const cached = this.store.json<{ t: number; c: RemoteConfig }>("cfg");
    if (cached?.c && Date.now() - cached.t < CONFIG_TTL_MS) {
      this.cfg = resolve(options, cached.c);
      this.maybeStart();
      return;
    }
    void fetchConfig(this.cfg.apiHost, options.projectId).then((r) => {
      if (r?.status === 404) {
        this.disabled = true;
        return this.log("unknown project key");
      }
      if (r?.config) this.saveConfig(r.config);
      this.cfg = resolve(options, r?.config ?? {});
      this.maybeStart();
    });
  }

  private saveConfig(c: RemoteConfig): void {
    this.store.set("cfg", JSON.stringify({ t: Date.now(), c }));
  }

  /** Every upload response carries the current project settings. */
  private onUpload = (r: UploadResult): void => {
    if (r.status === 404) {
      this.log("unknown project key");
      return this.shutdown();
    }
    if (!r.config || !this.started) return;
    this.saveConfig(r.config);
    const replayBefore = this.cfg.captureSessions;
    this.cfg = resolve(this.opts, r.config);
    if (this.identity && hashUnit(this.identity.visitorId) >= this.cfg.sampleRate) return this.shutdown();
    if (this.cfg.requireConsent && this.consent !== true) return this.shutdown();
    if (replayBefore && !this.cfg.captureSessions) window.__insightflowRecorder?.stop();
    else if (!replayBefore && this.cfg.captureSessions) this.maybeStartReplay();
  };

  private maybeStart(): void {
    if (this.started || this.disabled) return;
    const dnt = navigator.doNotTrack === "1" || (window as unknown as { doNotTrack?: string }).doNotTrack === "1";
    if (this.cfg.respectDoNotTrack && dnt) return this.log("Do Not Track enabled; not tracking");
    if (this.cfg.requireConsent && this.consent !== true) return this.log("waiting for consent");
    if (this.consent === false) return this.log("consent denied");
    this.identity = new Identity(this.store, this.cfg.sessionTimeoutMs);
    if (hashUnit(this.identity.visitorId) >= this.cfg.sampleRate) {
      this.disabled = true;
      return this.log("visitor not sampled");
    }
    const tz = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        return "";
      }
    })();
    const identity = this.identity;
    // Device details: the cheap part now, the WebGL probe and client hints once the page is idle.
    const device: DeviceInfo = collectDevice(false);
    const app = this.app ?? undefined;
    if (app?.pl === "android" || app?.pl === "ios") device.ff = Math.min(screen.width, screen.height) >= 600 ? "tablet" : "phone";
    const later = () => {
      Object.assign(device, collectDevice(true));
      // What an app's device plugin says beats the browser's hints.
      void Promise.all([collectHints(), app ? collectAppHints() : {}]).then(([h, a]) => Object.assign(device, h, a));
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(later, { timeout: 3000 });
    else setTimeout(later, 1500);
    this.transport = new Transport(
      this.cfg.apiHost,
      this.cfg.projectId,
      this.store,
      this.cfg.debug,
      () => ({ firstSeen: identity.firstSeen, tz, app, device: { ...device, vn: identity.visitNumber } }),
      this.onUpload,
    );
    this.transport.start();
    this.started = true;
    this.identity.touch();
    this.installListeners();
    if (this.app) this.appOpened(this.firstPageOfWindow());
    if (this.cfg.capturePageViews) this.startPage();
    if (this.cfg.capturePerformance && !this.app) this.capturePerformance();
    this.maybeStartReplay();
    const queued = this.pending;
    this.pending = [];
    queued.forEach((fn) => fn());
    void this.transport.flush(); // send the landing pageview right away
  }

  // ------------------------------------------------------------------ inside an app

  private firstPageOfWindow(): boolean {
    try {
      if (sessionStorage.getItem(OPENED_KEY)) return false;
      sessionStorage.setItem(OPENED_KEY, "1");
    } catch {
      /* storage blocked: every page counts as a start */
    }
    return true;
  }

  /** Opening the app is reported once it can be seen, with the time that took, and dated when it happened. */
  private appOpened(cold: boolean): void {
    if (!cold || !this.cfg.capturePerformance) return this.emit("$app_open", { cold });
    const timestamp = Date.now() - 1; // before the first screen
    firstPaint((painted) => {
      const before = performance.timeOrigin - (this.opts.app?.startedAt ?? performance.timeOrigin);
      const start_ms = painted && Math.round(painted + (before > 0 && before < MAX_START_MS ? before : 0));
      this.emit("$app_open", { cold, start_ms }, { timestamp });
    });
  }

  // ------------------------------------------------------------------ public API

  track(event: string, props?: Props): void {
    if (typeof event !== "string" || !event) return;
    this.whenReady(() => this.emit(event, props));
  }

  identify(userId: string, traits?: Props): void {
    if (!userId) return;
    this.whenReady(() => {
      this.identity!.identify(String(userId));
      this.emit("$identify", traits);
    });
  }

  /** Report an error the page caught itself. */
  captureError(error: unknown, props?: Props): void {
    const e = error instanceof Error ? error : null;
    const message = e ? `${e.name}: ${e.message}` : `Error: ${String(error).slice(0, 300)}`;
    this.whenReady(() => this.emit("$exception", { ...props, message: hidePaths(message).slice(0, 500), source: "", stack: hidePaths(e?.stack ?? "").slice(0, 2000), fatal: false }));
  }

  /** Manually record a pageview (for custom routers; automatic SPA detection is on by default). */
  page(props?: Props): void {
    this.whenReady(() => {
      this.endPage();
      this.startPage(props);
    });
  }

  setConsent(granted: boolean): void {
    this.consent = granted;
    try {
      window.localStorage.setItem("if_consent", granted ? "1" : "0");
    } catch {
      /* ignore */
    }
    if (granted) {
      this.disabled = false;
      this.maybeStart();
    } else this.shutdown();
  }

  /** Forget the current user + visitor (call on logout). */
  reset(): void {
    this.whenReady(() => {
      this.endPage();
      this.identity!.reset();
      this.identity!.touch();
      this.startPage();
    });
  }

  getVisitorId(): string | null {
    return this.identity?.visitorId ?? null;
  }

  getSessionId(): string | null {
    return this.identity?.sessionId ?? null;
  }

  flush(): Promise<void> {
    return this.transport?.flush() ?? Promise.resolve();
  }

  private whenReady(fn: () => void): void {
    if (this.started) fn();
    else if (!this.disabled) this.pending.push(fn);
  }

  // ------------------------------------------------------------------ event construction

  private emit(event: string, props?: Props, extra?: Partial<TrackedEvent>): void {
    if (!this.started || !this.identity || !this.transport) return;
    if (this.cfg.excludeEvents.some((p) => (typeof p === "string" ? p === event : p.test(event)))) return;
    const now = Date.now();
    const prevSession = this.identity.sessionId;
    const sessionId = this.identity.touch(now);
    if (sessionId !== prevSession && this.cur && event !== "$pageview" && event !== "$pageleave") {
      // Session rotated after inactivity: open a fresh pageview in the new session first.
      this.cur = null;
      this.startPage();
    }
    const ds = docSize();
    let e: TrackedEvent | null = {
      uuid: uuid(),
      event: event.slice(0, 200),
      timestamp: now,
      visitor_id: this.identity.visitorId,
      session_id: sessionId,
      pageview_id: this.cur?.id,
      user_id: this.identity.userId ?? undefined,
      url: pageUrl(),
      viewport_w: window.innerWidth,
      viewport_h: window.innerHeight,
      doc_w: ds.w,
      doc_h: ds.h,
      is_new_visitor: this.identity.firstSession,
      props: props && Object.keys(props).length ? props : undefined,
      ...extra,
    };
    if (this.cfg.beforeSend) {
      try {
        e = this.cfg.beforeSend(e);
      } catch {
        /* keep original */
      }
      if (!e) return;
    }
    this.transport.enqueue(e);
  }

  // ------------------------------------------------------------------ pageviews & engagement

  private startPage(props?: Props): void {
    const now = Date.now();
    this.cur = { id: shortId(), path: pagePath(), href: location.href, start: now, engagedMs: 0, reportedMs: 0, maxScroll: scrollPct(), left: false };
    this.lastInput = now;
    this.lastTick = now;
    this.lastHeartbeat = now;
    // Quick-back: A → B → A where B lasted under 10s.
    const [b, a] = [this.prevPages[this.prevPages.length - 1], this.prevPages[this.prevPages.length - 2]];
    if (a && b && a.path === this.cur.path && b.end - b.start < QUICKBACK_MS) {
      this.emit("$quickback", { from: b.path, dwell_ms: b.end - b.start });
    }
    // First pageview: the document referrer. SPA pageviews: the previous in-app page.
    const prev = this.prevPages[this.prevPages.length - 1];
    const referrer = prev ? addressOf(prev.path) : this.app ? "" : redactUrl(document.referrer || "");
    this.emit("$pageview", props, { referrer });
    this.identity?.markSeen();
  }

  private tickEngagement(): void {
    const now = Date.now();
    const elapsed = Math.min(now - this.lastTick, 2000);
    this.lastTick = now;
    if (!this.cur || this.cur.left) return;
    // Engaged = tab visible AND user input within the idle window. Background/idle time never counts.
    if (document.visibilityState === "visible" && now - this.lastInput < IDLE_MS) this.cur.engagedMs += elapsed;
    if (this.cfg.captureScrolls) this.cur.maxScroll = Math.max(this.cur.maxScroll, scrollPct());
    if (now - this.lastHeartbeat >= HEARTBEAT_MS) this.heartbeat();
    if (this.moves.length && now - this.lastMoveFlush >= MOVE_FLUSH_MS) this.flushMoves();
  }

  private heartbeat(): void {
    this.lastHeartbeat = Date.now();
    if (!this.cur) return;
    const delta = this.cur.engagedMs - this.cur.reportedMs;
    if (delta <= 0) return;
    this.cur.reportedMs = this.cur.engagedMs;
    this.emit("$engagement", { engaged_ms: delta, scroll_pct: this.cur.maxScroll });
  }

  private endPage(): void {
    const p = this.cur;
    if (!p || p.left) return;
    this.tickEngagement();
    this.flushMoves();
    for (const [id, f] of this.forms) {
      if (f.started && !f.submitted) this.emit("$form_abandon", { form: id });
    }
    this.forms.clear();
    p.left = true;
    const delta = Math.max(0, p.engagedMs - p.reportedMs);
    p.reportedMs = p.engagedMs;
    this.emit("$pageleave", { engaged_ms: delta, scroll_pct: p.maxScroll, total_engaged_ms: p.engagedMs, duration_ms: Date.now() - p.start });
    this.prevPages.push({ path: p.path, start: p.start, end: Date.now() });
    if (this.prevPages.length > 3) this.prevPages.shift();
  }

  private onRouteChange = (): void => {
    if (!this.cur) return;
    const strip = (h: string) => (h.includes("#/") ? h : h.split("#")[0]);
    if (strip(location.href) === strip(this.cur.href)) return;
    this.lastUrlChange = Date.now();
    this.endPage();
    this.startPage();
  };

  // ------------------------------------------------------------------ listeners

  private on<K extends keyof WindowEventMap>(target: Window | Document, type: K | string, fn: (e: never) => void, opts: AddEventListenerOptions = { passive: true, capture: true }): void {
    target.addEventListener(type, fn as EventListener, opts);
    this.cleanup.push(() => target.removeEventListener(type, fn as EventListener, opts));
  }

  private installListeners(): void {
    const markInput = () => {
      this.lastInput = Date.now();
    };
    for (const t of ["keydown", "pointerdown", "touchstart", "wheel"]) this.on(window, t, markInput);
    this.on(window, "scroll", () => {
      this.lastInput = this.lastScrollAt = Date.now();
    });
    // Browsers also send mouse events for a finger.
    this.on(window, "pointermove", (e: PointerEvent) => e.pointerType !== "touch" && this.onMove(e));
    this.on(window, "click", (e: MouseEvent) => this.onClick(e));
    this.on(document, "selectionchange", () => {
      this.lastSelection = Date.now();
    });

    const tick = setInterval(() => this.tickEngagement(), 1000);
    this.cleanup.push(() => clearInterval(tick));

    // SPA navigation
    const hist = history as History & { __if?: boolean };
    if (!hist.__if) {
      hist.__if = true;
      for (const m of ["pushState", "replaceState"] as const) {
        const orig = history[m];
        history[m] = function (this: History, ...args: Parameters<typeof orig>) {
          const r = orig.apply(this, args);
          window.dispatchEvent(new Event("if:locationchange"));
          return r;
        } as typeof orig;
      }
    }
    for (const t of ["popstate", "hashchange", "if:locationchange"]) this.on(window, t, () => setTimeout(this.onRouteChange, 0));

    // Page lifecycle
    this.on(document, "visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        this.heartbeat();
        if (this.app) this.emit("$app_background");
        this.transport?.flushOnUnload();
      } else {
        this.lastInput = Date.now();
        this.lastTick = Date.now();
        if (this.app) this.appOpened(false);
      }
    });
    this.on(window, "pagehide", () => {
      this.endPage();
      this.transport?.flushOnUnload();
    });

    // DOM mutation tracking for dead-click detection
    if (typeof MutationObserver !== "undefined" && document.body) {
      const mo = new MutationObserver(() => {
        this.lastMutation = Date.now();
      });
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      this.cleanup.push(() => mo.disconnect());
    }

    if (this.cfg.captureForms) this.installForms();
    if (this.cfg.captureErrors) this.installErrors();
  }

  private onMove(e: MouseEvent): void {
    this.lastInput = Date.now();
    if (!this.cfg.captureMouseMovement || !this.cur) return;
    const now = Date.now();
    if (now - this.lastMoveSample < MOVE_SAMPLE_MS) return;
    this.lastMoveSample = now;
    if (this.moves.length < 200) this.moves.push([Math.round(e.pageX), Math.round(e.pageY), now - this.cur.start]);
  }

  private flushMoves(): void {
    this.lastMoveFlush = Date.now();
    if (!this.moves.length) return;
    const points = this.moves;
    this.moves = [];
    this.emit("$mousemove", { points });
  }

  private onClick(e: MouseEvent): void {
    this.lastInput = Date.now();
    if (!this.cfg.captureClicks || !(e.target instanceof Element)) return;
    const raw = e.target;
    if (matchesAny(raw, [ALWAYS_BLOCK, ...this.cfg.blockSelectors])) return;
    const el = clickTarget(raw);
    const rect = el.getBoundingClientRect();
    const ex = rect.width ? (e.clientX - rect.left) / rect.width : 0;
    const ey = rect.height ? (e.clientY - rect.top) / rect.height : 0;
    const selector = selectorFor(el);
    const text = isSensitiveField(el) ? "" : labelFor(el, this.cfg.maskAllText, this.cfg.maskSelectors);
    const props = {
      x: Math.round(e.pageX), y: Math.round(e.pageY), ex: +ex.toFixed(4), ey: +ey.toFixed(4),
      selector, text, tag: el.tagName.toLowerCase(), href: el instanceof HTMLAnchorElement && /^https?:/.test(el.href) ? redactUrl(el.href) : undefined,
    };
    this.emit("$click", props);
    this.detectRage(e, el, props);
    this.detectDead(e, el, props);
  }

  private detectRage(e: MouseEvent, el: Element, props: Props): void {
    const now = Date.now();
    this.clicks = this.clicks.filter((c) => now - c.t <= RAGE_WINDOW_MS);
    this.clicks.push({ t: now, x: e.clientX, y: e.clientY, el });
    const first = this.clicks[0];
    const near = this.clicks.every((c) => Math.hypot(c.x - first.x, c.y - first.y) <= RAGE_RADIUS_PX);
    if (this.clicks.length >= RAGE_MIN_CLICKS && near) {
      // Report once per burst, after it ends, with the final click count.
      if (this.rageTimer) clearTimeout(this.rageTimer);
      const count = this.clicks.length;
      this.rageTimer = setTimeout(() => {
        this.rageTimer = null;
        this.emit("$rageclick", { ...props, clicks: count });
        this.clicks = [];
      }, RAGE_WINDOW_MS);
    } else if (!near) {
      this.clicks = [this.clicks[this.clicks.length - 1]];
    }
  }

  private detectDead(e: MouseEvent, el: Element, props: Props): void {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (el.closest("input,select,textarea,label,[contenteditable=true],video,audio")) return;
    if (el instanceof HTMLAnchorElement && (el.target === "_blank" || el.hasAttribute("download"))) return;
    let pointer = false;
    try {
      pointer = getComputedStyle(el).cursor === "pointer";
    } catch {
      /* ignore */
    }
    if (!isInteractive(el) && !pointer) return; // clicks on plain text are not expected to respond
    const t = Date.now();
    const href = location.href;
    setTimeout(() => {
      // Most pages respond within the same millisecond, hence >=.
      const responded = this.lastMutation >= t || this.lastUrlChange >= t || location.href !== href || this.lastScrollAt > t + 50 || this.lastSelection > t + 100 || document.visibilityState === "hidden";
      if (!responded) this.emit("$deadclick", props);
    }, DEAD_CLICK_MS);
  }

  private installForms(): void {
    this.on(document, "focusin", (e: FocusEvent) => {
      const t = e.target as Element | null;
      const form = t?.closest?.("form");
      if (!form || matchesAny(form, [ALWAYS_BLOCK, ...this.cfg.blockSelectors])) return;
      const id = formId(form as HTMLFormElement);
      const st = this.forms.get(id) ?? { started: false, submitted: false, path: pagePath() };
      if (!st.started) {
        st.started = true;
        this.forms.set(id, st);
        this.emit("$form_start", { form: id, fields: (form as HTMLFormElement).elements.length });
      }
    });
    this.on(document, "submit", (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null;
      if (!form || form.tagName !== "FORM") return;
      const id = formId(form);
      const st = this.forms.get(id) ?? { started: true, submitted: false, path: pagePath() };
      st.submitted = true;
      this.forms.set(id, st);
      this.emit("$form_submit", { form: id });
    });
  }

  private installErrors(): void {
    this.on(window, "error", (e: Event) => {
      const target = e.target as Element | null;
      if (target && target !== (window as unknown) && target instanceof Element) {
        const tag = target.tagName.toLowerCase();
        if (["img", "script", "link", "video", "audio", "source", "iframe"].includes(tag)) {
          const url = (target as HTMLImageElement).src || (target as HTMLLinkElement).href || "";
          this.emit("$resource_error", { url: hidePaths(redactUrl(url)).slice(0, 1000), resource_type: tag });
        }
        return;
      }
      const ev = e as ErrorEvent;
      this.reportError(ev.message || "Script error", ev.filename, ev.lineno, ev.colno, ev.error?.stack);
    });
    // The tracker loads async (and on a first visit waits for project settings), so images that already failed
    // to load are found here rather than through the error event.
    const seen = new Set<string>();
    for (const img of Array.from(document.images)) {
      const url = img.currentSrc || img.src;
      if (!url || !img.complete || img.naturalWidth > 0 || seen.has(url)) continue;
      // An SVG without intrinsic size also has naturalWidth 0; trust the HTTP status where the browser reports it.
      const timing = performance.getEntriesByName?.(url)[0] as (PerformanceEntry & { responseStatus?: number }) | undefined;
      if (timing?.responseStatus && timing.responseStatus < 400) continue;
      seen.add(url);
      this.emit("$resource_error", { url: hidePaths(redactUrl(url)).slice(0, 1000), resource_type: "img" });
    }
    this.on(window, "unhandledrejection", (e: PromiseRejectionEvent) => {
      const r = e.reason;
      const msg = r instanceof Error ? `${r.name}: ${r.message}` : `Unhandled rejection: ${String(r).slice(0, 300)}`;
      this.reportError(msg, undefined, undefined, undefined, r instanceof Error ? r.stack : undefined);
    });
  }

  private reportError(message: string, source?: string, lineno?: number, colno?: number, stack?: string): void {
    const key = `${message}|${source}|${lineno}`;
    const n = (this.errorCounts.get(key) ?? 0) + 1;
    this.errorCounts.set(key, n);
    if (n > MAX_ERRORS_PER_MESSAGE) return;
    this.emit("$exception", {
      message: hidePaths(message).slice(0, 500),
      source: source ? hidePaths(redactUrl(source)).slice(0, 500) : "",
      lineno,
      colno,
      stack: stack && hidePaths(stack).slice(0, 2000),
    });
    // A page that goes away sends what it has. An app may end without a word, and an error is often why.
    if (this.app) this.transport?.flushSoon();
  }

  private capturePerformance(): void {
    const sendNav = () => {
      const nav = performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined;
      if (!nav) return;
      this.emit("$performance", {
        load_ms: Math.round(nav.loadEventEnd || nav.loadEventStart),
        dom_ready_ms: Math.round(nav.domContentLoadedEventEnd),
        ttfb_ms: Math.round(nav.responseStart),
        transfer_kb: Math.round((nav.transferSize || 0) / 1024),
        nav_type: nav.type,
      });
    };
    if (document.readyState === "complete") setTimeout(sendNav, 0);
    else window.addEventListener("load", () => setTimeout(sendNav, 0), { once: true });
    const report = (m: Metric) => this.emit("$web_vitals", { name: m.name, value: Math.round(m.value * (m.name === "CLS" ? 1000 : 1)) / (m.name === "CLS" ? 1000 : 1), rating: m.rating, id: m.id });
    try {
      onLCP(report);
      onINP(report);
      onCLS(report);
      onFCP(report);
      onTTFB(report);
    } catch {
      /* unsupported browser */
    }
  }

  // ------------------------------------------------------------------ replay

  private maybeStartReplay(): void {
    if (!this.cfg.captureSessions || !this.identity) return;
    // Sample per session so a session is recorded either fully or not at all.
    if (hashUnit(this.identity.sessionId + ":replay") >= this.cfg.replaySampleRate) return;
    const start = () => {
      window.__insightflowRecorder?.start({
        getSession: () => ({ sessionId: this.identity!.sessionId, visitorId: this.identity!.visitorId }),
        send: (sessionId, frame, urgent) => {
          this.transport?.addFrame(sessionId, frame);
          if (urgent) this.transport?.flushOnUnload();
        },
        maskAllInputs: this.cfg.maskAllInputs,
        maskAllText: this.cfg.maskAllText,
        maskSelectors: this.cfg.maskSelectors,
        blockSelectors: this.cfg.blockSelectors,
        href: () => addressOf(pagePath()),
        insideApp: this.app !== null,
        debug: this.cfg.debug,
      });
    };
    if (window.__insightflowRecorder) return start();
    const s = document.createElement("script");
    s.async = true;
    s.src = `${this.cfg.apiHost}/recorder.js`;
    s.onload = start;
    s.onerror = () => this.log("failed to load recorder");
    (document.head || document.documentElement).appendChild(s);
  }

  private shutdown(): void {
    this.cleanup.forEach((fn) => fn());
    this.cleanup = [];
    window.__insightflowRecorder?.stop();
    this.transport?.stop();
    this.transport = null;
    this.started = false;
    this.disabled = true;
  }

  private log(msg: string): void {
    if (this.cfg?.debug) console.info(`[InsightFlow] ${msg}`);
  }
}
