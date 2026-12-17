/**
 * What the current page is called. On a website that is its address. Inside an app (Electron, Tauri, Capacitor, Cordova)
 * the address is an internal one, often a file path with the user's name in it, so the page is reported as an app screen:
 * "app://com.example.app/settings" (docs/app-protocol.md).
 */
import { redactUrl } from "./dom";

export interface AppOptions {
  /** Your app's id, e.g. "com.example.app". */
  id?: string;
  version?: string;
  build?: string;
  /** windows, macos, linux, android or ios. Detected when left out. */
  platform?: string;
  /** electron, tauri, capacitor, cordova… Detected when left out. */
  framework?: string;
  /**
   * When the app's process started, in milliseconds since 1970 (Electron: `process.getCreationTime()` in the preload
   * script). The start time then counts from there; without it, from the moment the window began to load.
   */
  startedAt?: number;
}

/** The app as the upload describes it. */
export interface AppInfo {
  pl: string;
  id: string;
  v?: string;
  b?: string;
  fw: string;
  sdk: string;
}

interface Shells {
  Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  cordova?: { platformId?: string };
  __TAURI_INTERNALS__?: unknown;
  __TAURI__?: unknown;
  nw?: unknown;
}

function platformOf(ua: string): string {
  if (/android/i.test(ua)) return "android";
  // iPads call themselves Macs; a Mac has no touch screen.
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/windows/i.test(ua)) return "windows";
  if (/mac os x|macintosh/i.test(ua)) return "macos";
  return "linux";
}

/** The shell around the page, or null on a website. */
function detectShell(ua: string): { fw: string; pl?: string } | null {
  const w = window as unknown as Shells;
  if (w.Capacitor?.isNativePlatform?.()) return { fw: "capacitor", pl: w.Capacitor.getPlatform?.() };
  if (w.cordova) return { fw: "cordova", pl: w.cordova.platformId };
  const tauri = w.__TAURI_INTERNALS__ !== undefined || w.__TAURI__ !== undefined;
  const electron = /\belectron\//i.test(ua);
  if (/^https?:$/.test(location.protocol)) {
    // A website can be opened inside someone else's Electron or Tauri app. Only an address that cannot be a website's
    // makes it the app itself; other apps say so with the `app` option.
    return tauri && /(^|\.)localhost$/.test(location.hostname) ? { fw: "tauri" } : null;
  }
  if (tauri) return { fw: "tauri" };
  return { fw: electron ? "electron" : w.nw ? "nwjs" : "webview" };
}

const FIRST_PAINT = "first-contentful-paint";
/** A window that has not been painted by now is hidden, and how long it took says nothing about the app. */
const PAINT_WAIT_MS = 10_000;

/** Calls back with the time from opening the window to its first paint, or with nothing when that is not known. */
export function firstPaint(then: (ms?: number) => void): void {
  const known = performance.getEntriesByName?.(FIRST_PAINT)[0];
  if (known) return then(known.startTime);
  if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes?.includes("paint")) return then();
  let waiting = true;
  const done = (ms?: number) => {
    if (!waiting) return;
    waiting = false;
    observer.disconnect();
    then(ms);
  };
  const observer = new PerformanceObserver((list) => {
    const paint = list.getEntriesByName(FIRST_PAINT)[0];
    if (paint) done(paint.startTime);
  });
  observer.observe({ type: "paint", buffered: true });
  setTimeout(done, PAINT_WAIT_MS);
}

let app: AppInfo | null = null;

/** Decides once, at start, whether this page is a website or an app. */
export function setUpPage(options: AppOptions | undefined, version: string): AppInfo | null {
  const ua = navigator.userAgent;
  const shell = detectShell(ua);
  if (!shell && !options) return (app = null);
  const pl = (options?.platform || shell?.pl || platformOf(ua)).toLowerCase();
  app = {
    pl: pl === "win32" ? "windows" : pl === "darwin" ? "macos" : pl,
    id: (options?.id || "app").toLowerCase(),
    v: options?.version,
    b: options?.build,
    fw: (options?.framework || shell?.fw || (/\belectron\//i.test(ua) ? "electron" : "webview")).toLowerCase(),
    sdk: version,
  };
  return app;
}

/** Path of the current page: the router's when it keeps the route in the hash, never a folder on the user's computer. */
export function pagePath(): string {
  if (!app) return location.pathname;
  if (/^#!?\//.test(location.hash)) return location.hash.replace(/^#!?/, "").split("?")[0];
  if (location.protocol !== "file:") return location.pathname.replace(/\/index\.html?$/i, "/");
  const file = location.pathname.split("/").pop() || "";
  return "/" + file.replace(/\.html?$/i, "").replace(/^index$/i, "");
}

/** Address reported with every event. */
export function pageUrl(): string {
  if (!app) return redactUrl(location.href);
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
export function hidePaths(text: string): string {
  return app ? text.replace(FILE_PATH, "$1") : text;
}

/** Address of a page without parameters, as the replay stores it and as the referrer of the next page. */
export function addressOf(path: string): string {
  return app ? `app://${app.id}${path}` : location.origin + path;
}
