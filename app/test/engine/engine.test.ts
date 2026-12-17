import { describe, expect, it } from "vitest";
import { encodeFrame, encodeFrameSync, EventType, type ReplayEvent } from "@insightflow/replay";
import { Analysis } from "../../src/engine/analysis";
import { askRules, route } from "../../src/engine/assistant";
import { generateInsights } from "../../src/engine/insights";
import { replay, sessionDetail } from "../../src/engine/sessions";
import { snapshotFrom } from "../../src/engine/heatmaps";
import { MemorySource, T, visit, type Built } from "./fixtures";

const NOW = T("2026-11-20T00:00:00Z");

// A: new desktop visitor from Google, two pages, clicks Buy and signs up.
const A = visit({ vid: "v1", start: T("2026-11-03T10:00:00Z"), referrer: "https://www.google.com/" }, [
  [0, "$pageview", undefined, "https://shop.test/"],
  [1, "$web_vitals", { name: "LCP", value: 3000 }],
  [30, "$pageleave", { engaged_ms: 20000, scroll_pct: 80, duration_ms: 30000 }],
  [30, "$pageview", undefined, "https://shop.test/pricing"],
  [40, "$click", { selector: "button#buy", text: "Buy now", ex: 0.5, ey: 0.5, x: 600, y: 900 }],
  [50, "signup", { plan: "pro" }],
  [60, "$pageleave", { engaged_ms: 5000, scroll_pct: 50, duration_ms: 30000 }],
]);
// B: new mobile visitor, direct, one page, a rage click and an error: a bounce.
const B = visit({ vid: "v2", start: T("2026-11-04T12:00:00Z"), device: "mobile", browser: "Safari", os: "iOS" }, [
  [0, "$pageview", undefined, "https://shop.test/pricing"],
  [1, "$web_vitals", { name: "LCP", value: 5000 }],
  [5, "$rageclick", { selector: "#cta", text: "Buy", clicks: 4 }],
  [6, "$exception", { message: "TypeError: x is undefined", source: "app.js" }],
  [8, "$pageleave", { engaged_ms: 3000, scroll_pct: 20, duration_ms: 8000 }],
]);
// C: A's visitor returns 7 days later (after the range) and signs up again.
const C = visit({ vid: "v1", start: T("2026-11-10T09:00:00Z"), newVisitor: false, firstSeen: T("2026-11-03T10:00:00Z") }, [
  [0, "$pageview", undefined, "https://shop.test/pricing"],
  [20, "signup", { plan: "team" }],
]);
// D: previous period, one bounced visit.
const D = visit({ vid: "v3", start: T("2026-10-28T08:00:00Z") }, [
  [0, "$pageview", undefined, "https://shop.test/"],
  [2, "$pageleave", { engaged_ms: 2000, scroll_pct: 10, duration_ms: 2000 }],
]);

const source = (built: Built[] = [A, B, C, D]) => new MemorySource(built, ["signup"], NOW);
const week = (src = source(), filters = []) => new Analysis(src, "2026-11-02", "2026-11-08", filters);

