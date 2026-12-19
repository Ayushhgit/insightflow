/** Reports about apps: the same engine as for websites, plus versions, start time and crashes, in an app's words. */
import { describe, expect, it } from "vitest";
import type { AppInfo, VisitorDevice } from "../../shared/model";
import type { Filter } from "../../src/api/types";
import { Analysis } from "../../src/engine/analysis";
import { askRules } from "../../src/engine/assistant";
import { generateInsights } from "../../src/engine/insights";
import { agentPrompt, appAgentPrompt } from "../../src/features/install/agentPrompt";
import { FRAMEWORKS } from "../../src/features/install/frameworks";
import { modelLabel, osLabel } from "../../src/lib/device";
import { termsFor } from "../../src/lib/terms";
import { MemorySource, T, visit, type Built, type Step } from "./fixtures";

const NOW = T("2026-11-20T00:00:00Z");
const app = (v: string, extra: Partial<AppInfo> = {}): AppInfo => ({ pl: "android", id: "com.example.shop", v, fw: "flutter", sdk: "0.1.0", ...extra });
const screen = (name: string) => `app://com.example.shop/${encodeURIComponent(name)}`;
const pixel: VisitorDevice = { mf: "Google", mdl: "Pixel 8", osv: "15", ln: "en-IN" };
const galaxy: VisitorDevice = { mf: "samsung", mdl: "SM-S918B", osv: "14", ln: "hi-IN" };

// Opens the app, looks around, leaves it for a minute, comes back and buys.
const A = visit(
  { vid: "v1", start: T("2026-11-03T10:00:00Z"), device: "mobile", os: "Android", browser: "2.0.0", app: app("2.0.0"), deviceInfo: pixel, geo: { ci: "Pune", isp: "Jio" } },
  [
    [0, "$app_open", { cold: true, start_ms: 800 }, undefined],
    [0, "$pageview", undefined, screen("Home")],
    [10, "$click", { selector: "#buy", text: "Buy", ex: 0.5, ey: 0.5, x: 200, y: 700 }],
    [12, "$pageleave", { engaged_ms: 12000, duration_ms: 12000 }],
    [12, "$pageview", undefined, screen("Order details")],
    [20, "$app_background"],
    [80, "$app_open", { cold: false }],
    [90, "signup"],
    [90, "$engagement", { engaged_ms: 18000 }],
  ],
);
// The old version crashes soon after it opens.
const B = visit(
  { vid: "v2", start: T("2026-11-04T12:00:00Z"), device: "mobile", os: "Android", browser: "1.9.0", app: app("1.9.0"), deviceInfo: galaxy, geo: { ci: "Delhi", isp: "Airtel" } },
  [
    [0, "$app_open", { cold: true, start_ms: 4200 }],
    [0, "$pageview", undefined, screen("Home")],
    [3, "$exception", { message: "Timeout", source: "api.dart:9", fatal: false }],
    [5, "$exception", { message: "Null check", source: "home.dart:7", fatal: true }],
  ],
);

const source = (built: Built[] = [A, B]) => new MemorySource(built, ["signup"], NOW);
const week = (src = source(), filters: Filter[] = []) => new Analysis(src, "2026-11-02", "2026-11-08", filters);

