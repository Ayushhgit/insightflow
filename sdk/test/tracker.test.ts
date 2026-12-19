import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFrames, encodeFrame, encodeFrameSync } from "../src/replay/frames";
import { Tracker } from "../src/tracker";
import { Transport } from "../src/transport";
import { Store } from "../src/identity";

interface Upload {
  url: string;
  head: any;
  tail: Uint8Array;
}

async function parseBody(body: BodyInit | null | undefined): Promise<{ head: any; tail: Uint8Array }> {
  // jsdom's Blob is not the platform Blob, so read it through its own API.
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(await (body as Blob).arrayBuffer());
  const nl = bytes.indexOf(10);
  return { head: JSON.parse(new TextDecoder().decode(bytes.subarray(0, nl))), tail: bytes.subarray(nl + 1) };
}

function setup(remote: Record<string, unknown> = { replay_enabled: false }, status = 200) {
  const uploads: Upload[] = [];
  const hellos: Upload[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const { head, tail } = await parseBody(init?.body);
      (head.v ? uploads : hellos).push({ url, head, tail });
      if (status !== 200) return new Response(JSON.stringify({ detail: "Unknown project key" }), { status });
      return new Response(JSON.stringify({ ok: 1, accepted: head.e.length, config: remote }), { status: 200 });
    }),
  );
  const events = () => uploads.flatMap((u) => u.head.e);
  return { uploads, hellos, events };
}

const running: Tracker[] = [];

function tracker(): Tracker {
  const t = new Tracker();
  running.push(t);
  return t;
}

/** All tests share one window, so a tracker left running would report what later tests do. */
const stopAll = () => running.splice(0).forEach((t) => t.setConsent(false));

async function started(t: Tracker) {
  await vi.waitFor(() => expect(t.getSessionId()).toBeTruthy());
}

