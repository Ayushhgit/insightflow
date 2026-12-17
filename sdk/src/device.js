"use strict";
/**
 * Device details sent with each upload: screen, hardware, locale and network hints the browser exposes without a
 * permission prompt. Collected once per page load; the high-entropy client hints (device model, OS version, full
 * browser version) arrive asynchronously in Chromium browsers and are merged in when ready.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.collectDevice = collectDevice;
exports.collectHints = collectHints;
function gpu() {
    var _a;
    var _b, _c;
    try {
        const canvas = document.createElement("canvas");
        const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"));
        if (!gl)
            return {};
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const renderer = String((_b = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) !== null && _b !== void 0 ? _b : "");
        const vendor = String((_c = gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR)) !== null && _c !== void 0 ? _c : "");
        (_a = gl.getExtension("WEBGL_lose_context")) === null || _a === void 0 ? void 0 : _a.loseContext();
        return { gpu: renderer.slice(0, 160) || undefined, gv: vendor.slice(0, 80) || undefined };
    }
    catch (_d) {
        return {};
    }
}
const media = (q) => {
    try {
        return window.matchMedia(q).matches;
    }
    catch (_a) {
        return false;
    }
};
/** Synchronous part. With `withGpu`, also probes WebGL (one context, released right away): run that when idle. */
function collectDevice(withGpu) {
    var _a, _b, _c, _d, _e;
    const n = navigator;
    const s = window.screen;
    const d = {
        sc: s ? `${s.width}x${s.height}` : undefined,
        vp: `${window.innerWidth}x${window.innerHeight}`,
        dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
        cd: (s === null || s === void 0 ? void 0 : s.colorDepth) || undefined,
        cpu: n.hardwareConcurrency || undefined,
        mem: n.deviceMemory || undefined,
        tp: typeof n.maxTouchPoints === "number" ? n.maxTouchPoints : undefined,
        ln: n.language || undefined,
        lns: ((_a = n.languages) === null || _a === void 0 ? void 0 : _a.length) ? n.languages.slice(0, 6).join(",") : undefined,
        cs: media("(prefers-color-scheme: dark)") ? "dark" : "light",
        rm: media("(prefers-reduced-motion: reduce)") ? 1 : undefined,
        net: (_b = n.connection) === null || _b === void 0 ? void 0 : _b.effectiveType,
        dl: (_c = n.connection) === null || _c === void 0 ? void 0 : _c.downlink,
        rtt: (_d = n.connection) === null || _d === void 0 ? void 0 : _d.rtt,
        sd: ((_e = n.connection) === null || _e === void 0 ? void 0 : _e.saveData) ? 1 : undefined,
        ck: n.cookieEnabled ? 1 : 0,
        ...(withGpu ? gpu() : {}),
    };
    try {
        d.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    }
    catch (_f) {
        /* old browser */
    }
    return d;
}
/** Chromium client hints: phone model, OS version, architecture, full browser version. Resolves {} elsewhere. */
async function collectHints() {
    var _a, _b;
    const ua = navigator.userAgentData;
    if (!(ua === null || ua === void 0 ? void 0 : ua.getHighEntropyValues))
        return {};
    try {
        const h = await ua.getHighEntropyValues(["model", "platformVersion", "architecture", "bitness", "fullVersionList"]);
        const list = (_a = h.fullVersionList) !== null && _a !== void 0 ? _a : [];
        const brand = (_b = list.find((b) => !/not.?a.?brand|chromium/i.test(b.brand))) !== null && _b !== void 0 ? _b : list.find((b) => /chromium/i.test(b.brand));
        const arch = [h.architecture, h.bitness ? `${h.bitness}-bit` : ""].filter(Boolean).join(" ");
        return {
            mdl: typeof h.model === "string" && h.model ? h.model.slice(0, 80) : undefined,
            osv: typeof h.platformVersion === "string" && h.platformVersion ? h.platformVersion.slice(0, 40) : undefined,
            arch: arch ? String(arch).slice(0, 40) : undefined,
            bv: brand ? `${brand.brand} ${brand.version}`.slice(0, 80) : undefined,
        };
    }
    catch (_c) {
        return {};
    }
}