describe("app reports", () => {
  it("reports crashes, start time, versions and models", async () => {
    const p = await week().performance();
    expect(p.app).toMatchObject({ sessions: 2, visitors: 2, crashes: 1, crash_free_pct: 50, crash_free_users_pct: 50, errors: 2, start_p50: 2500, start_samples: 2 });
    expect(p.app!.by_version).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: "2.0.0", crash_free_pct: 100, start_p50: 800 }),
        expect.objectContaining({ value: "1.9.0", crash_free_pct: 0, start_p50: 4200 }),
      ]),
    );
    expect(p.app!.by_model.map((m) => m.value).sort()).toEqual(["Google Pixel 8", "Samsung SM-S918B"]);
    expect(p.app!.timeseries).toHaveLength(2);
    expect(p.errors.map((e) => [e.message, e.count, e.crashes]).sort()).toEqual([["Null check", 1, 1], ["Timeout", 1, 0]]);

    const o = await week().overview(false);
    expect(o.metrics.crash_free_pct.value).toBe(50);
    expect(o.versions).toEqual(expect.arrayContaining([{ version: "2.0.0", visitors: 1 }, { version: "1.9.0", visitors: 1 }]));
    expect(o.top_pages.map((x) => x.path).sort()).toEqual(["/Home", "/Order details"]);
  });

  it("does not count time away from the app", async () => {
    const { items } = await week().sessions({ has_crash: "false" });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ visitor_id: "v1", duration_s: 30, engaged_s: 30, start_ms: 800, crashes: 0, app: { v: "2.0.0" } });
    expect((await week().sessions({ has_crash: "true" })).items.map((s) => s.visitor_id)).toEqual(["v2"]);
  });

  it("breaks users down by city, network, model, system and language, and filters by them", async () => {
    const { details } = await week().traffic();
    expect(details.city.map((x) => x.value).sort()).toEqual(["Delhi", "Pune"]);
    expect(details.os_version.map((x) => x.value).sort()).toEqual(["Android 14", "Android 15"]);
    expect(details.language.map((x) => x.value).sort()).toEqual(["en-IN", "hi-IN"]);
    for (const [key, value] of [["city", "Pune"], ["network", "Jio"], ["model", "Google Pixel 8"], ["os_version", "Android 15"], ["language", "en-IN"], ["browser", "2.0.0"]] as const) {
      const { items } = await week(source(), [{ key, op: "eq", value }]).sessions({});
      expect(items.map((s) => s.visitor_id), `${key} = ${value}`).toEqual(["v1"]);
    }
  });

  it("has tap heatmaps by screen, without scrolling where the SDK doesn't report it", async () => {
    const pages = await week().heatmapPages("mobile");
    expect(pages).toEqual([
      { path: "/Home", pageviews: 2, clicks: 1, has_snapshot: false, scrolls: false },
      { path: "/Order details", pageviews: 1, clicks: 0, has_snapshot: false, scrolls: false },
    ]);
    expect((await week().clicks("/Home", "mobile")).points[0]).toMatchObject({ x: 200, y: 700, ex: 0.5, ey: 0.5 });
  });

  it("points out versions that crash and slow starts", async () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      visit({ vid: `u${i}`, start: T("2026-11-05T08:00:00Z") + i * 60_000, device: "mobile", os: "Android", browser: i % 2 ? "2.0.0" : "1.9.0", app: app(i % 2 ? "2.0.0" : "1.9.0") }, [
        [0, "$app_open", { cold: true, start_ms: i % 5 ? 1500 : 9000 }],
        [0, "$pageview", undefined, screen("Home")],
        ...(i % 12 ? [] : ([[4, "$exception", { message: "Null check", fatal: true }]] as Step[])),
      ]),
    );
    const { insights } = await generateInsights(week(source(many)), termsFor("app"));
    const crashes = insights.find((i) => i.kind === "crashes")!;
    expect(crashes).toMatchObject({ severity: "critical", title: "8.3% of sessions crash", link: "/performance" });
    expect(crashes.description).toContain("5 crashes in 60 sessions. Version 1.9.0 is the least stable");
    expect(insights.find((i) => i.kind === "slow_start")!.title).toBe("One start in ten takes over 9 seconds");
  });

  it("answers questions in an app's words", async () => {
    const ask = (q: string, src = source()) => askRules(week(src), q, undefined, termsFor("app"));
    const r = await ask("How many people came?");
    expect(r.facts.find((f) => f.label === "Unique users")!.value).toContain("2");
    expect(JSON.stringify(r.facts)).not.toMatch(/visitor|page ?view/i);
    expect((await ask("What do people tap?")).answer_markdown).toContain("**Most tapped:** `Buy` on the Home screen (1)");
    expect((await ask("Which cities are they in?")).answer_markdown).toMatch(/\*\*Top city:\*\* .*`Pune` 1/);
    const many = Array.from({ length: 6 }, (_, i) =>
      visit({ vid: `u${i}`, start: T("2026-11-05T08:00:00Z") + i * 60_000, device: "mobile", os: "Android", browser: "1.9.0", app: app("1.9.0"), deviceInfo: galaxy }, [
        [0, "$pageview", undefined, screen("Home")],
        ...(i ? [] : ([[4, "$exception", { message: "Null check", fatal: true }]] as Step[])),
      ]),
    );
    const crash = (await ask("Which version crashes the most, and on which phones?", source(many))).answer_markdown;
    expect(crash).toContain("**What crashes:** `Null check` (1)");
    expect(crash).toContain("**Least stable versions:** `1.9.0` 83.3% crash-free");
    expect(crash).toContain("**Least stable devices:** `Samsung SM-S918B` 83.3% crash-free");
  });
});