describe("Tracker", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.body.innerHTML = `<button id="buy">Buy now</button><form id="f"><input id="pw" type="password"></form>`;
  });
  afterEach(() => {
    stopAll();
    vi.unstubAllGlobals();
  });

  it("sends a pageview and custom events in the compact upload format", async () => {
    const { uploads, hellos, events } = setup();
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test" });
    await started(t);
    t.track("purchase_completed", { amount: 499 });
    t.identify("user-42");
    await t.flush();
    expect(hellos).toHaveLength(1); // first visit: settings fetched before anything about the visitor is sent
    expect(hellos[0].url).toBe("https://api.test/i");
    expect(uploads[0].url).toBe("https://api.test/i");
    expect(uploads[0].head).toMatchObject({ k: "if_test", v: t.getVisitorId() });
    expect(typeof uploads[0].head.fs).toBe("number");
    const evs = events();
    expect(evs.map((e) => e.n)).toEqual(expect.arrayContaining(["$pageview", "purchase_completed", "$identify"]));
    const p = evs.find((e) => e.n === "purchase_completed");
    expect(p.pr).toEqual({ amount: 499 });
    expect(p.s).toBe(t.getSessionId());
    expect(p.url).toBe("http://localhost:3000/");
    expect(evs.find((e) => e.n === "$identify").i).toBe("user-42");
    expect(evs.find((e) => e.n === "$pageview").nv).toBe(1);
    // Session ids start with the session start time in base 36.
    const start = parseInt(t.getSessionId()!.split("-")[0], 36);
    expect(Math.abs(start - Date.now())).toBeLessThan(60_000);
  });

  it("sends device details with event uploads", async () => {
    const { uploads } = setup();
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test" });
    await started(t);
    await t.flush();
    const d = uploads[0].head.d;
    expect(d).toMatchObject({ vn: 1, cs: expect.stringMatching(/^(dark|light)$/) });
    expect(d.vp).toMatch(/^\d+x\d+$/);
    expect(typeof d.tz).toBe("string");
  });

  it("follows the cursor, and takes no finger for one", async () => {
    const { events } = setup();
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test" });
    await started(t);
    const move = (pointerType: string, x: number) => window.dispatchEvent(new PointerEvent("pointermove", { pointerType, clientX: x, clientY: 5 }));
    move("touch", 40);
    move("mouse", 80);
    t.page(); // leaving the page reports what is left
    await t.flush();
    const points = events().filter((e) => e.n === "$mousemove").flatMap((e) => e.pr.points);
    expect(points.map((p: number[]) => p[0])).toEqual([80]);
  });

  it("inside an app, reports screens, opening and leaving instead of a website", async () => {
    const { uploads, events } = setup();
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test", app: { id: "com.example.notes", version: "3.1.0", platform: "windows" } });
    await started(t);
    t.captureError(new Error("open C:\\Users\\jane\\x.txt failed"));
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    hidden.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    hidden.mockRestore();
    await t.flush();
    expect(uploads[0].head.a).toMatchObject({ pl: "windows", id: "com.example.notes", v: "3.1.0", fw: "webview" });
    const all = events();
    expect(all.filter((e) => e.n !== "$engagement").map((e) => e.n)).toEqual(["$app_open", "$pageview", "$exception", "$app_background", "$app_open"]);
    expect(all.filter((e) => e.n === "$app_open").map((e) => e.pr.cold)).toEqual([true, false]);
    expect(all.every((e) => e.url.startsWith("app://com.example.notes/"))).toBe(true);
    expect(JSON.stringify(all)).not.toContain("jane");
  });

  it("reports how long the app took to open, from the start of its process if that is known", async () => {
    const { events } = setup();
    const paint = { startTime: 420.4 } as PerformanceEntry;
    vi.spyOn(performance, "getEntriesByName").mockImplementation((n) => (n === "first-contentful-paint" ? [paint] : []));
    const opens = () => events().filter((e) => e.n === "$app_open");
    const open = async (startedAt?: number) => {
      sessionStorage.clear();
      const before = opens().length;
      const t = tracker();
      t.init({ projectId: "if_test", apiHost: "https://api.test", app: { id: "com.example.notes", startedAt } });
      await vi.waitFor(() => expect(opens()).toHaveLength(before + 1));
      return opens().pop().pr;
    };
    expect(await open()).toEqual({ cold: true, start_ms: 420 });
    expect(events().sort((a, b) => a.t - b.t)[0].n).toBe("$app_open"); // sent after the first screen, but it came before
    expect(await open(performance.timeOrigin - 700)).toEqual({ cold: true, start_ms: 1120 });
    expect(await open(performance.timeOrigin - 3_600_000)).toEqual({ cold: true, start_ms: 420 });
    vi.restoreAllMocks();
    expect(events().filter((e) => e.n === "$web_vitals" || e.n === "$performance")).toEqual([]);
  });

  it("sends an error right away inside an app, which may end before the next upload", async () => {
    for (const app of [{ id: "com.example.notes" }, undefined]) {
      localStorage.clear();
      const { events } = setup();
      const t = tracker();
      t.init({ projectId: "if_test", apiHost: "https://api.test", app });
      await started(t);
      await t.flush();
      window.dispatchEvent(new ErrorEvent("error", { message: "Uncaught Error: Cart total is not a number" }));
      await new Promise((r) => setTimeout(r, 1300));
      const sent = events().filter((e) => e.n === "$exception");
      // A website sends it with the next upload, or when the page is closed.
      expect(sent.map((e) => e.pr.message)).toEqual(app ? ["Uncaught Error: Cart total is not a number"] : []);
      stopAll();
    }
  });

  it("uses cached settings on the next page load", async () => {
    setup({ replay_enabled: false, sample_rate: 1 });
    const a = tracker();
    a.init({ projectId: "if_test", apiHost: "https://api.test" });
    await started(a);
    await a.flush();
    const { hellos, uploads } = setup({ replay_enabled: false });
    const b = tracker();
    b.init({ projectId: "if_test", apiHost: "https://api.test" });
    await started(b);
    await vi.waitFor(() => expect(uploads.length).toBeGreaterThan(0));
    expect(hellos).toHaveLength(0);
  });

  it("stops for an unknown project key", async () => {
    const { uploads } = setup({}, 404);
    const t = tracker();
    t.init({ projectId: "if_missing", apiHost: "https://api.test" });
    await new Promise((r) => setTimeout(r, 50));
    t.track("x");
    expect(t.getSessionId()).toBeNull();
    expect(uploads).toHaveLength(0);
  });

  it("detects a rage click once per burst", async () => {
    const { events } = setup();
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test", capturePerformance: false });
    await started(t);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const btn = document.getElementById("buy")!;
    for (let i = 0; i < 4; i++) {
      btn.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 10, clientY: 10 }));
      vi.advanceTimersByTime(100);
    }
    vi.advanceTimersByTime(1500);
    vi.useRealTimers();
    await vi.waitFor(async () => {
      await t.flush();
      expect(events().filter((e) => e.n === "$rageclick")).toHaveLength(1);
    });
    const evs = events();
    expect(evs.filter((e) => e.n === "$click")).toHaveLength(4);
    const rage = evs.filter((e) => e.n === "$rageclick");
    expect(rage[0].pr.clicks).toBe(4);
    expect(rage[0].pr.text).toBe("Buy now");
  });

  it("reports a click as dead only when nothing happened, however fast the page responds", async () => {
    const { events } = setup();
    document.body.innerHTML = `<p id="count">0</p><button id="add">Add to cart</button><button id="guide">Size guide</button>`;
    document.getElementById("add")!.addEventListener("click", () => (document.getElementById("count")!.textContent = "1"));
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test" });
    await started(t);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    for (const id of ["add", "guide"]) {
      document.getElementById(id)!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 10, clientY: 10 }));
      await Promise.resolve(); // the page's change is observed in a microtask
      vi.advanceTimersByTime(1500);
    }
    vi.useRealTimers();
    await vi.waitFor(async () => {
      await t.flush();
      expect(events().filter((e) => e.n === "$deadclick").map((e) => e.pr.text)).toEqual(["Size guide"]);
    });
  });

  it("requireConsent sends nothing about the visitor until consent is granted", async () => {
    const { uploads, events } = setup();
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test", requireConsent: true });
    await new Promise((r) => setTimeout(r, 50));
    t.track("before_consent");
    expect(t.getSessionId()).toBeNull();
    expect(localStorage.getItem("if_vid")).toBeNull();
    expect(uploads).toHaveLength(0);
    t.setConsent(true);
    await started(t);
    await vi.waitFor(async () => {
      await t.flush();
      expect(events().map((e: any) => e.n)).toContain("before_consent");
    });
  });

  it("drops events matched by excludeEvents and beforeSend", async () => {
    const { events } = setup();
    const t = tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test", excludeEvents: [/^\$web_vitals$/], beforeSend: (e) => (e.event === "secret" ? null : e) });
    await started(t);
    t.track("secret");
    t.track("ok");
    await vi.waitFor(async () => {
      await t.flush();
      expect(events().map((e) => e.n)).toContain("ok");
    });
    expect(events().map((e) => e.n)).not.toContain("secret");
  });
});

