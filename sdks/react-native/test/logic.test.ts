import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFrames } from "../../../sdk/src/replay/frames";
import { describeError } from "../src/errors";
import { Identity } from "../src/identity";
import { sessionIdAt, unit, uuid } from "../src/ids";
import { cleanLabel, cleanLink, maskText, maskWords } from "../src/privacy";
import { encodeFrame } from "../src/replay/frames";
import { currentScreen, screenUrl } from "../src/screens";
import { RageDetector, TouchTracker, type Tap } from "../src/taps";
import { Uploader, type WireEvent } from "../src/uploader";
import type { NavigationLike, NavState } from "../src/fiber";

const MIN = 60_000;
const T0 = 1_765_432_100_000;

describe("ids", () => {
  it("makes ids the server accepts, with the start time in the session id", () => {
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const id = sessionIdAt(T0);
    expect(id).toMatch(/^[A-Za-z0-9_.:-]{8,64}$/);
    expect(parseInt(id.split("-")[0], 36)).toBe(T0);
  });

  it("samples with the same hash as every other SDK", () => {
    // FNV-1a 32-bit test vectors, divided by 2^32 - 1.
    expect(unit("")).toBe(0x811c9dc5 / 0xffffffff);
    expect(unit("a")).toBe(0xe40c292c / 0xffffffff);
    expect(unit("foobar")).toBe(0xbf9cf968 / 0xffffffff);
  });
});

describe("privacy", () => {
  it("cleans labels", () => {
    expect(cleanLabel("  Pay\n  ₹180 ")).toBe("Pay ₹180");
    expect(cleanLabel("Signed in as jo@example.com")).toBe("Signed in as [email]");
    expect(cleanLabel("Order 12345678 of 12345")).toBe("Order [number] of 12345");
    expect(cleanLabel("x".repeat(100))).toHaveLength(60);
  });

  it("keeps only the harmless parts of a link", () => {
    expect(cleanLink("https://shop.example.com/p/42?utm_source=mail&token=abc&utm_medium=email#access_token=x")).toBe("https://shop.example.com/p/42?utm_source=mail&utm_medium=email");
    expect(cleanLink("myapp://reset/eyJhbGciOiJIUzI1NiJ9abcdef")).toBe("myapp://reset/[redacted]");
    expect(cleanLink("myapp://open")).toBe("myapp://open");
  });

  it("hides typed and masked text", () => {
    expect(maskText("SECRET123")).toBe("•••••••••");
    expect(maskWords("Loyalty card 4921 8830")).toBe("******* **** **** ****");
  });
});

describe("visits", () => {
  it("continues for 30 minutes and then starts anew", () => {
    const a = new Identity(null, 30 * MIN, T0);
    expect(a.touch(T0)).toBe(true);
    const first = a.sessionId;
    expect(a.touch(T0 + 29 * MIN)).toBe(false);
    expect(a.touch(T0 + 58 * MIN)).toBe(false);
    expect(a.sessionId).toBe(first);
    expect(a.touch(T0 + 58 * MIN + 30 * MIN)).toBe(true);
    expect(a.visits).toBe(2);
  });

  it("survives a restart, with the same visitor", () => {
    const a = new Identity(null, 30 * MIN, T0);
    a.touch(T0);
    a.identify("user-42");
    const b = new Identity(JSON.parse(JSON.stringify(a)), 30 * MIN, T0 + 5 * MIN);
    expect(b.touch(T0 + 5 * MIN)).toBe(false);
    expect([b.visitorId, b.sessionId, b.userId, b.firstSeen]).toEqual([a.visitorId, a.sessionId, "user-42", T0]);
  });

  it("ends after a day, and is not split by calls from just before it began", () => {
    const a = new Identity(null, 30 * MIN, T0);
    a.touch(T0);
    expect(a.touch(T0 - 800)).toBe(false);
    for (let t = T0; t < T0 + 24 * 60 * MIN; t += 20 * MIN) expect(a.touch(t)).toBe(false);
    expect(a.touch(T0 + 24 * 60 * MIN)).toBe(true);
  });

  it("forgets the person on reset", () => {
    const a = new Identity(null, 30 * MIN, T0);
    a.touch(T0);
    a.identify("user-42");
    const before = a.visitorId;
    a.reset(T0 + MIN);
    expect(a.touch(T0 + MIN)).toBe(true);
    expect(a.visitorId).not.toBe(before);
    expect(a.userId).toBeUndefined();
    expect(a.visits).toBe(1);
  });
});

