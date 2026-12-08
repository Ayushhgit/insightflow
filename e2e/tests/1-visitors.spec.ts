/**
 * End-to-end: real Chromium visitors on the test website → tracker.js → ingestion API → Redis stream →
 * ClickHouse → analytics API. Assertions are made against the API, never against mocked data.
 */
import { devices, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const state = JSON.parse(readFileSync(new URL("../.state.json", import.meta.url), "utf8"));
const API = process.env.API_URL || "http://localhost:8000";
const H = { Authorization: `Bearer ${state.token}` };
const sessions: Record<string, string> = {};
const CARD = "4242424242424242";
const PASSWORD = "SuperSecret-PW-123";

async function api(path: string, params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams({ project_id: state.projectId, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const r = await fetch(`${API}${path}?${qs}`, { headers: H });
  if (!r.ok) throw new Error(`${path} → ${r.status} ${await r.text()}`);
  return r.json();
}

async function ready(page: Page) {
  await page.waitForFunction(() => (window as any).InsightFlow?.getSessionId?.(), null, { timeout: 15_000 });
}

async function leave(page: Page) {
  // Navigating away fires visibilitychange/pagehide → beacon flush of pending events + replay chunk.
  await page.goto("about:blank");
  await page.waitForTimeout(400);
}

async function humanScroll(page: Page, steps = 6) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.move(300 + i * 40, 300 + i * 20);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(250);
  }
}

test.describe.serial("visitor simulation", () => {
  let ctx: BrowserContext;

  test.afterEach(async () => {
    await ctx?.close();
  });

  test("converting visitor: home → pricing → signup → checkout → purchase", async ({ browser }) => {
    ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    const page = await ctx.newPage();
    await page.goto("/?utm_source=newsletter&utm_medium=email&utm_campaign=winter");
    await ready(page);
    sessions.converter = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    await page.mouse.move(400, 300);
    await page.waitForTimeout(1500);
    await page.click("#hero-cta");
    await page.waitForURL("**/pricing.html");
    await ready(page);
    await humanScroll(page, 3);
    await page.click("#plan-pro");
    await page.waitForURL("**/signup.html?plan=pro");
    await ready(page);
    await page.fill("#name", "Asha Verma");
    await page.fill("#email", "asha@example.com");
    await page.fill("#password", PASSWORD);
    await page.click("#signup-submit");
    await page.waitForURL("**/checkout.html?plan=pro");
    await ready(page);
    await page.fill("#cc", CARD);
    await page.fill("#exp", "12/30");
    await page.fill("#cvc", "123");
    await page.waitForTimeout(5500); // allow a replay chunk to upload with typed (masked) values
    await page.click("#pay");
    await expect(page.locator("#done")).toBeVisible();
    expect(await page.evaluate(() => (window as any).InsightFlow.getSessionId())).toBe(sessions.converter);
    await page.waitForTimeout(1000);
    await leave(page);
  });

  test("frustrated visitor: rage + dead clicks and a JS error, then bounce", async ({ browser }) => {
    ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    const page = await ctx.newPage();
    await page.goto("/", { referer: "https://www.google.com/" });
    await ready(page);
    sessions.frustrated = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    const box = (await page.locator("#broken-promo").boundingBox())!;
    for (let i = 0; i < 5; i++) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { delay: 20 });
    await page.waitForTimeout(1500); // rage burst closes after 1s; dead-click window 1s
    await page.locator("#error-btn").scrollIntoViewIfNeeded();
    await page.click("#error-btn");
    await page.waitForTimeout(800);
    await leave(page);
  });

  test.describe("on a phone", () => {
    const { defaultBrowserType: _ignored, ...iphone } = devices["iPhone 13"];
    test.use(iphone);
  test("mobile visitor reads product + long blog post", async ({ page }) => {
    expect(await page.evaluate(() => navigator.userAgent)).toContain("iPhone");
    await page.goto("/product.html", { referer: "https://www.instagram.com/" });
    await ready(page);
    sessions.mobile = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    await page.tap("#add-to-cart");
    await page.waitForTimeout(500);
    await page.goto("/blog.html");
    await ready(page);
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => window.scrollBy(0, 700));
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(800);
    await leave(page);
  });
  });

  test("engagement time excludes background-tab time", async ({ browser }) => {
    ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto("/blog.html");
    await ready(page);
    sessions.background = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    for (let i = 0; i < 4; i++) {
      await page.mouse.move(200 + i * 50, 300);
      await page.waitForTimeout(500);
    }
    // Simulate the tab going to the background for 6 seconds.
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(6000);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(300);
    await leave(page);
  });

  test("SPA route changes produce pageviews", async ({ browser }) => {
    ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/app.html");
    await ready(page);
    sessions.spa = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    for (const r of ["/app/routes", "/app/gear", "/app/weather"]) {
      await page.click(`[data-route="${r}"]`);
      await page.waitForTimeout(300);
    }
    await page.goBack();
    await page.waitForTimeout(300);
    await leave(page);
  });

  test("abandoning visitor starts signup form but leaves", async ({ browser }) => {
    ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/pricing.html");
    await ready(page);
    await page.click("#plan-basic");
    await page.waitForURL("**/signup.html?plan=basic");
    await ready(page);
    sessions.abandon = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    await page.fill("#name", "Ravi");
    await page.waitForTimeout(500);
    await leave(page);
  });

  test("returning visitor gets a new session after 30 min inactivity", async ({ browser }) => {
    ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/");
    await ready(page);
    const first = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    const vid = await page.evaluate(() => (window as any).InsightFlow.getVisitorId());
    await page.waitForTimeout(500);
    // Leave, then (from an untracked same-origin document) age the stored session by 31 minutes,
    // as if the visitor came back later.
    await page.goto("/style.css");
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("if_sess")!);
      s.last -= 31 * 60_000;
      s.start -= 31 * 60_000;
      localStorage.setItem("if_sess", JSON.stringify(s));
    });
    await page.goto("/product.html");
    await ready(page);
    const second = await page.evaluate(() => (window as any).InsightFlow.getSessionId());
    expect(second).not.toBe(first);
    expect(await page.evaluate(() => (window as any).InsightFlow.getVisitorId())).toBe(vid);
    sessions.returning = second;
    sessions.returningVisitor = vid;
    await leave(page);
  });
});

