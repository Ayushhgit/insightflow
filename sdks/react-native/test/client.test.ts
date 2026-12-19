/** The whole SDK from launch to background, against a stand-in device and a stand-in server that records uploads. */
import { createContext, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFrames } from "../../../sdk/src/replay/frames";
import { Client } from "../src/client";
import { nativeTag, type Fiber } from "../src/fiber";
import type { InsightFlowOptions } from "../src/config";
import type { WireEvent } from "../src/uploader";
import { device } from "./react-native";
import { host, Screen } from "./tree";

const MIN = 60_000;
const T0 = 1_765_432_100_000;

interface Upload {
  head: { k: string; v?: string; fs?: number; a?: Record<string, unknown>; d?: Record<string, unknown>; rs?: string; e: WireEvent[] };
  tail: Uint8Array;
}

let uploads: Upload[];
let settings: Record<string, unknown>;
let online: boolean;
let status: number;
const disk = new Map<string, string>();
const storage = { getItem: async (k: string) => disk.get(k) ?? null, setItem: async (k: string, v: string) => void disk.set(k, v) };

const events = () => uploads.flatMap((u) => u.head.e);
const names = () => events().map((e) => e.n);
const screenOf = (e: WireEvent) => decodeURIComponent(e.url.replace(/^app:\/\/[^/]*\//, "").split("?")[0]);

/** Lets timers and promises run for `ms`. */
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function launch(o: Partial<InsightFlowOptions> = {}): Promise<Client> {
  const c = new Client();
  c.start({ projectId: "if_key", apiHost: "https://if.test/", app: { id: "com.example.shop", version: "2.4.1", build: "241" }, storage, ...o });
  c.laidOut();
  await run(200);
  return c;
}

/** The process ends without warning; the next one starts with what is on the disk. */
function kill(): void {
  vi.clearAllTimers();
  device.reset();
}

class FakeNavigation {
  route: { name: string; key: string; params?: Record<string, unknown> } = { name: "Home", key: "home-1" };
  private listener: (() => void) | null = null;
  getCurrentRoute = () => this.route;
  getRootState = () => ({ index: 0, routeNames: ["Home", "Product"], routes: [this.route] });
  addListener = (_t: string, f: () => void) => {
    this.listener = f;
    return () => {};
  };
  go(name: string, params?: Record<string, unknown>) {
    this.route = { name, key: `${name}-1`, params };
    this.listener?.();
  }
}

/**
 * An app with navigation around it, attached the way wrap() does it. The outermost view is React Native's own container,
 * which Android leaves out on the old architecture (the one this stand-in plays): it has no position.
 */
function mount(c: Client, nav: FakeNavigation, text = "Filter coffee"): Screen {
  const Ref = createContext<unknown>(undefined);
  const s = new Screen(
    createElement(
      Ref.Provider,
      { value: nav },
      host(
        "RCTView",
        null,
        { pointerEvents: "box-none" },
        host("RCTView", [0, 0, 412, 915], null, host("RCTView", [20, 100, 300, 50], { testID: "buy", onClick: () => {} }, host("RCTText", [30, 110, 100, 20], null, text))),
      ),
    ),
  );
  c.attach({ _reactInternals: s.root.child as Fiber });
  return s;
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  device.reset();
  disk.clear();
  uploads = [];
  settings = {};
  online = true;
  status = 200;
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 16));
  vi.stubGlobal("fetch", async (_url: string, init: { body: string | Uint8Array }) => {
    if (!online) throw new TypeError("Network request failed");
    const bytes = typeof init.body === "string" ? new TextEncoder().encode(init.body) : init.body;
    const nl = bytes.indexOf(10);
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(0, nl)));
    if (status === 200) uploads.push({ head, tail: bytes.slice(nl + 1) });
    return new Response(JSON.stringify({ ok: 1, config: settings }), { status });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a visit", () => {
  it("asks for the settings before it says anything about the visitor", async () => {
    await launch();
    expect(uploads[0].head).toEqual({ k: "if_key", t: T0, e: [] });
    expect(uploads[1].head).toMatchObject({ a: { pl: "android", id: "com.example.shop", v: "2.4.1", b: "241", fw: "react-native" }, d: { mf: "Google", mdl: "Pixel 8", osv: "15", api: 35, ff: "phone", sc: "412x915", vn: 1 } });
    expect(uploads[1].head.e[0]).toMatchObject({ n: "$app_open", nv: 1, pr: { cold: true } });
  });

  it("follows the app's navigation, with the time spent on each screen", async () => {
    const nav = new FakeNavigation();
    const c = await launch();
    mount(c, nav);
    await run(2000);
    nav.go("Product", { id: 7 });
    nav.go("Product", { id: 7 }); // the same screen again is not a new view
    await run(3000);
    nav.go("Product", { id: 8 });
    await run(1000);
    device.background();
    await run(100);
    const views = events().filter((e) => e.n === "$pageview");
    expect(views.map(screenOf)).toEqual(["Home", "Product", "Product"]);
    expect(JSON.stringify(views)).not.toContain('"id"'); // route parameters are not sent
    const left = events().filter((e) => e.n === "$pageleave").map((e) => e.pr!.duration_ms as number);
    expect(left[0]).toBeGreaterThanOrEqual(2000);
    expect(left[1]).toBe(3000);
    expect(names().slice(-2)).toEqual(["$engagement", "$app_background"]);
  });

  it("does not count time in the background, and continues the visit after a short break", async () => {
    const c = await launch();
    c.screen("Home");
    await run(5000);
    device.background();
    await run(10 * MIN);
    device.foreground();
    await run(4000);
    device.background();
    await run(100);
    const active = events().reduce((n, e) => n + (e.n === "$engagement" || e.n === "$pageleave" ? (e.pr!.engaged_ms as number) : 0), 0);
    expect(active).toBeGreaterThan(8500);
    expect(active).toBeLessThan(9500);
    expect(new Set(events().map((e) => e.s)).size).toBe(1);
    expect(events().filter((e) => e.n === "$app_open").map((e) => e.pr!.cold)).toEqual([true, false]);
    expect(events().filter((e) => e.n === "$pageview")).toHaveLength(1);
  });

  it("starts a new visit after half an hour, on the screen that is open", async () => {
    const c = await launch();
    c.screen("Cart");
    await run(1000);
    device.background();
    await run(31 * MIN);
    device.foreground();
    await run(100);
    const [first, second] = [...new Set(events().map((e) => e.s))];
    expect(events().filter((e) => e.s === second).slice(0, 2).map((e) => [e.n, screenOf(e)])).toEqual([
      ["$app_open", "Cart"],
      ["$pageview", "Cart"],
    ]);
    expect(parseInt(second.split("-")[0], 36) - parseInt(first.split("-")[0], 36)).toBeGreaterThan(31 * MIN);
    expect(uploads[uploads.length - 1].head.d!.vn).toBe(2);
    expect(events().at(-1)!.nv).toBeUndefined();
  });

  it("keeps calls made before it was ready, in order and in the same visit", async () => {
    const c = new Client();
    c.start({ projectId: "if_key", apiHost: "https://if.test", storage });
    c.screen("Welcome");
    c.track("signup_started", { plan: "pro" });
    c.identify(42);
    c.laidOut();
    await run(500);
    expect(names()).toEqual(["$app_open", "$pageview", "signup_started", "$identify"]);
    expect(new Set(events().map((e) => e.s)).size).toBe(1);
    expect(events().at(-1)!.i).toBe("42");
  });

  it("begins the visit with the first screen, not when the SDK is ready", async () => {
    const c = new Client();
    c.start({ projectId: "if_key", apiHost: "https://if.test", storage });
    await run(300);
    c.screen("Welcome");
    await run(1500);
    c.laidOut();
    await run(500);
    const [open, view] = events();
    expect([open.n, view.n]).toEqual(["$app_open", "$pageview"]);
    expect([open.t, view.t, parseInt(open.s.split("-")[0], 36)]).toEqual([T0 + 300, T0 + 300, T0 + 300]);
    expect(open.pr!.cold).toBe(true);
  });

  it("calls the app one screen when nothing names screens, and counts all the time it was open", async () => {
    await launch();
    await run(6000);
    device.background();
    await run(100);
    const [open, view] = events();
    expect([view.n, screenOf(view), view.t]).toEqual(["$pageview", "Main", open.t]);
    expect(events().reduce((n, e) => n + (e.n === "$engagement" ? (e.pr!.engaged_ms as number) : 0), 0)).toBeGreaterThan(5900);
  });

  it("puts a campaign link on the first screen only, without its secrets", async () => {
    device.initialUrl = "https://shop.example.com/offer?utm_source=diwali&token=SECRET#x";
    const c = await launch();
    c.screen("Offer");
    c.screen("Home");
    await run(16_000);
    expect(events()[0].pr).toMatchObject({ link: "https://shop.example.com/offer?utm_source=diwali" });
    expect(events().filter((e) => e.n === "$pageview").map((e) => e.url)).toEqual(["app://com.example.shop/Offer?utm_source=diwali", "app://com.example.shop/Home"]);
    expect(JSON.stringify(uploads)).not.toContain("SECRET");
  });
});

