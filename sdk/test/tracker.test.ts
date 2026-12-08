import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tracker } from "../src/tracker";

type Sent = { url: string; body: any };

function setup(remote: Record<string, unknown> = { replay_enabled: false }) {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/ingest/config/")) return new Response(JSON.stringify(remote), { status: 200 });
    sent.push({ url, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ accepted: 1 }), { status: 200 });
  }));
  const events = () => sent.flatMap((s) => s.body.events);
  return { sent, events };
}

async function started(t: Tracker) {
  await vi.waitFor(() => expect(t.getSessionId()).toBeTruthy());
}

describe("Tracker", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.body.innerHTML = `<button id="buy">Buy now</button><form id="f"><input id="pw" type="password"></form>`;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends a pageview and custom events with identity fields", async () => {
    const { events } = setup();
    const t = new Tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test" });
    await started(t);
    t.track("purchase_completed", { amount: 499 });
    t.identify("user-42");
    await t.flush();
    const evs = events();
    expect(evs.map((e) => e.event)).toEqual(expect.arrayContaining(["$pageview", "purchase_completed", "$identify"]));
    const p = evs.find((e) => e.event === "purchase_completed");
    expect(p.props).toEqual({ amount: 499 });
    expect(p.visitor_id).toBe(t.getVisitorId());
    expect(p.session_id).toBe(t.getSessionId());
    expect(evs.find((e) => e.event === "$identify").user_id).toBe("user-42");
  });

  it("detects a rage click once per burst", async () => {
    const { events } = setup();
    const t = new Tracker();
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
    await t.flush();
    const evs = events();
    expect(evs.filter((e) => e.event === "$click")).toHaveLength(4);
    const rage = evs.filter((e) => e.event === "$rageclick");
    expect(rage).toHaveLength(1);
    expect(rage[0].props.clicks).toBe(4);
    expect(rage[0].props.text).toBe("Buy now");
  });

  it("requireConsent sends nothing until consent is granted", async () => {
    const { sent } = setup();
    const t = new Tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test", requireConsent: true });
    await new Promise((r) => setTimeout(r, 50));
    t.track("before_consent");
    expect(t.getSessionId()).toBeNull();
    expect(localStorage.getItem("if_vid")).toBeNull();
    t.setConsent(true);
    await started(t);
    await t.flush();
    expect(sent.flatMap((s) => s.body.events).map((e: any) => e.event)).toContain("before_consent");
  });

  it("drops events matched by excludeEvents and beforeSend", async () => {
    const { events } = setup();
    const t = new Tracker();
    t.init({ projectId: "if_test", apiHost: "https://api.test", excludeEvents: [/^\$web_vitals$/], beforeSend: (e) => (e.event === "secret" ? null : e) });
    await started(t);
    t.track("secret");
    t.track("ok");
    await t.flush();
    const names = events().map((e) => e.event);
    expect(names).toContain("ok");
    expect(names).not.toContain("secret");
  });
});