describe("overview and traffic", () => {
  it("computes core metrics with previous-period comparison", async () => {
    const o = await week().overview(true);
    const v = Object.fromEntries(Object.entries(o.metrics).map(([k, m]) => [k, m.value]));
    expect(v).toEqual({
      visitors: 2,
      sessions: 2,
      pageviews: 3,
      avg_engagement_s: 14,
      pages_per_session: 1.5,
      bounce_rate: 50,
      returning_pct: 0,
      conversion_rate: 50,
      crash_free_pct: null, // websites don't crash
    });
    expect(o.metrics.visitors.previous).toBe(1);
    expect(o.metrics.visitors.change_pct).toBe(100);
    expect(o.interval).toBe("day");
    expect(o.timeseries).toHaveLength(7);
    expect(o.timeseries.find((t) => t.date === "2026-11-03")).toEqual({ date: "2026-11-03", visitors: 1, sessions: 1, pageviews: 2 });
    expect(o.sources.map((s) => s.channel).sort()).toEqual(["direct", "organic_search"]);
    expect(o.top_pages[0]).toEqual({ path: "/pricing", pageviews: 2, visitors: 2 });
  });

  it("breaks traffic down by channel, landing and exit page", async () => {
    const t = await week().traffic();
    const organic = t.channels.find((c) => c.channel === "organic_search")!;
    expect(organic).toMatchObject({ sessions: 1, bounce_rate: 0, conversion_rate: 100 });
    expect(t.channels.find((c) => c.channel === "direct")).toMatchObject({ sessions: 1, bounce_rate: 100, conversion_rate: 0 });
    expect(t.referrers).toHaveLength(1);
    expect(t.referrers[0].referrer_domain).toContain("google.com");
    expect(t.exit_pages).toEqual([{ path: "/pricing", exits: 2, exit_rate: 100 }]);
    expect(t.devices.map((d) => d.device_type).sort()).toEqual(["desktop", "mobile"]);
  });

  it("applies session filters", async () => {
    const mobile = await week(source(), [{ key: "device_type", op: "eq", value: "mobile" }] as never).overview(false);
    expect(mobile.metrics.visitors.value).toBe(1);
    const notHome = await week(source(), [{ key: "path", op: "neq", value: "/" }] as never).sessions({});
    expect(notHome.items.map((s) => s.visitor_id)).toEqual(["v2"]);
  });
});

describe("pages, engagement, events", () => {
  it("aggregates per page", async () => {
    const { pages } = await week().pages();
    expect(pages.find((p) => p.path === "/pricing")).toEqual({
      path: "/pricing",
      pageviews: 2,
      visitors: 2,
      avg_engagement_s: 4,
      avg_scroll_pct: 35,
      entries: 1,
      exits: 2,
    });
  });

  it("reports engagement and frustration", async () => {
    const e = await week().engagement();
    expect(e.avg_engagement_s).toBe(14);
    expect(e.avg_session_duration_s).toBe(34);
    expect(e.avg_scroll_pct).toBe(50);
    expect(e.interactions_per_session).toBe(0.5);
    expect(e.frustration).toEqual({ rage_clicks: 1, dead_clicks: 0, errors: 1, quickbacks: 0, sessions_with_rage: 1, sessions_with_errors: 1, total_sessions: 2 });
    expect(e.top_rage_elements).toEqual([{ selector: "#cta", text: "Buy", path: "/pricing", count: 1 }]);
    expect(e.duration_distribution.find((d) => d.bucket === "1-3m")!.sessions).toBe(1);
  });

  it("lists events and details custom event properties", async () => {
    const a = week();
    const { events } = await a.events();
    const count = Object.fromEntries(events.map((e) => [e.event, e.count]));
    expect(count).toMatchObject({ $pageview: 3, signup: 1, $click: 1, $rageclick: 1, $exception: 1, $web_vitals: 2 });
    expect(events.find((e) => e.event === "signup")!.is_custom).toBe(true);
    const d = await a.event("signup");
    expect(d.total).toBe(1);
    expect(d.properties).toEqual([{ key: "plan", values: [{ value: "pro", count: 1 }] }]);
    expect(d.recent[0]).toMatchObject({ visitor_id: "v1", path: "/pricing", props: { plan: "pro" } });
  });
});

