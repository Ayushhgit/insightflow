"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setUpPage = setUpPage;
exports.pagePath = pagePath;
exports.pageUrl = pageUrl;
exports.hidePaths = hidePaths;
exports.addressOf = addressOf;
/**
 * What the current page is called. On a website that is its address. Inside an app (Electron, Tauri, Capacitor, Cordova)
 * the address is an internal one, often a file path with the user's name in it, so the page is reported as an app screen:
 * "app://com.example.app/settings" (docs/app-protocol.md).
 */
const dom_1 = require("./dom");
function platformOf(ua) {
    if (/android/i.test(ua))
        return "android";
    // iPads call themselves Macs; a Mac has no touch screen.
    if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1))
        return "ios";
    if (/windows/i.test(ua))
        return "windows";
    if (/mac os x|macintosh/i.test(ua))
        return "macos";
    return "linux";
}
/** The shell around the page, or null on a website. */
function detectShell(ua) {
    var _a, _b, _c, _d;
    const w = window;
    if ((_b = (_a = w.Capacitor) === null || _a === void 0 ? void 0 : _a.isNativePlatform) === null || _b === void 0 ? void 0 : _b.call(_a))
        return { fw: "capacitor", pl: (_d = (_c = w.Capacitor).getPlatform) === null || _d === void 0 ? void 0 : _d.call(_c) };
    if (w.cordova)
        return { fw: "cordova", pl: w.cordova.platformId };
    const tauri = w.__TAURI_INTERNALS__ !== undefined || w.__TAURI__ !== undefined;
    const electron = /\belectron\//i.test(ua);
    if (/^https?:$/.test(location.protocol)) {
        // A website can be opened inside someone else's Electron or Tauri app. Only an address that cannot be a website's
        // makes it the app itself; other apps say so with the `app` option.
        return tauri && /(^|\.)localhost$/.test(location.hostname) ? { fw: "tauri" } : null;
    }
    if (tauri)
        return { fw: "tauri" };
    return { fw: electron ? "electron" : w.nw ? "nwjs" : "webview" };
}
let app = null;
/** Decides once, at start, whether this page is a website or an app. */
function setUpPage(options, version) {
    const ua = navigator.userAgent;
    const shell = detectShell(ua);
    if (!shell && !options)
        return (app = null);
    const pl = ((options === null || options === void 0 ? void 0 : options.platform) || (shell === null || shell === void 0 ? void 0 : shell.pl) || platformOf(ua)).toLowerCase();
    app = {
        pl: pl === "win32" ? "windows" : pl === "darwin" ? "macos" : pl,
        id: ((options === null || options === void 0 ? void 0 : options.id) || "app").toLowerCase(),
        v: options === null || options === void 0 ? void 0 : options.version,
        b: options === null || options === void 0 ? void 0 : options.build,
        fw: ((options === null || options === void 0 ? void 0 : options.framework) || (shell === null || shell === void 0 ? void 0 : shell.fw) || (/\belectron\//i.test(ua) ? "electron" : "webview")).toLowerCase(),
        sdk: version,
    };
    return app;
}
/** Path of the current page: the router's when it keeps the route in the hash, never a folder on the user's computer. */
function pagePath() {
    if (!app)
        return location.pathname;
    if (/^#!?\//.test(location.hash))
        return location.hash.replace(/^#!?/, "").split("?")[0];
    if (location.protocol !== "file:")
        return location.pathname.replace(/\/index\.html?$/i, "/");
    const file = location.pathname.split("/").pop() || "";
    return "/" + file.replace(/\.html?$/i, "").replace(/^index$/i, "");
}
/** Address reported with every event. */
function pageUrl() {
    if (!app)
        return (0, dom_1.redactUrl)(location.href);
    const utm = location.search
        .slice(1)
        .split("&")
        .filter((p) => /^utm_[a-z]+=./i.test(p))
        .join("&");
    return `app://${app.id}${pagePath()}${utm ? `?${utm}` : ""}`;
}
// No lookbehind: Safari before 16.4 cannot even parse it. Spaces are part of a path, because user names contain them.
const FILE_PATH = /(^|[\s'"(@=])(?:file:\/\/\/?(?:[a-z]:[\\/])?|[a-z]:[\\/]|\/(?:Users|home|root|var|private|data|opt|Applications)\/)(?:[^\n'"()<>|:*?]*[\\/])?/gi;
/**
 * Text that may contain file paths (error messages, stacks, sources): inside an app only the file names are kept, because
 * the folders tell the user's name.
 */
function hidePaths(text) {
    return app ? text.replace(FILE_PATH, "$1") : text;
}
/** Address of a page without parameters, as the replay stores it and as the referrer of the next page. */
function addressOf(path) {
    return app ? `app://${app.id}${path}` : location.origin + path;
}
