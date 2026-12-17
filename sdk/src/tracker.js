"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Tracker = void 0;
const device_1 = require("./device");
const page_1 = require("./page");
const version_1 = require("./version");
const web_vitals_1 = require("web-vitals");
const dom_1 = require("./dom");
const identity_1 = require("./identity");
const transport_1 = require("./transport");
const IDLE_MS = 30000; // no input for 30s → not engaged
const HEARTBEAT_MS = 15000;
const RAGE_WINDOW_MS = 1000;
const RAGE_RADIUS_PX = 30;
const RAGE_MIN_CLICKS = 3;
const DEAD_CLICK_MS = 1000;
const QUICKBACK_MS = 10000;
const MOVE_SAMPLE_MS = 100;
const MOVE_FLUSH_MS = 5000;
const MAX_ERRORS_PER_MESSAGE = 5;
/** Set once per window of an app, so a page change inside it is not taken for another start. */
const OPENED_KEY = "if_opened";
/** Project settings arrive with every upload; a cached copy younger than this is used at page load. */
const CONFIG_TTL_MS = 24 * 60 * 60000;
function resolve(opts, remote) {
    var _a, _b;
    const pick = (local, rem, dflt) => (local !== undefined ? local : rem !== undefined ? rem : dflt);
    return {
        projectId: opts.projectId,
        apiHost: (opts.apiHost || "").replace(/\/+$/, ""),
        capturePageViews: opts.capturePageViews !== false,
        captureClicks: opts.captureClicks !== false && remote.capture_clicks !== false,
        captureScrolls: opts.captureScrolls !== false && remote.capture_scroll !== false,
        // Replay needs both the site owner's code and the project setting to allow it.
        captureSessions: opts.captureSessions !== false && remote.replay_enabled !== false,
        replaySampleRate: (_a = remote.replay_sample_rate) !== null && _a !== void 0 ? _a : 1,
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
        sessionTimeoutMs: ((_b = opts.sessionTimeoutMinutes) !== null && _b !== void 0 ? _b : 30) * 60000,
        debug: !!opts.debug,
    };
}
class Tracker {
    constructor() {
        this.store = new identity_1.Store("if_");
        this.identity = null;
        this.transport = null;
        this.cur = null;
        this.prevPages = [];
        this.pending = [];
        this.started = false;
        this.disabled = false;
        this.lastInput = Date.now();
        this.lastTick = Date.now();
        this.lastHeartbeat = Date.now();
        this.moves = [];
        this.lastMoveSample = 0;
        this.lastMoveFlush = Date.now();
        this.clicks = [];
        this.rageTimer = null;
        this.lastMutation = 0;
        this.lastUrlChange = 0;
        this.lastScrollAt = 0;
        this.lastSelection = 0;
        this.errorCounts = new Map();
        this.forms = new Map();
        this.cleanup = [];
        this.consent = null;
        /** Set when the page runs inside an app. */
        this.app = null;
        /** Every upload response carries the current project settings. */
        this.onUpload = (r) => {
            var _a;
            if (r.status === 404) {
                this.log("unknown project key");
                return this.shutdown();
            }
            if (!r.config || !this.started)
                return;
            this.saveConfig(r.config);
            const replayBefore = this.cfg.captureSessions;
            this.cfg = resolve(this.opts, r.config);
            if (this.identity && (0, identity_1.hashUnit)(this.identity.visitorId) >= this.cfg.sampleRate)
                return this.shutdown();
            if (this.cfg.requireConsent && this.consent !== true)
                return this.shutdown();
            if (replayBefore && !this.cfg.captureSessions)
                (_a = window.__insightflowRecorder) === null || _a === void 0 ? void 0 : _a.stop();
            else if (!replayBefore && this.cfg.captureSessions)
                this.maybeStartReplay();
        };
        this.onRouteChange = () => {
            if (!this.cur)
                return;
            const strip = (h) => (h.includes("#/") ? h : h.split("#")[0]);
            if (strip(location.href) === strip(this.cur.href))
                return;
            this.lastUrlChange = Date.now();
            this.endPage();
            this.startPage();
        };
    }
    /** Initialise the tracker. Safe to call once; subsequent calls are ignored. */
    init(options) {
        if (this.opts)
            return;
        if (typeof window === "undefined" || !(options === null || options === void 0 ? void 0 : options.projectId))
            return;
        this.opts = options;
        this.app = (0, page_1.setUpPage)(options.app, version_1.VERSION);
        this.cfg = resolve(options, {});
        const stored = this.store.get("consent");
        this.consent = stored === null ? null : stored === "1";
        // Settings come back with every upload and are cached; only a first visit (or a stale cache) asks for them
        // separately, before anything about the visitor is sent.
        const cached = this.store.json("cfg");
        if ((cached === null || cached === void 0 ? void 0 : cached.c) && Date.now() - cached.t < CONFIG_TTL_MS) {
            this.cfg = resolve(options, cached.c);
            this.maybeStart();
            return;
        }
        void (0, transport_1.fetchConfig)(this.cfg.apiHost, options.projectId).then((r) => {
            var _a;
            if ((r === null || r === void 0 ? void 0 : r.status) === 404) {
                this.disabled = true;
                return this.log("unknown project key");
            }
            if (r === null || r === void 0 ? void 0 : r.config)
                this.saveConfig(r.config);
            this.cfg = resolve(options, (_a = r === null || r === void 0 ? void 0 : r.config) !== null && _a !== void 0 ? _a : {});
            this.maybeStart();
        });
    }
    saveConfig(c) {
        this.store.set("cfg", JSON.stringify({ t: Date.now(), c }));
    }
    maybeStart() {
        var _a;
        if (this.started || this.disabled)
            return;
        const dnt = navigator.doNotTrack === "1" || window.doNotTrack === "1";
        if (this.cfg.respectDoNotTrack && dnt)
            return this.log("Do Not Track enabled; not tracking");
        if (this.cfg.requireConsent && this.consent !== true)
            return this.log("waiting for consent");
        if (this.consent === false)
            return this.log("consent denied");
        this.identity = new identity_1.Identity(this.store, this.cfg.sessionTimeoutMs);
        if ((0, identity_1.hashUnit)(this.identity.visitorId) >= this.cfg.sampleRate) {
            this.disabled = true;
            return this.log("visitor not sampled");
        }
        const tz = (() => {
            try {
                return Intl.DateTimeFormat().resolvedOptions().timeZone;
            }
            catch (_a) {
                return "";
            }
        })();
        const identity = this.identity;
        // Device details: the cheap part now, the WebGL probe and client hints once the page is idle.
        const device = (0, device_1.collectDevice)(false);
        const app = (_a = this.app) !== null && _a !== void 0 ? _a : undefined;
        if ((app === null || app === void 0 ? void 0 : app.pl) === "android" || (app === null || app === void 0 ? void 0 : app.pl) === "ios")
            device.ff = Math.min(screen.width, screen.height) >= 600 ? "tablet" : "phone";
        const later = () => {
            Object.assign(device, (0, device_1.collectDevice)(true));
            void (0, device_1.collectHints)().then((h) => Object.assign(device, h));
        };
        const ric = window.requestIdleCallback;
        if (ric)
            ric(later, { timeout: 3000 });
        else
            setTimeout(later, 1500);
        this.transport = new transport_1.Transport(this.cfg.apiHost, this.cfg.projectId, this.store, this.cfg.debug, () => ({ firstSeen: identity.firstSeen, tz, app, device: { ...device, vn: identity.visitNumber } }), this.onUpload);
        this.transport.start();
        this.started = true;
        this.identity.touch();
        this.installListeners();
        if (this.app)
            this.appOpened(this.firstPageOfWindow());
        if (this.cfg.capturePageViews)
            this.startPage();
        if (this.cfg.capturePerformance)
            this.capturePerformance();
        this.maybeStartReplay();
        const queued = this.pending;
        this.pending = [];
        queued.forEach((fn) => fn());
        void this.transport.flush(); // send the landing pageview right away
    }
    // ------------------------------------------------------------------ inside an app
    firstPageOfWindow() {
        try {
            if (sessionStorage.getItem(OPENED_KEY))
                return false;
            sessionStorage.setItem(OPENED_KEY, "1");
        }
        catch (_a) {
            /* storage blocked: every page counts as a start */
        }
        return true;
    }
    appOpened(cold) {
        this.emit("$app_open", { cold });
    }
    // ------------------------------------------------------------------ public API
    track(event, props) {
        if (typeof event !== "string" || !event)
            return;
        this.whenReady(() => this.emit(event, props));
    }
    identify(userId, traits) {
        if (!userId)
            return;
        this.whenReady(() => {
            this.identity.identify(String(userId));
            this.emit("$identify", traits);
        });
    }
    /** Report an error the page caught itself. */
    captureError(error, props) {
        const e = error instanceof Error ? error : null;
        const message = e ? `${e.name}: ${e.message}` : `Error: ${String(error).slice(0, 300)}`;
        this.whenReady(() => { var _a; return this.emit("$exception", { ...props, message: (0, page_1.hidePaths)(message).slice(0, 500), source: "", stack: (0, page_1.hidePaths)((_a = e === null || e === void 0 ? void 0 : e.stack) !== null && _a !== void 0 ? _a : "").slice(0, 2000), fatal: false }); });
    }
    /** Manually record a pageview (for custom routers; automatic SPA detection is on by default). */
    page(props) {
        this.whenReady(() => {
            this.endPage();
            this.startPage(props);
        });
    }
    setConsent(granted) {
        this.consent = granted;
        try {
            window.localStorage.setItem("if_consent", granted ? "1" : "0");
        }
        catch (_a) {
            /* ignore */
        }
        if (granted) {
            this.disabled = false;
            this.maybeStart();
        }
        else
            this.shutdown();
    }
    /** Forget the current user + visitor (call on logout). */
    reset() {
        this.whenReady(() => {
            this.endPage();
            this.identity.reset();
            this.identity.touch();
            this.startPage();
        });
    }
    getVisitorId() {
        var _a;
        var _b;
        return (_b = (_a = this.identity) === null || _a === void 0 ? void 0 : _a.visitorId) !== null && _b !== void 0 ? _b : null;
    }
    getSessionId() {
        var _a;
        var _b;
        return (_b = (_a = this.identity) === null || _a === void 0 ? void 0 : _a.sessionId) !== null && _b !== void 0 ? _b : null;
    }
    flush() {
        var _a;
        var _b;
        return (_b = (_a = this.transport) === null || _a === void 0 ? void 0 : _a.flush()) !== null && _b !== void 0 ? _b : Promise.resolve();
    }
    whenReady(fn) {
        if (this.started)
            fn();
        else if (!this.disabled)
            this.pending.push(fn);
    }
    // ------------------------------------------------------------------ event construction
    emit(event, props, extra) {
        var _a;
        var _b;
        if (!this.started || !this.identity || !this.transport)
            return;
        if (this.cfg.excludeEvents.some((p) => (typeof p === "string" ? p === event : p.test(event))))
            return;
        const now = Date.now();
        const prevSession = this.identity.sessionId;
        const sessionId = this.identity.touch(now);
        if (sessionId !== prevSession && this.cur && event !== "$pageview" && event !== "$pageleave") {
            // Session rotated after inactivity: open a fresh pageview in the new session first.
            this.cur = null;
            this.startPage();
        }
        const ds = (0, dom_1.docSize)();
        let e = {
            uuid: (0, identity_1.uuid)(),
            event: event.slice(0, 200),
            timestamp: now,
            visitor_id: this.identity.visitorId,
            session_id: sessionId,
            pageview_id: (_a = this.cur) === null || _a === void 0 ? void 0 : _a.id,
            user_id: (_b = this.identity.userId) !== null && _b !== void 0 ? _b : undefined,
            url: (0, page_1.pageUrl)(),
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
            }
            catch (_c) {
                /* keep original */
            }
            if (!e)
                return;
        }
        this.transport.enqueue(e);
    }
    // ------------------------------------------------------------------ pageviews & engagement
    startPage(props) {
        var _a;
        const now = Date.now();
        this.cur = { id: (0, identity_1.shortId)(), path: (0, page_1.pagePath)(), href: location.href, start: now, engagedMs: 0, reportedMs: 0, maxScroll: (0, dom_1.scrollPct)(), left: false };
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
        const referrer = prev ? (0, page_1.addressOf)(prev.path) : this.app ? "" : (0, dom_1.redactUrl)(document.referrer || "");
        this.emit("$pageview", props, { referrer });
        (_a = this.identity) === null || _a === void 0 ? void 0 : _a.markSeen();
    }
    tickEngagement() {
        const now = Date.now();
        const elapsed = Math.min(now - this.lastTick, 2000);
        this.lastTick = now;
        if (!this.cur || this.cur.left)
            return;
        // Engaged = tab visible AND user input within the idle window. Background/idle time never counts.
        if (document.visibilityState === "visible" && now - this.lastInput < IDLE_MS)
            this.cur.engagedMs += elapsed;
        if (this.cfg.captureScrolls)
            this.cur.maxScroll = Math.max(this.cur.maxScroll, (0, dom_1.scrollPct)());
        if (now - this.lastHeartbeat >= HEARTBEAT_MS)
            this.heartbeat();
        if (this.moves.length && now - this.lastMoveFlush >= MOVE_FLUSH_MS)
            this.flushMoves();
    }
    heartbeat() {
        this.lastHeartbeat = Date.now();
        if (!this.cur)
            return;
        const delta = this.cur.engagedMs - this.cur.reportedMs;
        if (delta <= 0)
            return;
        this.cur.reportedMs = this.cur.engagedMs;
        this.emit("$engagement", { engaged_ms: delta, scroll_pct: this.cur.maxScroll });
    }
    endPage() {
        const p = this.cur;
        if (!p || p.left)
            return;
        this.tickEngagement();
        this.flushMoves();
        for (const [id, f] of this.forms) {
            if (f.started && !f.submitted)
                this.emit("$form_abandon", { form: id });
        }
        this.forms.clear();
        p.left = true;
        const delta = Math.max(0, p.engagedMs - p.reportedMs);
        p.reportedMs = p.engagedMs;
        this.emit("$pageleave", { engaged_ms: delta, scroll_pct: p.maxScroll, total_engaged_ms: p.engagedMs, duration_ms: Date.now() - p.start });
        this.prevPages.push({ path: p.path, start: p.start, end: Date.now() });
        if (this.prevPages.length > 3)
            this.prevPages.shift();
    }
    // ------------------------------------------------------------------ listeners
    on(target, type, fn, opts = { passive: true, capture: true }) {
        target.addEventListener(type, fn, opts);
        this.cleanup.push(() => target.removeEventListener(type, fn, opts));
    }
    installListeners() {
        const markInput = () => {
            this.lastInput = Date.now();
        };
        for (const t of ["keydown", "pointerdown", "touchstart", "wheel"])
            this.on(window, t, markInput);
        this.on(window, "scroll", () => {
            this.lastInput = this.lastScrollAt = Date.now();
        });
        this.on(window, "mousemove", (e) => this.onMove(e));
        this.on(window, "click", (e) => this.onClick(e));
        this.on(document, "selectionchange", () => {
            this.lastSelection = Date.now();
        });
        const tick = setInterval(() => this.tickEngagement(), 1000);
        this.cleanup.push(() => clearInterval(tick));
        // SPA navigation
        const hist = history;
        if (!hist.__if) {
            hist.__if = true;
            for (const m of ["pushState", "replaceState"]) {
                const orig = history[m];
                history[m] = function (...args) {
                    const r = orig.apply(this, args);
                    window.dispatchEvent(new Event("if:locationchange"));
                    return r;
                };
            }
        }
        for (const t of ["popstate", "hashchange", "if:locationchange"])
            this.on(window, t, () => setTimeout(this.onRouteChange, 0));
        // Page lifecycle
        this.on(document, "visibilitychange", () => {
            var _a;
            if (document.visibilityState === "hidden") {
                this.heartbeat();
                if (this.app)
                    this.emit("$app_background");
                (_a = this.transport) === null || _a === void 0 ? void 0 : _a.flushOnUnload();
            }
            else {
                this.lastInput = Date.now();
                this.lastTick = Date.now();
                if (this.app)
                    this.appOpened(false);
            }
        });
        this.on(window, "pagehide", () => {
            var _a;
            this.endPage();
            (_a = this.transport) === null || _a === void 0 ? void 0 : _a.flushOnUnload();
        });
        // DOM mutation tracking for dead-click detection
        if (typeof MutationObserver !== "undefined" && document.body) {
            const mo = new MutationObserver(() => {
                this.lastMutation = Date.now();
            });
            mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
            this.cleanup.push(() => mo.disconnect());
        }
        if (this.cfg.captureForms)
            this.installForms();
        if (this.cfg.captureErrors)
            this.installErrors();
    }
    onMove(e) {
        this.lastInput = Date.now();
        if (!this.cfg.captureMouseMovement || !this.cur)
            return;
        const now = Date.now();
        if (now - this.lastMoveSample < MOVE_SAMPLE_MS)
            return;
        this.lastMoveSample = now;
        if (this.moves.length < 200)
            this.moves.push([Math.round(e.pageX), Math.round(e.pageY), now - this.cur.start]);
    }
    flushMoves() {
        this.lastMoveFlush = Date.now();
        if (!this.moves.length)
            return;
        const points = this.moves;
        this.moves = [];
        this.emit("$mousemove", { points });
    }
    onClick(e) {
        this.lastInput = Date.now();
        if (!this.cfg.captureClicks || !(e.target instanceof Element))
            return;
        const raw = e.target;
        if ((0, dom_1.matchesAny)(raw, [dom_1.ALWAYS_BLOCK, ...this.cfg.blockSelectors]))
            return;
        const el = (0, dom_1.clickTarget)(raw);
        const rect = el.getBoundingClientRect();
        const ex = rect.width ? (e.clientX - rect.left) / rect.width : 0;
        const ey = rect.height ? (e.clientY - rect.top) / rect.height : 0;
        const selector = (0, dom_1.selectorFor)(el);
        const text = (0, dom_1.isSensitiveField)(el) ? "" : (0, dom_1.labelFor)(el, this.cfg.maskAllText, this.cfg.maskSelectors);
        const props = {
            x: Math.round(e.pageX), y: Math.round(e.pageY), ex: +ex.toFixed(4), ey: +ey.toFixed(4),
            selector, text, tag: el.tagName.toLowerCase(), href: el instanceof HTMLAnchorElement && /^https?:/.test(el.href) ? (0, dom_1.redactUrl)(el.href) : undefined,
        };
        this.emit("$click", props);
        this.detectRage(e, el, props);
        this.detectDead(e, el, props);
    }
    detectRage(e, el, props) {
        const now = Date.now();
        this.clicks = this.clicks.filter((c) => now - c.t <= RAGE_WINDOW_MS);
        this.clicks.push({ t: now, x: e.clientX, y: e.clientY, el });
        const first = this.clicks[0];
        const near = this.clicks.every((c) => Math.hypot(c.x - first.x, c.y - first.y) <= RAGE_RADIUS_PX);
        if (this.clicks.length >= RAGE_MIN_CLICKS && near) {
            // Report once per burst, after it ends, with the final click count.
            if (this.rageTimer)
                clearTimeout(this.rageTimer);
            const count = this.clicks.length;
            this.rageTimer = setTimeout(() => {
                this.rageTimer = null;
                this.emit("$rageclick", { ...props, clicks: count });
                this.clicks = [];
            }, RAGE_WINDOW_MS);
        }
        else if (!near) {
            this.clicks = [this.clicks[this.clicks.length - 1]];
        }
    }
    detectDead(e, el, props) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)
            return;
        if (el.closest("input,select,textarea,label,[contenteditable=true],video,audio"))
            return;
        if (el instanceof HTMLAnchorElement && (el.target === "_blank" || el.hasAttribute("download")))
            return;
        let pointer = false;
        try {
            pointer = getComputedStyle(el).cursor === "pointer";
        }
        catch (_a) {
            /* ignore */
        }
        if (!(0, dom_1.isInteractive)(el) && !pointer)
            return; // clicks on plain text are not expected to respond
        const t = Date.now();
        const href = location.href;
        setTimeout(() => {
            const responded = this.lastMutation > t || this.lastUrlChange > t || location.href !== href || this.lastScrollAt > t + 50 || this.lastSelection > t + 100 || document.visibilityState === "hidden";
            if (!responded)
                this.emit("$deadclick", props);
        }, DEAD_CLICK_MS);
    }
    installForms() {
        this.on(document, "focusin", (e) => {
            var _a;
            var _b;
            const t = e.target;
            const form = (_a = t === null || t === void 0 ? void 0 : t.closest) === null || _a === void 0 ? void 0 : _a.call(t, "form");
            if (!form || (0, dom_1.matchesAny)(form, [dom_1.ALWAYS_BLOCK, ...this.cfg.blockSelectors]))
                return;
            const id = (0, dom_1.formId)(form);
            const st = (_b = this.forms.get(id)) !== null && _b !== void 0 ? _b : { started: false, submitted: false, path: (0, page_1.pagePath)() };
            if (!st.started) {
                st.started = true;
                this.forms.set(id, st);
                this.emit("$form_start", { form: id, fields: form.elements.length });
            }
        });
        this.on(document, "submit", (e) => {
            var _a;
            const form = e.target;
            if (!form || form.tagName !== "FORM")
                return;
            const id = (0, dom_1.formId)(form);
            const st = (_a = this.forms.get(id)) !== null && _a !== void 0 ? _a : { started: true, submitted: false, path: (0, page_1.pagePath)() };
            st.submitted = true;
            this.forms.set(id, st);
            this.emit("$form_submit", { form: id });
        });
    }
    installErrors() {
        var _a;
        this.on(window, "error", (e) => {
            var _a;
            const target = e.target;
            if (target && target !== window && target instanceof Element) {
                const tag = target.tagName.toLowerCase();
                if (["img", "script", "link", "video", "audio", "source", "iframe"].includes(tag)) {
                    const url = target.src || target.href || "";
                    this.emit("$resource_error", { url: (0, page_1.hidePaths)((0, dom_1.redactUrl)(url)).slice(0, 1000), resource_type: tag });
                }
                return;
            }
            const ev = e;
            this.reportError(ev.message || "Script error", ev.filename, ev.lineno, ev.colno, (_a = ev.error) === null || _a === void 0 ? void 0 : _a.stack);
        });
        // The tracker loads async (and on a first visit waits for project settings), so images that already failed
        // to load are found here rather than through the error event.
        const seen = new Set();
        for (const img of Array.from(document.images)) {
            const url = img.currentSrc || img.src;
            if (!url || !img.complete || img.naturalWidth > 0 || seen.has(url))
                continue;
            // An SVG without intrinsic size also has naturalWidth 0; trust the HTTP status where the browser reports it.
            const timing = (_a = performance.getEntriesByName) === null || _a === void 0 ? void 0 : _a.call(performance, url)[0];
            if ((timing === null || timing === void 0 ? void 0 : timing.responseStatus) && timing.responseStatus < 400)
                continue;
            seen.add(url);
            this.emit("$resource_error", { url: (0, page_1.hidePaths)((0, dom_1.redactUrl)(url)).slice(0, 1000), resource_type: "img" });
        }
        this.on(window, "unhandledrejection", (e) => {
            const r = e.reason;
            const msg = r instanceof Error ? `${r.name}: ${r.message}` : `Unhandled rejection: ${String(r).slice(0, 300)}`;
            this.reportError(msg, undefined, undefined, undefined, r instanceof Error ? r.stack : undefined);
        });
    }
    reportError(message, source, lineno, colno, stack) {
        var _a;
        const key = `${message}|${source}|${lineno}`;
        const n = ((_a = this.errorCounts.get(key)) !== null && _a !== void 0 ? _a : 0) + 1;
        this.errorCounts.set(key, n);
        if (n > MAX_ERRORS_PER_MESSAGE)
            return;
        this.emit("$exception", {
            message: (0, page_1.hidePaths)(message).slice(0, 500),
            source: source ? (0, page_1.hidePaths)((0, dom_1.redactUrl)(source)).slice(0, 500) : "",
            lineno,
            colno,
            stack: stack && (0, page_1.hidePaths)(stack).slice(0, 2000),
        });
    }
    capturePerformance() {
        const sendNav = () => {
            var _a, _b;
            const nav = (_b = (_a = performance.getEntriesByType) === null || _a === void 0 ? void 0 : _a.call(performance, "navigation")) === null || _b === void 0 ? void 0 : _b[0];
            if (!nav)
                return;
            this.emit("$performance", {
                load_ms: Math.round(nav.loadEventEnd || nav.loadEventStart),
                dom_ready_ms: Math.round(nav.domContentLoadedEventEnd),
                ttfb_ms: Math.round(nav.responseStart),
                transfer_kb: Math.round((nav.transferSize || 0) / 1024),
                nav_type: nav.type,
            });
        };
        if (document.readyState === "complete")
            setTimeout(sendNav, 0);
        else
            window.addEventListener("load", () => setTimeout(sendNav, 0), { once: true });
        const report = (m) => this.emit("$web_vitals", { name: m.name, value: Math.round(m.value * (m.name === "CLS" ? 1000 : 1)) / (m.name === "CLS" ? 1000 : 1), rating: m.rating, id: m.id });
        try {
            (0, web_vitals_1.onLCP)(report);
            (0, web_vitals_1.onINP)(report);
            (0, web_vitals_1.onCLS)(report);
            (0, web_vitals_1.onFCP)(report);
            (0, web_vitals_1.onTTFB)(report);
        }
        catch (_a) {
            /* unsupported browser */
        }
    }
    // ------------------------------------------------------------------ replay
    maybeStartReplay() {
        if (!this.cfg.captureSessions || !this.identity)
            return;
        // Sample per session so a session is recorded either fully or not at all.
        if ((0, identity_1.hashUnit)(this.identity.sessionId + ":replay") >= this.cfg.replaySampleRate)
            return;
        const start = () => {
            var _a;
            (_a = window.__insightflowRecorder) === null || _a === void 0 ? void 0 : _a.start({
                getSession: () => ({ sessionId: this.identity.sessionId, visitorId: this.identity.visitorId }),
                send: (sessionId, frame, urgent) => {
                    var _a, _b;
                    (_a = this.transport) === null || _a === void 0 ? void 0 : _a.addFrame(sessionId, frame);
                    if (urgent)
                        (_b = this.transport) === null || _b === void 0 ? void 0 : _b.flushOnUnload();
                },
                maskAllInputs: this.cfg.maskAllInputs,
                maskAllText: this.cfg.maskAllText,
                maskSelectors: this.cfg.maskSelectors,
                blockSelectors: this.cfg.blockSelectors,
                href: () => (0, page_1.addressOf)((0, page_1.pagePath)()),
                insideApp: this.app !== null,
                debug: this.cfg.debug,
            });
        };
        if (window.__insightflowRecorder)
            return start();
        const s = document.createElement("script");
        s.async = true;
        s.src = `${this.cfg.apiHost}/recorder.js`;
        s.onload = start;
        s.onerror = () => this.log("failed to load recorder");
        (document.head || document.documentElement).appendChild(s);
    }
    shutdown() {
        var _a, _b;
        this.cleanup.forEach((fn) => fn());
        this.cleanup = [];
        (_a = window.__insightflowRecorder) === null || _a === void 0 ? void 0 : _a.stop();
        (_b = this.transport) === null || _b === void 0 ? void 0 : _b.stop();
        this.transport = null;
        this.started = false;
        this.disabled = true;
    }
    log(msg) {
        var _a;
        if ((_a = this.cfg) === null || _a === void 0 ? void 0 : _a.debug)
            console.info(`[InsightFlow] ${msg}`);
    }
}
exports.Tracker = Tracker;