describe("sessions", () => {
  it("filters, sorts and pages sessions", async () => {
    const a = week();
    expect((await a.sessions({})).items.map((s) => s.visitor_id)).toEqual(["v2", "v1"]);
    expect((await a.sessions({ sort: "duration", order: "asc" })).items.map((s) => s.duration_s)).toEqual([8, 60]);
    const rage = await a.sessions({ has_rage: "true" });
    expect(rage.total).toBe(1);
    expect(rage.items[0]).toMatchObject({ visitor_id: "v2", rage_clicks: 1, errors: 1, device_type: "mobile", entry_path: "/pricing", is_new: true });
    expect((await a.sessions({ event: "signup" })).total).toBe(1);
    expect((await a.sessions({ page: 2, page_size: 1 })).items[0].visitor_id).toBe("v1");
  });

  it("loads a session's detail and replay", async () => {
    const src = source();
    const d = await sessionDetail(src, A.record.id);
    expect(d.session).toMatchObject({ session_id: A.record.id, pageviews: 2, channel: "organic_search" });
    expect(d.events[0].event).toBe("$pageview");
    expect(d.events.map((e) => e.event)).toContain("signup");

    const f0 = await encodeFrame(0, [{ type: EventType.Meta, timestamp: 10, data: {} }]);
    const f1 = encodeFrameSync(1, [{ type: EventType.Pointer, timestamp: 20, data: {} }]);
    const bytes = new Uint8Array([...f1, ...f0, ...f0]); // out of order, and frame 0 uploaded twice
    src.replays.set(A.record.id, bytes);
    const r = await replay(src, A.record.id);
    expect(r.chunks).toBe(2);
    expect(r.events.map((e) => e.timestamp)).toEqual([10, 20]);
    await expect(replay(src, B.record.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("funnels, retention, journeys", () => {
  it("counts ordered steps per visitor within the window", async () => {
    const steps = [{ event: "$pageview", path: "/pricing" }, { event: "signup" }];
    const f = await week().funnel(steps, 7, "device_type", "visitor", true);
    expect(f.total_entered).toBe(2);
    expect(f.steps.map((s) => s.count)).toEqual([2, 1]);
    expect(f.steps[1]).toMatchObject({ conversion_from_start: 50, conversion_from_prev: 50, dropoff: 1, median_time_from_prev_s: 20 });
    expect(f.steps[0].label).toBe("Viewed /pricing");
    expect(f.breakdown).toEqual(
      expect.arrayContaining([
        { value: "desktop", counts: [1, 1], conversion: 100 },
        { value: "mobile", counts: [1, 0], conversion: 0 },
      ]),
    );
    expect(f.previous!.steps.map((s) => s.count)).toEqual([0, 0]);
    // No one identified themselves, so a user-based funnel is empty.
    expect((await week().funnel(steps, 7, null, "user")).total_entered).toBe(0);
  });

  it("builds day cohorts and D1/D7/D30 retention", async () => {
    const r = await week().retention("day", "visitor", 8);
    expect(r.cohorts).toEqual([
      { cohort: "2026-11-03", size: 1, values: [1, 0, 0, 0, 0, 0, 0, 1] },
      { cohort: "2026-11-04", size: 1, values: [1, 0, 0, 0, 0, 0, 0, 0] },
    ]);
    expect(r.summary).toEqual({ d1: 0, d7: 50, d30: null });
  });

  it("finds navigation paths", async () => {
    const j = await week().journeys("/pricing");
    expect(j.top_paths).toEqual(
      expect.arrayContaining([
        { path: ["/", "/pricing"], sessions: 1 },
        { path: ["/pricing"], sessions: 1 },
      ]),
    );
    expect(j.page).toMatchObject({ path: "/pricing", next: [{ path: "(exit)", count: 2 }], exit_count: 2 });
    expect(j.page!.previous.map((p) => p.path).sort()).toEqual(["(entrance)", "/"]);
  });
});

describe("performance and heatmaps", () => {
  it("summarises web vitals and errors", async () => {
    const p = await week().performance();
    expect(p.vitals.lcp).toEqual({ p75: 4500, good_pct: 0, needs_pct: 50, poor_pct: 50, samples: 2 });
    expect(p.vitals.cls.samples).toBe(0);
    expect(p.errors).toEqual([{ message: "TypeError: x is undefined", source: "app.js", count: 1, crashes: 0, sessions: 1, last_seen: expect.any(String) }]);
    expect(p.app).toBeNull();
  });

  it("merges heat for a page and device, fetching only days that have it", async () => {
    const src = source();
    const a = week(src);
    const pagesList = await a.heatmapPages("desktop");
    expect(pagesList).toEqual(
      expect.arrayContaining([
        { path: "/", pageviews: 1, clicks: 0, has_snapshot: false, scrolls: true },
        { path: "/pricing", pageviews: 1, clicks: 1, has_snapshot: false, scrolls: true },
      ]),
    );
    const c = await a.clicks("/pricing", "desktop");
    expect(c.total_clicks).toBe(1);
    expect(c.points[0]).toMatchObject({ x: 600, y: 900, doc_w: 1280, ex: 0.5, ey: 0.5, count: 1, selector: "button#buy" });
    expect(c.top_elements[0]).toMatchObject({ selector: "button#buy", text: "Buy now", clicks: 1, pct: 100 });
    expect(src.requests.filter((r) => r.startsWith("heat"))).toEqual(["heat /pricing 2026-11-03"]);
    const s = await a.scrolls("/pricing", "desktop");
    expect(s.pageviews).toBe(1);
    expect(s.buckets.find((b) => b.depth_pct === 50)!.reached_pct).toBe(100);
    expect(s.buckets.find((b) => b.depth_pct === 55)!.reached_pct).toBe(0);
  });

  it("uses a recorded snapshot of the page as heatmap background", async () => {
    const E = visit({ vid: "v9", start: T("2026-11-05T10:00:00Z") }, [[0, "$pageview", undefined, "https://shop.test/pricing"]], 2);
    const src = source([E]);
    const t0 = T("2026-11-05T10:00:00Z");
    src.replays.set(
      E.record.id,
      await encodeFrame(0, [
        { type: EventType.Meta, timestamp: t0, data: { v: 1, href: "https://shop.test/pricing?x=1", width: 1200, height: 900 } },
        { type: EventType.Snapshot, timestamp: t0 + 1, data: {} },
        { type: EventType.Mutation, timestamp: t0 + 100, data: {} },
        { type: EventType.Mutation, timestamp: t0 + 3000, data: {} },
      ]),
    );
    const snap = await week(src).snapshot("/pricing", "desktop");
    expect(snap).toMatchObject({ session_id: E.record.id, doc_w: 1200 });
    expect(snap.events.map((e) => e.type)).toEqual([EventType.Meta, EventType.Snapshot, EventType.Mutation]);
    expect(snapshotFrom(snap.events as ReplayEvent[], "/other")).toBeNull();
    await expect(week(src).snapshot("/pricing", "mobile")).rejects.toMatchObject({ status: 404 });
  });
});

describe("insights and rules engine", () => {
  it("generates insights without inventing anything on small samples", async () => {
    const r = await generateInsights(week());
    expect(r.insights).toEqual([]);
    expect(r.range).toMatchObject({ from: "2026-11-02T00:00:00.000Z", to: "2026-11-09T00:00:00.000Z" });
  });

  it("answers from tool results with evidence", async () => {
    expect(route("Why did conversion change?").map(([n]) => n)).toEqual(["get_overview", "get_conversion_by_dimension", "get_timeseries"]);
    const r = await askRules(week(), "Why did conversion change?");
    expect(r.mode).toBe("rules");
    expect(r.evidence.map((e) => e.tool)).toEqual(["get_overview", "get_conversion_by_dimension", "get_timeseries"]);
    expect(r.answer_markdown).toContain("**Conversion by channel:** best `organic_search` at 100%");
    expect(r.facts.find((f) => f.label === "Unique visitors")!.value).toBe("2 (prev 1, 100% change)");
    const frustration = await askRules(week(), "Where do mobile users struggle?");
    expect(frustration.sessions[0].session_id).toBe(B.record.id);
  });
});