describe("across restarts", () => {
  it("is the same visitor, in the same visit", async () => {
    const a = await launch();
    a.screen("Home");
    a.identify("user-42");
    await run(4000);
    const before = [a.visitorId, a.sessionId];
    kill();
    await run(2 * MIN);
    const b = await launch();
    b.screen("Home");
    await run(100);
    expect([b.visitorId, b.sessionId]).toEqual(before);
    expect(events().filter((e) => e.n === "$app_open").map((e) => e.pr!.cold)).toEqual([true, true]);
    expect(uploads.filter((u) => !u.head.v), "settings are cached").toHaveLength(1);
  });

  it("delivers what could not be sent", async () => {
    const a = await launch();
    online = false;
    a.track("checkout_started", { total: 180 });
    await run(5000);
    kill();
    online = true;
    await launch();
    expect(events().find((e) => e.n === "checkout_started")?.pr).toEqual({ total: 180 });
  });

  it("numbers replay frames on, so none are taken for repeats", async () => {
    const nav = new FakeNavigation();
    const record = async () => {
      const c = await launch();
      mount(c, nav);
      await run(16_000);
      c.setConsent(true);
      return c;
    };
    await record();
    kill();
    await run(MIN);
    await record();
    const frames = (await Promise.all(uploads.filter((u) => u.tail.byteLength).map((u) => decodeFrames(u.tail)))).flat();
    const indexes = frames.map((f) => f.index);
    expect(indexes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(indexes).size).toBe(indexes.length);
    expect(Math.max(...indexes)).toBeGreaterThanOrEqual(100);
  });
});

