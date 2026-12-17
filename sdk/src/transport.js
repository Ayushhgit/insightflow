"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Transport = void 0;
exports.fetchConfig = fetchConfig;
const FLUSH_INTERVAL_MS = 15000;
const MAX_BATCH = 100;
const MAX_QUEUE = 1000;
const MAX_PERSISTED = 200;
const BEACON_LIMIT = 60 * 1024; // browsers cap beacon / keepalive bodies at 64KB
const REPLAY_FLUSH_BYTES = 192 * 1024;
const MAX_UPLOAD_FRAMES_BYTES = 512 * 1024;
const MAX_BUFFERED_FRAME_BYTES = 2 * 1024 * 1024;
const QUOTA_PAUSE_MS = 60 * 60000;
async function post(url, body, keepalive) {
    const res = await fetch(url, { method: "POST", body, keepalive, credentials: "omit" });
    if (res.status >= 500 || res.status === 429)
        throw new Error(`HTTP ${res.status}`);
    let data = {};
    try {
        data = await res.json();
    }
    catch (_a) {
        /* empty or non-JSON body */
    }
    return { status: res.status, config: data.config, quota: data.quota === 1 };
}
/** Asks for a project's tracker settings without sending any visitor data. Null when the network fails. */
async function fetchConfig(apiHost, key) {
    try {
        const body = new Blob([JSON.stringify({ k: key, t: Date.now(), e: [] }) + "\n"], { type: "text/plain" });
        return await post(`${apiHost}/i`, body, false);
    }
    catch (_a) {
        return null;
    }
}
function pack(e) {
    return {
        u: e.uuid,
        n: e.event,
        t: e.timestamp,
        s: e.session_id,
        p: e.pageview_id,
        i: e.user_id,
        url: e.url,
        r: e.referrer,
        vh: e.viewport_h,
        dh: e.doc_h,
        dw: e.doc_w,
        nv: e.is_new_visitor ? 1 : undefined,
        pr: e.props,
    };
}
/**
 * Batched delivery to POST {apiHost}/i. One upload carries the queued events plus any replay frames, so a visitor
 * costs about one request every 15 seconds while active. Bodies are text/plain (no CORS preflight). Failed uploads
 * retry with exponential backoff; unsent events survive navigation via localStorage. Every response carries the
 * project's tracker settings.
 */