test.describe.serial("backend verification", () => {
  test("events were received, processed and are queryable", async () => {
    // Wait for the stream worker to persist everything.
    await expect.poll(async () => (await api("/analytics/sessions", { page_size: 100 })).total, { timeout: 30_000 }).toBeGreaterThanOrEqual(8);

    const o = await api("/analytics/overview");
    expect(o.metrics.visitors.value).toBe(7);
    expect(o.metrics.pageviews.value).toBeGreaterThanOrEqual(15);
    expect(o.metrics.conversion_rate.value).toBeGreaterThan(0);
    expect(o.metrics.returning_pct.value).toBeGreaterThan(0);

    const traffic = await api("/analytics/traffic");
    const ch = Object.fromEntries(traffic.channels.map((c: any) => [c.channel, c.sessions]));
    expect(ch.email).toBe(1);
    expect(ch.organic_search).toBe(1);
    expect(ch.social).toBe(1);
    expect(traffic.devices.map((d: any) => d.device_type)).toContain("mobile");

    // Session detail + duration/engagement semantics
    const bg = (await api(`/analytics/sessions/${sessions.background}`)).session;
    expect(bg.duration_s).toBeGreaterThan(7);
    expect(bg.engaged_s).toBeGreaterThan(1);
    expect(bg.engaged_s).toBeLessThan(bg.duration_s - 4); // 6s hidden time excluded

    // Frustration signals
    const fr = (await api(`/analytics/sessions/${sessions.frustrated}`)).session;
    expect(fr.rage_clicks).toBe(1);
    expect(fr.dead_clicks).toBeGreaterThanOrEqual(1);
    expect(fr.errors).toBe(1);
    const rage = await api("/analytics/sessions", { has_rage: true });
    expect(rage.items.map((s: any) => s.session_id)).toEqual([sessions.frustrated]);

    // SPA pageviews
    const spa = await api(`/analytics/sessions/${sessions.spa}`);
    const spaPaths = spa.events.filter((e: any) => e.event === "$pageview").map((e: any) => e.path);
    expect(spaPaths).toEqual(["/app.html", "/app/routes", "/app/gear", "/app/weather", "/app/gear"]);

    // Forms
    const eng = await api("/analytics/engagement");
    const signupForm = eng.forms.find((f: any) => f.form === "signup-form" && f.path === "/signup.html");
    expect(signupForm.starts).toBe(2);
    expect(signupForm.submits).toBe(1);
    expect(signupForm.abandons).toBe(1);
  });

  test("funnel, retention and journeys compute from real events", async () => {
    const r = await fetch(`${API}/analytics/funnels`, {
      method: "POST", headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: state.projectId, steps: [
        { event: "$pageview", path: "/pricing.html" }, { event: "signup_completed" }, { event: "purchase_completed" }] }),
    }).then((x) => x.json());
    expect(r.steps.map((s: any) => s.count)).toEqual([2, 1, 1]);
    expect(r.steps[1].median_time_from_prev_s).toBeGreaterThan(0);

    const ret = await api("/analytics/retention");
    expect(ret.cohorts.at(-1).size).toBe(7);
    const retUser = await api("/analytics/retention", { identity: "user" });
    expect(retUser.cohorts.at(-1).size).toBe(1); // only the identified purchaser

    const j = await api("/analytics/journeys", { page: "/pricing.html" });
    expect(j.sankey.links.length).toBeGreaterThan(0);
    expect(j.page.next.map((x: any) => x.path)).toContain("/signup.html");
  });

  test("heatmaps aggregate clicks, scroll depth and movement", async () => {
    const clicks = await api("/heatmaps/clicks", { path: "/", device_type: "desktop" });
    const promo = clicks.points.find((p: any) => p.selector === '[data-testid="broken-promo"]');
    expect(promo.count).toBe(5);
    expect(promo.ex).toBeGreaterThan(0.3);
    expect(promo.ex).toBeLessThan(0.7);
    const scroll = await api("/heatmaps/scrolls", { path: "/blog.html", device_type: "mobile" });
    expect(scroll.pageviews).toBe(1);
    expect(scroll.buckets.find((b: any) => b.depth_pct === 50).reached_pct).toBe(100);
    const move = await api("/heatmaps/movement", { path: "/blog.html", device_type: "desktop" });
    expect(move.total_points).toBeGreaterThan(0);
  });

  test("session replay is recorded, reassembles, and masks sensitive input", async () => {
    await expect.poll(async () => (await api(`/analytics/sessions/${sessions.converter}`)).session.has_replay, { timeout: 15_000 }).toBe(true);
    const rep = await api(`/analytics/replay/${sessions.converter}`);
    // InsightFlow replay format v1: 1 Meta, 2 Snapshot, 3 Mutation, 4 Pointer, 5 Click, 6 Scroll, 7 Input
    const types = new Set(rep.events.map((e: any) => e.type));
    for (const t of [1, 2, 4, 5, 7]) expect(types.has(t), `event type ${t}`).toBe(true);
    expect(rep.events.find((e: any) => e.type === 1).data.v).toBe(1);
    const fullSnapshots = rep.events.filter((e: any) => e.type === 2).length;
    expect(fullSnapshots).toBeGreaterThanOrEqual(3); // one per page load in the multi-page session
    const blob = JSON.stringify(rep.events);
    expect(blob).not.toContain(CARD);
    expect(blob).not.toContain(PASSWORD);
    expect(blob).not.toContain("asha@example.com");
    const snap = await api("/heatmaps/snapshot", { path: "/", device_type: "desktop" });
    expect(snap.events.some((e: any) => e.type === 2)).toBe(true);
  });

  test("performance and errors are captured", async () => {
    const p = await api("/analytics/performance");
    expect(p.vitals.ttfb.samples + p.vitals.fcp.samples).toBeGreaterThan(0);
    expect(p.page_load.length).toBeGreaterThan(0);
    expect(p.errors[0].message).toContain("undefinedFunctionCall");
    expect(p.failed_resources.map((f: any) => f.url).join(" ")).toContain("missing-product-photo.jpg");
  });

  test("AI assistant answers from real data", async () => {
    const r = await fetch(`${API}/ai/ask`, {
      method: "POST", headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: state.projectId, question: "Show sessions containing rage clicks" }),
    }).then((x) => x.json());
    expect(r.evidence.length).toBeGreaterThan(0);
    expect(r.sessions.map((s: any) => s.session_id)).toContain(sessions.frustrated);
    const ins = await api("/ai/insights");
    expect(Array.isArray(ins.insights)).toBe(true);
  });
});