describe("Transport", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("uploads replay frames of one session after the event line", async () => {
    const { uploads } = setup();
    const results: number[] = [];
    const tr = new Transport("https://api.test", "if_test", new Store("if_"), false, () => ({ firstSeen: 1, tz: "UTC" }), (r) => results.push(r.status));
    const f0 = await encodeFrame(0, [{ type: 4, timestamp: 1, data: {} }]);
    const f1 = encodeFrameSync(1, [{ type: 3, timestamp: 2, data: {} }]);
    tr.enqueue({ uuid: "u-12345678", event: "$pageview", timestamp: 1, visitor_id: "v-12345678", session_id: "s1", url: "https://x.test/" });
    tr.addFrame("s1", f0);
    tr.addFrame("s1", f1);
    tr.addFrame("s2", f0);
    await tr.flush();
    expect(results).toEqual([200]);
    expect(uploads[0].head.rs).toBe("s1");
    expect(uploads[0].head.e).toHaveLength(1);
    const frames = await decodeFrames(uploads[0].tail);
    expect(frames.map((f) => f.index)).toEqual([0, 1]);
    expect(frames[1].events[0].type).toBe(3);
    // The other session's frame goes in the next upload, still under the same visitor.
    await tr.flush();
    expect(uploads[1].head).toMatchObject({ rs: "s2", v: "v-12345678", e: [] });
  });

  it("keeps events for retry when the network fails", async () => {
    let fail = true;
    const sent: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (fail) throw new TypeError("network down");
        sent.push((await parseBody(init?.body)).head);
        return new Response("{}", { status: 200 });
      }),
    );
    const tr = new Transport("https://api.test", "if_test", new Store("if_"), false, () => ({ firstSeen: null, tz: "" }), () => undefined);
    tr.enqueue({ uuid: "u-12345678", event: "a", timestamp: 1, visitor_id: "v-12345678", session_id: "s1", url: "https://x.test/" });
    await tr.flush();
    expect(tr.pending).toBe(1);
    fail = false;
    (tr as unknown as { backoffUntil: number }).backoffUntil = 0;
    await tr.flush();
    expect(tr.pending).toBe(0);
    expect(sent[0].e[0].n).toBe("a");
  });
});