class Transport {
    constructor(apiHost, key, store, debug, context, onResult) {
        this.key = key;
        this.store = store;
        this.debug = debug;
        this.context = context;
        this.onResult = onResult;
        this.queue = [];
        this.frames = [];
        this.frameBytes = 0;
        this.timer = null;
        this.inflight = false;
        this.backoffUntil = 0;
        this.failures = 0;
        /** Visitor of the latest event, for uploads that carry only replay frames. */
        this.lastVid = "";
        this.url = `${apiHost}/i`;
        const persisted = this.store.json("q");
        if (Array.isArray(persisted))
            this.queue.push(...persisted.filter((q) => q && q.e && q.vid).slice(-MAX_PERSISTED));
        this.store.remove("q");
    }
    start() {
        if (this.timer)
            return;
        this.timer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
    }
    stop() {
        if (this.timer)
            clearInterval(this.timer);
        this.timer = null;
        this.queue = [];
        this.frames = [];
        this.frameBytes = 0;
    }
    enqueue(e) {
        this.lastVid = e.visitor_id;
        this.queue.push({ vid: e.visitor_id, e: pack(e) });
        if (this.queue.length > MAX_QUEUE)
            this.queue.splice(0, this.queue.length - MAX_QUEUE);
        if (this.queue.length >= MAX_BATCH)
            void this.flush();
    }
    /** Replay frame for a session (see replay/frames.ts). */
    addFrame(sid, bytes) {
        if (this.frameBytes + bytes.byteLength > MAX_BUFFERED_FRAME_BYTES)
            return; // offline for long: drop replay, keep events
        this.frames.push({ sid, bytes });
        this.frameBytes += bytes.byteLength;
        if (this.frameBytes >= REPLAY_FLUSH_BYTES)
            void this.flush();
    }
    head(vid, events, rs) {
        var _a;
        const c = this.context();
        // Device details ride along only with events; the server keeps the first values it sees for each session.
        const d = events.length ? c.device : undefined;
        return JSON.stringify({ k: this.key, v: vid, fs: (_a = c.firstSeen) !== null && _a !== void 0 ? _a : undefined, t: Date.now(), tz: c.tz, a: c.app, d, rs, e: events }) + "\n";
    }
    /** Events of the first queued visitor (a reset() can change the visitor mid-queue). */
    takeEvents(max) {
        if (!this.queue.length)
            return [];
        const vid = this.queue[0].vid;
        let n = 0;
        while (n < this.queue.length && n < max && this.queue[n].vid === vid)
            n++;
        return this.queue.splice(0, n);
    }
    /** Frames of the first buffered session, up to `limit` bytes (at least one frame). */
    takeFrames(limit) {
        if (!this.frames.length)
            return [];
        const sid = this.frames[0].sid;
        const out = [];
        let size = 0;
        for (let i = 0; i < this.frames.length;) {
            const f = this.frames[i];
            if (f.sid !== sid) {
                i++;
                continue;
            }
            if (out.length && size + f.bytes.byteLength > limit)
                break;
            out.push(f);
            size += f.bytes.byteLength;
            this.frames.splice(i, 1);
        }
        this.frameBytes -= size;
        return out;
    }
    restore(events, frames) {
        this.queue.unshift(...events);
        this.frames.unshift(...frames);
        this.frameBytes += frames.reduce((n, f) => n + f.bytes.byteLength, 0);
    }
    async flush() {
        var _a, _b;
        var _c;
        if (this.inflight || (!this.queue.length && !this.frames.length) || Date.now() < this.backoffUntil)
            return;
        this.inflight = true;
        const events = this.takeEvents(MAX_BATCH);
        const frames = this.takeFrames(MAX_UPLOAD_FRAMES_BYTES);
        const vid = (_c = (_a = events[0]) === null || _a === void 0 ? void 0 : _a.vid) !== null && _c !== void 0 ? _c : this.lastVid;
        try {
            const body = new Blob([this.head(vid, events.map((q) => q.e), (_b = frames[0]) === null || _b === void 0 ? void 0 : _b.sid), ...frames.map((f) => f.bytes)], { type: "text/plain" });
            const result = await post(this.url, body, body.size < BEACON_LIMIT);
            if (result.status >= 400 && this.debug)
                console.warn("[InsightFlow] upload rejected", result.status);
            if (result.quota)
                this.backoffUntil = Date.now() + QUOTA_PAUSE_MS;
            this.failures = 0;
            this.onResult(result);
        }
        catch (err) {
            // Network or server error: put everything back and back off (max ~2 min).
            this.restore(events, frames);
            this.failures++;
            this.backoffUntil = Date.now() + Math.min(120000, 1000 * 2 ** this.failures);
            if (this.debug)
                console.warn("[InsightFlow] upload failed, will retry", err);
        }
        finally {
            this.inflight = false;
        }
        if ((this.queue.length >= MAX_BATCH || this.frameBytes >= REPLAY_FLUSH_BYTES) && Date.now() >= this.backoffUntil)
            void this.flush();
    }
    /** Synchronous best-effort delivery while the page is hidden or unloading. Unsent events are kept for the next page. */
    flushOnUnload() {
        var _a, _b, _c;
        var _d;
        while (this.queue.length || this.frames.length) {
            const vid = (_d = (_a = this.queue[0]) === null || _a === void 0 ? void 0 : _a.vid) !== null && _d !== void 0 ? _d : this.lastVid;
            const events = [];
            let size = 200;
            while (this.queue.length && events.length < MAX_BATCH && this.queue[0].vid === vid) {
                const s = JSON.stringify(this.queue[0].e).length + 1;
                if (size + s > BEACON_LIMIT && events.length)
                    break;
                events.push(this.queue.shift());
                size += s;
            }
            const frames = [];
            const sid = (_b = this.frames[0]) === null || _b === void 0 ? void 0 : _b.sid;
            for (let i = 0; i < this.frames.length;) {
                const f = this.frames[i];
                if (f.sid !== sid || size + f.bytes.byteLength > BEACON_LIMIT) {
                    i++;
                    continue;
                }
                frames.push(f);
                size += f.bytes.byteLength;
                this.frameBytes -= f.bytes.byteLength;
                this.frames.splice(i, 1);
            }
            if (!events.length && !frames.length) {
                // Only frames too large for a beacon remain; the next page starts with a fresh snapshot anyway.
                this.frames = [];
                this.frameBytes = 0;
                break;
            }
            const body = new Blob([this.head(vid, events.map((q) => q.e), (_c = frames[0]) === null || _c === void 0 ? void 0 : _c.sid), ...frames.map((f) => f.bytes)], { type: "text/plain" });
            let ok = false;
            try {
                ok = typeof navigator.sendBeacon === "function" && navigator.sendBeacon(this.url, body);
            }
            catch (_e) {
                ok = false;
            }
            if (!ok) {
                this.queue.unshift(...events);
                break;
            }
        }
        if (this.queue.length)
            this.store.set("q", JSON.stringify(this.queue.slice(-MAX_PERSISTED)));
    }
    get pending() {
        return this.queue.length;
    }
}
exports.Transport = Transport;