describe("uploads", () => {
  type Call = { head: Record<string, unknown> & { e: WireEvent[] }; tail: Uint8Array };
  let calls: Call[];
  let answer: () => { status: number; body?: unknown };

  const event = (n: string, t = Date.now()): WireEvent => ({ u: uuid(), n, t, s: "session-1", url: "app://x/Home" });
  const make = () => new Uploader("https://if.test/i", "if_key", () => ({ tz: "Asia/Kolkata", a: { pl: "android" }, d: { mdl: "Pixel 8" } }), vi.fn(), () => {});

  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    calls = [];
    answer = () => ({ status: 200, body: { ok: 1 } });
    vi.stubGlobal("fetch", async (_url: string, init: { body: string | Uint8Array }) => {
      const bytes = typeof init.body === "string" ? new TextEncoder().encode(init.body) : init.body;
      const nl = bytes.indexOf(10);
      calls.push({ head: JSON.parse(new TextDecoder().decode(bytes.subarray(0, nl))), tail: bytes.slice(nl + 1) });
      const a = answer();
      return new Response(JSON.stringify(a.body ?? {}), { status: a.status });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends events in order with the app and device", async () => {
    const u = make();
    u.add("visitor-1", T0, event("$app_open"));
    u.add("visitor-1", T0, event("$pageview"));
    await u.flush();
    expect(calls).toHaveLength(1);
    expect(calls[0].head).toMatchObject({ k: "if_key", v: "visitor-1", fs: T0, t: T0, tz: "Asia/Kolkata", a: { pl: "android" }, d: { mdl: "Pixel 8" } });
    expect(calls[0].head.e.map((e) => e.n)).toEqual(["$app_open", "$pageview"]);
    expect(u.pending).toHaveLength(0);
  });

  it("keeps events while offline and backs off", async () => {
    const u = make();
    answer = () => ({ status: 503 });
    u.add("visitor-1", T0, event("a"));
    await u.flush();
    await u.flush(); // too early: nothing happens
    expect(calls).toHaveLength(1);
    expect(u.pending).toHaveLength(1);
    vi.advanceTimersByTime(2001);
    answer = () => ({ status: 200 });
    await u.flush();
    expect(calls).toHaveLength(2);
    expect(u.pending).toHaveLength(0);
  });

  it("sends each visitor's events separately", async () => {
    const u = make();
    u.add("visitor-1", T0, event("a"));
    u.add("visitor-2", T0 + 5, event("b"));
    await u.flush();
    expect(calls.map((c) => [c.head.v, c.head.fs, c.head.e.length])).toEqual([
      ["visitor-1", T0, 1],
      ["visitor-2", T0 + 5, 1],
    ]);
  });

  it("gives up pictures, not events, when an upload is too big", async () => {
    const u = make();
    u.add("visitor-1", T0, event("a"));
    u.addFrame("session-1", encodeFrame(0, [{ type: 1 }]));
    let n = 0;
    answer = () => ({ status: n++ ? 200 : 413 });
    await u.flush();
    expect(calls).toHaveLength(2);
    expect(calls[0].tail.byteLength).toBeGreaterThan(0);
    expect(calls[1].tail.byteLength).toBe(0);
    expect(calls[1].head.e).toHaveLength(1);
  });

  it("restores what an earlier run left, except what is too old", async () => {
    const u = make();
    u.restore([
      { v: "visitor-1", f: T0, e: event("old", T0 - 4 * 24 * 60 * MIN) },
      { v: "visitor-1", f: T0, e: event("recent", T0 - 60 * MIN) },
    ]);
    u.restore("garbage");
    await u.flush();
    expect(calls[0].head.e.map((e) => e.n)).toEqual(["recent"]);
  });

  it("holds at most 500 events and pauses for an hour when the quota is used up", async () => {
    const u = make();
    answer = () => ({ status: 200, body: { quota: 1 } });
    u.add("visitor-1", T0, event("a"));
    await u.flush();
    u.add("visitor-1", T0, event("b"));
    await u.flush();
    expect(calls).toHaveLength(1);
    for (let i = 0; i < 600; i++) u.add("visitor-1", T0, event(`e${i}`));
    expect(u.pending).toHaveLength(500);
    vi.advanceTimersByTime(61 * MIN);
    answer = () => ({ status: 200 });
    await u.flush();
    expect(calls.slice(1).reduce((s, c) => s + c.head.e.length, 0)).toBe(500);
  });

  it("writes frames the dashboard can read, compressed when that pays off", async () => {
    const small = [{ type: 5, timestamp: T0, data: { id: 5, x: 1, y: 2 } }];
    const big = [{ type: 3, timestamp: T0, data: { text: "₹ नमस्ते ".repeat(400) } }];
    const a = encodeFrame(0, small);
    const b = encodeFrame(7, big);
    expect(b.byteLength).toBeLessThan(1000);
    const joined = new Uint8Array([...a, ...b]);
    const frames = await decodeFrames(joined);
    expect(frames.map((f) => f.index)).toEqual([0, 7]);
    expect(frames.map((f) => f.events)).toEqual([small, big]);
  });
});

