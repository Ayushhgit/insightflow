import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addressOf, hidePaths, pagePath, pageUrl, setUpPage } from "../src/page";

const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 ";
const ELECTRON = WIN + "Electron/38.1.0 Safari/537.36";

/** A page at some address, in some browser. */
function at(url: string, ua = WIN + "Safari/537.36", globals: Record<string, unknown> = {}) {
  const u = new URL(url);
  vi.stubGlobal("location", { href: url, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash, origin: u.origin });
  vi.stubGlobal("navigator", { userAgent: ua, maxTouchPoints: 0 });
  for (const k in globals) vi.stubGlobal(k, globals[k]);
}

beforeEach(() => setUpPage(undefined, "0.2.0"));
afterEach(() => vi.unstubAllGlobals());

describe("websites", () => {
  it("are reported by address, also when opened inside somebody's desktop app", () => {
    for (const [ua, globals] of [[undefined, {}], [ELECTRON, {}], [undefined, { __TAURI_INTERNALS__: {} }]] as const) {
      at("https://shop.example.com/cart?token=abc#x", ua, globals);
      expect(setUpPage(undefined, "0.2.0")).toBeNull();
      expect(pageUrl()).toBe("https://shop.example.com/cart?token=%5Bredacted%5D#x");
      expect(addressOf(pagePath())).toBe("https://shop.example.com/cart");
      expect(hidePaths("open /home/jane/x.js")).toBe("open /home/jane/x.js");
    }
    vi.unstubAllGlobals();
    at("http://localhost:5173/cart");
    expect(setUpPage(undefined, "0.2.0")).toBeNull();
  });
});

describe("apps", () => {
  it("recognises the shells by addresses no website has", () => {
    const cases: [string, string, Record<string, unknown>, object][] = [
      ["file:///C:/Users/jane/app/index.html", ELECTRON, {}, { pl: "windows", fw: "electron" }],
      ["tauri://localhost/", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", { __TAURI_INTERNALS__: {} }, { pl: "macos", fw: "tauri" }],
      ["http://tauri.localhost/", WIN, { __TAURI_INTERNALS__: {} }, { pl: "windows", fw: "tauri" }],
      ["https://localhost/", "Mozilla/5.0 (Linux; Android 15; Pixel 8)", { Capacitor: { isNativePlatform: () => true, getPlatform: () => "android" } }, { pl: "android", fw: "capacitor" }],
      ["capacitor://localhost/", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)", { Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios" } }, { pl: "ios", fw: "capacitor" }],
      ["https://localhost/", "Mozilla/5.0 (Linux; Android 15)", { cordova: { platformId: "android" } }, { pl: "android", fw: "cordova" }],
    ];
    for (const [url, ua, globals, expected] of cases) {
      at(url, ua, globals);
      expect(setUpPage(undefined, "0.2.0"), url).toMatchObject({ ...expected, sdk: "0.2.0" });
      vi.unstubAllGlobals();
    }
  });

  it("takes the app's own word", () => {
    at("https://app.example.com/", ELECTRON);
    expect(setUpPage({ id: "com.Example.Notes", version: "3.1.0", build: "310", platform: "win32" }, "0.2.0")).toEqual({ pl: "windows", id: "com.example.notes", v: "3.1.0", b: "310", fw: "electron", sdk: "0.2.0" });
  });

  it("names screens by route or file, never by folder", () => {
    const seen: string[] = [];
    for (const url of [
      "file:///C:/Users/Jane%20Doe/AppData/Local/notes/resources/app.asar/dist/index.html",
      "file:///C:/Users/Jane%20Doe/notes/index.html#/notes/today?q=secret",
      "file:///home/jane/notes/settings.html",
      "app://bundle/library/albums",
    ]) {
      at(url, ELECTRON);
      setUpPage({ id: "com.example.notes" }, "0.2.0");
      seen.push(pageUrl());
    }
    expect(seen).toEqual(["app://com.example.notes/", "app://com.example.notes/notes/today", "app://com.example.notes/settings", "app://com.example.notes/library/albums"]);
    expect(seen.join()).not.toMatch(/jane|secret/i);
  });

  it("removes folders from error texts", () => {
    at("file:///C:/app/index.html", ELECTRON);
    setUpPage(undefined, "0.2.0");
    expect(hidePaths("at f (file:///C:/Users/Jane Doe/AppData/app.asar/dist/index.js:12:5)")).toBe("at f (index.js:12:5)");
    expect(hidePaths("ENOENT: open 'C:\\Users\\Jane Doe\\x.txt'")).toBe("ENOENT: open 'x.txt'");
    expect(hidePaths("g@/Users/jane/app/main.js:1:2")).toBe("g@main.js:1:2");
    expect(hidePaths("failed to load https://cdn.example.com/data/x.js")).toBe("failed to load https://cdn.example.com/data/x.js");
    expect(hidePaths("TypeError: a is undefined")).toBe("TypeError: a is undefined");
  });
});