describe("words for sites and apps", () => {
  const web = termsFor("web");
  const own = termsFor("app");

  it("names pages and screens", () => {
    expect(web.pageName("/pricing")).toBe("/pricing");
    expect(own.pageName("/Order details")).toBe("Order details");
    expect(own.pageName("/")).toBe("Home");
    expect(own.pagePhrase("/Cart")).toBe("the Cart screen");
    expect(web.pagePhrase("/")).toBe("the home page");
  });

  it("finds the stored path for what someone typed", () => {
    expect(web.pagePath("/pricing")).toBe("/pricing");
    expect(own.pagePath("Order details", ["/Home", "/Order details"])).toBe("/Order details");
    expect(own.pagePath("Home", ["/", "/cart"])).toBe("/");
    expect(own.pagePath("/Cart")).toBe("/Cart");
    expect(own.pagePath("")).toBe("");
  });

  it("names devices and systems", () => {
    expect(modelLabel({ mf: "Apple", mdl: "iPhone 15 Pro" })).toBe("iPhone 15 Pro");
    expect(modelLabel({ mf: "samsung", mdl: "Samsung Galaxy" })).toBe("Samsung Galaxy");
    expect(osLabel("Windows", { osv: "10.0.22631" }, true)).toBe("Windows 11");
    expect(osLabel("Windows", { osv: "10.0.19045" }, true)).toBe("Windows 10");
    expect(osLabel("Windows", { osv: "15.0.0" })).toBe("Windows 11");
    expect(osLabel("Mac OS X", { uosv: "10.15.7" })).toBe("macOS");
    // Identifiers, as iOS gives them to apps and plugins.
    expect(modelLabel({ mf: "Apple", mdl: "iPhone16,1" })).toBe("iPhone 15 Pro");
    expect(modelLabel({ mdl: "iPad16,3" })).toBe("iPad Pro 11-inch (M4)");
    expect(modelLabel({ mdl: "iPhone99,9" })).toBe("iPhone99,9");
    expect(modelLabel({ mdl: "toString" })).toBe("toString");
    // What the device says beats the user agent, which WebKit froze at 18.6 or 18.7 with iOS 26.
    expect(osLabel("iOS", { osv: "26.1", uosv: "18.6" })).toBe("iOS 26.1");
    expect(osLabel("iOS", { uosv: "18.6" })).toBe("iOS 18.6 or later");
    expect(osLabel("iOS", { uosv: "18.7" })).toBe("iOS 18.7 or later");
    expect(osLabel("iOS", { uosv: "18.1" })).toBe("iOS 18.1");
    expect(osLabel("iOS", { uosv: "26.0" })).toBe("iOS 26.0");
    expect(osLabel("iOS", null)).toBe("iOS");
  });
});

describe("install steps", () => {
  const input = { publicKey: "if_abcdefghijklmnopqrstuvwx", origin: "https://insights.example.com", appId: "com.example.shop" };

  it("gives every framework steps with the project's own key and server", () => {
    // Native Android and iOS are offered once their SDKs are out.
    expect(FRAMEWORKS.map((f) => f.id)).toEqual(["react-native", "flutter", "web", "other"]);
    for (const f of FRAMEWORKS) {
      const text = JSON.stringify(f.steps(input));
      expect(text, f.id).toContain(input.publicKey);
      expect(text, f.id).toContain(input.origin);
      expect(f.guide).toMatch(/^https:\/\/github\.com\/Ayushhgit\/insightflow\//);
    }
  });

  it("shows a request the server understands", () => {
    const [step] = FRAMEWORKS.find((f) => f.id === "other")!.steps(input);
    const body = JSON.parse(/<<'EOF'\n([\s\S]+)\nEOF/.exec(step.code![0].code)![1]);
    expect(body).toMatchObject({ k: input.publicKey, a: { pl: "windows", id: "com.example.shop" } });
    for (const id of [body.v, body.e[0].u, body.e[0].s, body.e[0].p]) expect(id).toMatch(/^[A-Za-z0-9_.:-]{8,64}$/);
    expect(body.e[0]).toMatchObject({ n: "$pageview", url: "app://com.example.shop/Main" });
  });

  it("writes one prompt for agents that covers every framework", () => {
    const prompt = appAgentPrompt({ ...input, name: "Corner Shop" });
    expect(prompt).toContain("Add InsightFlow analytics to this app (Corner Shop, com.example.shop).");
    for (const f of FRAMEWORKS) {
      expect(prompt).toContain(`## ${f.name}`);
      for (const s of f.steps(input)) for (const c of s.code ?? []) for (const line of c.code.split("\n").filter(Boolean)) expect(prompt).toContain(line);
    }
    expect(prompt).not.toMatch(/undefined|\[object/);
    expect(agentPrompt({ domain: "example.com", publicKey: input.publicKey, origin: input.origin })).toContain("this website (example.com)");
  });
});