describe("taps", () => {
  it("tells taps from scrolls, long presses and two fingers", () => {
    const t = new TouchTracker<string>();
    t.start(100, 100, 1, "a", 0);
    expect(t.end(104, 103, 120)).toMatchObject({ x: 100, y: 100, target: "a" });
    t.start(100, 100, 1, "a", 0);
    t.move(100, 130);
    expect(t.end(100, 101, 120)).toBeNull();
    t.start(100, 100, 1, "a", 0);
    expect(t.end(100, 100, 700)).toBeNull();
    t.start(100, 100, 2, "a", 0);
    expect(t.end(100, 100, 100)).toBeNull();
  });

  it("recognises taps that a gesture library took over", () => {
    const t = new TouchTracker<string>();
    t.start(100, 100, 1, "a", 0);
    expect(t.cancel(101, 100, 90)).toMatchObject({ target: "a" });
    t.start(100, 100, 1, "a", 0);
    expect(t.cancel(100, 112, 90)).toBeNull(); // the start of a scroll
    t.start(100, 100, 1, "a", 0);
    expect(t.cancel(100, 100, 5)).toBeNull();
  });

  it("reports a burst once, when it is over", () => {
    vi.useFakeTimers();
    const seen: [Tap<string>, number][] = [];
    const r = new RageDetector<string>((t, n) => seen.push([t, n]));
    const tap = (at: number, x = 50): Tap<string> => ({ x, y: 50, at, target: "guide" });
    for (const at of [0, 200, 400, 600]) r.add(tap(at));
    expect(seen).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(seen).toHaveLength(1);
    expect(seen[0][1]).toBe(4);
    for (const at of [5000, 5200, 5400]) r.add(tap(at, at / 5)); // 40 px apart
    for (const at of [9000, 9900, 10_800]) r.add(tap(at)); // too slow
    vi.advanceTimersByTime(5000);
    expect(seen).toHaveLength(1);
    vi.useRealTimers();
  });
});

describe("screens", () => {
  const nav = (state: NavState): NavigationLike => {
    const leaf = (s: NavState): NavState["routes"][number] => {
      const r = s.routes[s.index ?? 0];
      return r.state ? leaf(r.state) : r;
    };
    return { getRootState: () => state, getCurrentRoute: () => leaf(state), addListener: () => () => {} };
  };

  it("uses the innermost route name of React Navigation", () => {
    const s: NavState = { index: 1, routeNames: ["Tabs", "Product"], routes: [{ name: "Tabs" }, { name: "Product", key: "p-1", params: { id: 7 } }] };
    expect(currentScreen(nav(s))).toMatchObject({ name: "Product", path: "Product", key: "p-1|id=7" });
  });

  it("uses file paths for Expo Router, without groups and data", () => {
    const deep: NavState = {
      index: 0,
      routeNames: ["__root"],
      routes: [{ name: "__root", state: { index: 1, routeNames: ["(tabs)", "product/[id]", "_sitemap", "+not-found"], routes: [{ name: "(tabs)" }, { name: "product/[id]", key: "x", params: { id: "8231" } }] } }],
    };
    expect(currentScreen(nav(deep))?.path).toBe("/product/[id]");
    const tabs: NavState = {
      index: 0,
      routeNames: ["(tabs)", "_sitemap"],
      routes: [{ name: "(tabs)", state: { index: 0, routes: [{ name: "index", key: "i" }] } }],
    };
    expect(currentScreen(nav(tabs))?.path).toBe("/");
  });

  it("knows where a navigator that has not rendered yet will go", () => {
    const s: NavState = { index: 0, routeNames: ["__root"], routes: [{ name: "__root", state: { index: 0, routes: [{ name: "(tabs)", key: "t", params: { screen: "search" } }] } }] };
    expect(currentScreen(nav(s))?.path).toBe("/search");
  });

  it("writes names as app URLs", () => {
    expect(screenUrl("com.example.shop", "Product details")).toBe("app://com.example.shop/Product%20details");
    expect(screenUrl("com.example.shop", "/product/[id]")).toBe("app://com.example.shop/product/%5Bid%5D");
    expect(screenUrl("com.example.shop", "/")).toBe("app://com.example.shop/");
  });
});

describe("errors", () => {
  it("finds the place in different stack formats", () => {
    const e = new TypeError("x is undefined");
    e.stack = "TypeError: x is undefined\n    at onPress (http://localhost:8081/src/Cart.tsx?platform=ios:41:12)\n    at b";
    expect(describeError(e, false)).toMatchObject({ message: "TypeError: x is undefined", source: "Cart.tsx:41:12", fatal: false });
    e.stack = "onPress@index.android.bundle:1:88123\nb@index.android.bundle:1:2";
    expect(describeError(e, true)).toMatchObject({ source: "index.android.bundle:1:88123", fatal: true });
    expect(describeError({ code: 7 }, false).message).toBe('Error: {"code":7}');
    expect(describeError(undefined, false).message).toBe("Error: undefined");
  });
});