describe("taps and pictures", () => {
  it("reports what was tapped and where, and records the screen", async () => {
    const nav = new FakeNavigation();
    const c = await launch();
    const s = mount(c, nav);
    await run(1000);
    const target = nativeTag(s.byId("buy"))!;
    const touch = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y, touches: [{}], target } });
    for (let i = 0; i < 4; i++) {
      c.touchHandlers.onTouchStartCapture(touch(170, 125));
      await run(60);
      c.touchHandlers.onTouchEndCapture(touch(171, 126));
      await run(100);
    }
    await run(16_000);
    const taps = events().filter((e) => e.n === "$click");
    expect(taps).toHaveLength(4);
    expect(taps[0].pr).toMatchObject({ x: 170, y: 125, selector: "#buy", text: "Filter coffee" });
    expect(events().filter((e) => e.n === "$rageclick").map((e) => e.pr!.clicks)).toEqual([4]);
    const replay = (await Promise.all(uploads.filter((u) => u.tail.byteLength).map((u) => decodeFrames(u.tail)))).flat().flatMap((f) => f.events);
    expect(uploads.find((u) => u.tail.byteLength)!.head.rs).toBe(c.sessionId);
    expect(replay.slice(0, 2).map((e) => e.type)).toEqual([1, 2]);
    expect((replay[0].data as { href: string }).href).toBe("app://com.example.shop/Home");
    expect(replay.filter((e) => e.type === 5)).toHaveLength(4);
  });

  it("records nothing when the project says so", async () => {
    settings = { replay_enabled: false, capture_clicks: false };
    const c = await launch();
    const s = mount(c, new FakeNavigation());
    await run(1000);
    const e = { nativeEvent: { pageX: 170, pageY: 125, touches: [{}], target: nativeTag(s.byId("buy")) } };
    c.touchHandlers.onTouchStartCapture(e);
    c.touchHandlers.onTouchEndCapture(e);
    await run(16_000);
    expect(names()).not.toContain("$click");
    expect(uploads.every((u) => u.tail.byteLength === 0)).toBe(true);
  });
});

