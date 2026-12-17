"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Identity = exports.Store = void 0;
exports.uuid = uuid;
exports.shortId = shortId;
exports.sessionIdAt = sessionIdAt;
exports.hashUnit = hashUnit;
const types_1 = require("./types");
/** RFC4122 v4 UUID, with crypto.randomUUID when available. */
function uuid() {
    const c = globalThis.crypto;
    if (c && typeof c.randomUUID === "function")
        return c.randomUUID();
    const b = new Uint8Array(16);
    if (c && c.getRandomValues)
        c.getRandomValues(b);
    else
        for (let i = 0; i < 16; i++)
            b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function shortId() {
    return uuid().replace(/-/g, "").slice(0, 20);
}
/** Session ids start with the start time in base 36, so the server can file late events under the right day. */
function sessionIdAt(ms) {
    return `${Math.floor(ms).toString(36)}-${shortId().slice(0, 12)}`;
}
/** localStorage with in-memory fallback (Safari private mode, sandboxed iframes). */
class Store {
    constructor(prefix) {
        this.prefix = prefix;
        this.mem = new Map();
    }
    get(key) {
        var _a;
        try {
            return window.localStorage.getItem(this.prefix + key);
        }
        catch (_b) {
            return (_a = this.mem.get(key)) !== null && _a !== void 0 ? _a : null;
        }
    }
    set(key, value) {
        try {
            window.localStorage.setItem(this.prefix + key, value);
        }
        catch (_a) {
            this.mem.set(key, value);
        }
    }
    remove(key) {
        try {
            window.localStorage.removeItem(this.prefix + key);
        }
        catch (_a) {
            this.mem.delete(key);
        }
    }
    json(key) {
        const v = this.get(key);
        if (!v)
            return null;
        try {
            return JSON.parse(v);
        }
        catch (_a) {
            return null;
        }
    }
}
exports.Store = Store;
function readCookie(name) {
    try {
        const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
        return m ? decodeURIComponent(m[1]) : null;
    }
    catch (_a) {
        return null;
    }
}
function writeCookie(name, value, days) {
    try {
        const exp = new Date(Date.now() + days * 864e5).toUTCString();
        const secure = location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `${name}=${encodeURIComponent(value)}; expires=${exp}; path=/; SameSite=Lax${secure}`;
    }
    catch (_a) {
        /* cookies disabled */
    }
}
/**
 * Anonymous visitor + session identity.
 * Visitor: first-party id persisted in localStorage and mirrored to a 1-year cookie.
 * Session: ends after `timeoutMs` of inactivity or `MAX_SESSION_MS` total (30 min / 24 h by default).
 */
class Identity {
    constructor(store, timeoutMs) {
        this.store = store;
        this.timeoutMs = timeoutMs;
        this.session = null;
        this.isNewVisitor = false;
        this.sessionIsNew = false;
        let vid = this.store.get("vid") || readCookie("if_vid");
        if (!vid) {
            vid = uuid();
            this.isNewVisitor = true;
        }
        this.visitorId = vid;
        this.store.set("vid", vid);
        writeCookie("if_vid", vid, 365);
        this.userId = this.store.get("uid");
        const fs = Number(this.store.get("fs"));
        this.firstSeen = Number.isFinite(fs) && fs > 0 && fs <= Date.now() ? fs : Date.now();
        this.store.set("fs", String(this.firstSeen));
    }
    /** Returns the current session id, rotating it when expired. Call on every tracked activity. */
    touch(now = Date.now()) {
        var _a, _b;
        const s = (_a = this.session) !== null && _a !== void 0 ? _a : this.store.json("sess");
        if (s && now - s.last < this.timeoutMs && now - s.start < types_1.MAX_SESSION_MS) {
            s.last = now;
            this.session = s;
            this.sessionIsNew = false;
        }
        else {
            const index = ((_b = s === null || s === void 0 ? void 0 : s.index) !== null && _b !== void 0 ? _b : 0) + 1;
            this.session = { id: sessionIdAt(now), start: now, last: now, index };
            this.sessionIsNew = true;
        }
        this.store.set("sess", JSON.stringify(this.session));
        return this.session.id;
    }
    get sessionId() {
        var _a;
        var _b;
        return (_b = (_a = this.session) === null || _a === void 0 ? void 0 : _a.id) !== null && _b !== void 0 ? _b : this.touch();
    }
    /** The current session's number for this visitor in this browser (1 = first visit). */
    get visitNumber() {
        var _a;
        var _b;
        return (_b = (_a = this.session) === null || _a === void 0 ? void 0 : _a.index) !== null && _b !== void 0 ? _b : 1;
    }
    /** True during the visitor's first-ever session. */
    get firstSession() {
        var _a;
        var _b;
        return ((_b = (_a = this.session) === null || _a === void 0 ? void 0 : _a.index) !== null && _b !== void 0 ? _b : 1) === 1 && (this.isNewVisitor || this.store.get("seen") !== "1");
    }
    markSeen() {
        this.store.set("seen", "1");
    }
    identify(userId) {
        this.userId = userId;
        this.store.set("uid", userId);
    }
    reset() {
        this.store.remove("uid");
        this.store.remove("sess");
        this.store.remove("seen");
        this.userId = null;
        this.visitorId = uuid();
        this.store.set("vid", this.visitorId);
        writeCookie("if_vid", this.visitorId, 365);
        this.firstSeen = Date.now();
        this.store.set("fs", String(this.firstSeen));
        this.session = null;
        this.isNewVisitor = true;
    }
}
exports.Identity = Identity;
/** Deterministic 0..1 bucket for sampling decisions. */
function hashUnit(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967295;
}