describe("errors", () => {
  type Handler = (e: unknown, fatal?: boolean) => void;
  const install = () => {
    let handler: Handler;
    const original = vi.fn();
    handler = original;
    vi.stubGlobal("ErrorUtils", { getGlobalHandler: () => handler, setGlobalHandler: (h: Handler) => (handler = h) });
    return { original, raise: (e: unknown, fatal: boolean) => handler(e, fatal) };
  };

  it("saves a crash before the app goes down, and reports it with the next launch", async () => {
    const g = install();
    const c = await launch();
    c.screen("Cart");
    await run(1000);
    online = false;
    g.raise(new Error("Cart total is not a number"), true);
    expect(g.original).not.toHaveBeenCalled(); // first the report has to be on the disk
    await run(50);
    expect(g.original).toHaveBeenCalledTimes(1);
    kill();
    online = true;
    await launch();
    const crash = events().find((e) => e.n === "$exception")!;
    expect(crash.pr).toMatchObject({ message: "Error: Cart total is not a number", fatal: true });
    expect(screenOf(crash)).toBe("Cart");
  });

  it.each([
    ["a little later, in the same visit", 2 * MIN, 1],
    ["the next day, as a visit of its own", 24 * 60 * MIN, 2],
  ])("reports a crash at launch %s", async (_when, pause, visits) => {
    const g = install();
    new Client().start({ projectId: "if_key", apiHost: "https://if.test", storage });
    g.raise(new Error("No such font"), true);
    await run(50);
    kill();
    await run(pause);
    const c = await launch();
    c.screen("Home");
    await c.flush();
    expect(events().map((e) => [e.n, e.pr?.cold ?? e.pr?.fatal])).toEqual([
      ["$app_open", true],
      ["$exception", true],
      ["$app_open", true],
      ["$pageview", undefined],
    ]);
    expect(events()[1].t).toBe(T0);
    expect(new Set(events().map((e) => e.s)).size).toBe(visits);
    expect(new Set(events().slice(0, 2).map((e) => e.s)).size).toBe(1);
  });

  it("reports caught errors, and repeats only a few times", async () => {
    const g = install();
    const c = await launch();
    c.captureError(new RangeError("too much"), { cart: 3 });
    for (let i = 0; i < 20; i++) g.raise(new Error("loop"), false);
    await run(16_000);
    const all = events().filter((e) => e.n === "$exception");
    expect(all[0].pr).toMatchObject({ message: "RangeError: too much", fatal: false, cart: 3 });
    expect(all).toHaveLength(6);
    expect(g.original).toHaveBeenCalledTimes(20);
  });
});

describe("consent", () => {
  it("stores and sends nothing until it is given", async () => {
    const c = await launch({ requireConsent: true });
    c.screen("Home");
    c.track("looked_around");
    await run(20_000);
    expect(uploads).toHaveLength(0);
    expect([...disk.keys()].filter((k) => !k.endsWith("probe"))).toEqual([]);
    c.setConsent(true);
    await run(500);
    expect(names()).toEqual(["$app_open", "$pageview", "looked_around"]);
  });

  it("keeps no crash on the device without it", async () => {
    let raise: (e: unknown, fatal?: boolean) => void = () => {};
    vi.stubGlobal("ErrorUtils", { getGlobalHandler: () => vi.fn(), setGlobalHandler: (h: typeof raise) => (raise = h) });
    await launch({ requireConsent: true });
    raise(new Error("No such font"), true);
    await run(2000);
    expect([...disk.keys()].filter((k) => !k.endsWith("probe"))).toEqual([]);
  });

  it("begins the visit when it is given, however long that took", async () => {
    const c = await launch({ requireConsent: true });
    c.screen("Home");
    await run(5 * MIN);
    c.setConsent(true);
    await run(500);
    expect(events().map((e) => [e.n, e.t - T0 >= 5 * MIN])).toEqual([["$app_open", true], ["$pageview", true]]);
    expect(new Set(events().map((e) => e.s)).size).toBe(1);
  });

  it("stops, forgets and stays off when it is refused", async () => {
    const c = await launch();
    c.track("before");
    await run(100);
    const sent = events().length;
    c.setConsent(false);
    c.track("after");
    await run(20_000);
    expect(events()).toHaveLength(sent);
    expect([...disk.values()].join()).not.toContain("visitor\":");
    expect(c.visitorId).toBeNull();
    kill();
    await launch();
    await run(20_000);
    expect(events()).toHaveLength(sent);
  });

  it("obeys the project's setting", async () => {
    settings = { require_consent: true };
    await launch();
    await run(20_000);
    expect(events()).toHaveLength(0);
  });
});

describe("limits", () => {
  it("stops for an unknown key", async () => {
    status = 404;
    const c = await launch();
    c.track("x");
    await run(60_000);
    expect(uploads).toHaveLength(0);
    expect(c.visitorId).toBeNull();
  });

  it("tracks the configured share of installs", async () => {
    settings = { sample_rate: 0 };
    const c = await launch();
    await run(20_000);
    expect(events()).toHaveLength(0);
    expect(c.visitorId).toBeNull();
  });

  it("lets the app change and drop events, and survives its mistakes", async () => {
    const c = await launch({
      beforeSend: (e) => {
        if (e.name === "secret") return null;
        if (e.name === "bad") throw new Error("oops");
        return { ...e, props: { ...e.props, env: "test" } };
      },
    });
    c.track("secret");
    c.track("bad");
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    c.track("cyclic", loop);
    c.track("big", { text: "x".repeat(20_000) });
    await run(16_000);
    expect(names()).not.toContain("secret");
    expect(names()).toContain("bad");
    expect(events().find((e) => e.n === "cyclic")!.pr).toEqual({ _unserializable: true, env: "test" });
    expect(events().find((e) => e.n === "big")!.pr).toEqual({ _truncated: true, env: "test" });
  });

  it("starts over for the next person after reset()", async () => {
    const c = await launch();
    c.screen("Account");
    c.identify("user-42");
    await run(1000);
    const before = [c.visitorId, c.sessionId];
    c.reset();
    await run(16_000);
    expect(c.visitorId).not.toBe(before[0]);
    const after = events().filter((e) => e.s === c.sessionId);
    expect(after.slice(0, 2).map((e) => e.n)).toEqual(["$app_open", "$pageview"]);
    expect(after.every((e) => e.i === undefined)).toBe(true);
    expect(uploads.filter((u) => u.head.v).map((u) => u.head.v)).toContain(c.visitorId);
  });
});
