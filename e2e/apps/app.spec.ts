/**
 * What every app SDK must deliver, checked against the real server with the dashboard's own engine.
 *
 * The scenario (README.md) is the same on every platform: open Corner Shop, look at a coffee, add it to the cart, tap
 * "Size guide" four times in frustration, go back, open the cart, type a coupon, check out, sign in, leave the app for
 * a few seconds, come back, hit a bug, then kill the app and open it again.
 */
import { pbkdf2Sync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { decodeReplay, EventType, type ReplayEvent } from "@insightflow/replay";
import { dayOf, pathOf, type LogEvent, type SessionRecord } from "../../app/shared/model";
import { APP, HttpSource, today } from "../engine";

const PLATFORM = process.env.IF_PLATFORM || "android";
const FRAMEWORK = process.env.IF_FRAMEWORK || "android";
/** How the SDK draws screens: "image" (screenshots), "elements" (view tree) or "none". */
const PICTURES = process.env.IF_PICTURES || "image";
const SCREENS = (process.env.IF_SCREENS || "Home,Product,Cart").split(",");
const [HOME, PRODUCT, CART] = SCREENS.map((s) => (s.startsWith("/") ? s : `/${s}`));
const APP_ID = process.env.IF_APP_ID || "dev.insightflow.cornershop";
/** "0" for a program without a window, such as a command-line tool. */
const DISPLAY = process.env.IF_DISPLAY !== "0";
/** Seconds the scenario leaves the app in the background. */
const AWAY_S = Number(process.env.IF_AWAY_S || 6);
const SHOTS = fileURLToPath(new URL("../test-results/app-pictures/", import.meta.url));

const state = JSON.parse(readFileSync(new URL("./.state.json", import.meta.url), "utf8")) as {
  email: string;
  password: string;
  token: string;
  projectId: string;
  startedAt: number;
};
const src = new HttpSource(state.projectId, state.token);

let rec: SessionRecord;
let log: LogEvent[];
let replay: ReplayEvent[] = [];
const named = (name: string) => log.filter((e) => e.event === name);

let sessions: SessionRecord[] = [];

test.beforeAll(async () => {
  // Building an app can take longer than the token from setup.mjs lives: sign in again (same derivation as app/shared/kdf.ts).
  const password = "pbkdf2-sha256:" + pbkdf2Sync(state.password, `insightflow:v1:${state.email}`, 600_000, 32, "sha256").toString("base64");
  const signIn = await fetch(`${APP}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: state.email, password }) });
  if (!signIn.ok) throw new Error(`sign-in → ${signIn.status}`);
  src.token = ((await signIn.json()) as { access_token: string }).access_token;
  const load = async () => (await src.days(dayOf(state.startedAt), dayOf(Date.now()))).flatMap((d) => d.sessions);
  // The last upload happens when the scenario leaves the app for good, so wait for the second cold start.
  const done = (s: SessionRecord[]) => s.length > 0 && s.reduce((n, x) => n + x.ev.filter((e) => e[1] === "$app_open").length, 0) >= 3;
  const until = Date.now() + 60_000;
  while (!done((sessions = await load())) && Date.now() < until) await new Promise((r) => setTimeout(r, 1500));
  if (!sessions.length) throw new Error("no session arrived");
  sessions.sort((a, b) => a.s - b.s);
  const got = (await src.session(sessions[0].id, dayOf(sessions[0].s)))!;
  rec = got.record;
  log = [...got.log].sort((a, b) => a.timestamp - b.timestamp);
  const raw = rec.rp ? await src.replay(rec.id, dayOf(rec.s)) : null;
  if (raw) replay = await decodeReplay(raw);
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(`${SHOTS}${FRAMEWORK}-session.json`, JSON.stringify({ rec, log }, null, 1));
});

test("one person, one visit, across a restart of the app", async () => {
  expect(new Set(sessions.map((s) => s.vid)).size, "the visitor id must survive a restart").toBe(1);
  expect(sessions.map((s) => s.id), "a restart within 30 minutes continues the session").toHaveLength(1);
  expect(rec.nw).toBe(1);
  expect(rec.dx?.vn ?? 1).toBe(1);
  expect(log[0].event, "opening the app comes before the first screen").toBe("$app_open");
  const opens = named("$app_open").map((e) => e.props?.cold);
  expect(opens.filter((c) => c === true), "two cold starts").toHaveLength(2);
  expect(opens.filter((c) => c === false).length, "one return from the background").toBeGreaterThanOrEqual(1);
});

test("the app, its version and the device", async () => {
  expect(rec.ax).toMatchObject({ pl: PLATFORM, id: APP_ID, fw: FRAMEWORK, v: "1.2.3", b: "45" });
  expect(rec.ax?.sdk).toMatch(/^\d+\.\d+\.\d+/);
  expect(rec.br).toBe("1.2.3");
  if (PLATFORM === "android" || PLATFORM === "ios") {
    expect(rec.dv).toBe("mobile");
    expect(rec.os).toBe(PLATFORM === "ios" ? "iOS" : "Android");
    expect(rec.dx?.mdl).toBeTruthy();
  }
  if (PLATFORM !== "linux") expect(rec.dx?.osv ?? rec.dx?.uosv).toMatch(/^\d/); // browsers do not tell the version of a Linux system
  if (DISPLAY) {
    expect(rec.dx).toMatchObject({ sc: expect.stringMatching(/^\d+x\d+$/), vp: expect.stringMatching(/^\d+x\d+$/) });
    expect(rec.dx?.dpr).toBeGreaterThan(0);
    expect(rec.dx?.ln).toBeTruthy();
    expect(rec.dx?.tz).toBeTruthy();
  }
  expect(rec.st, "time from process start to the first screen").toBeGreaterThan(0);
  expect(rec.st).toBeLessThan(120_000);
});

test("screens in the order they were seen, with the time spent on each", async () => {
  expect(rec.pv.map((p) => p.p)).toEqual([HOME, PRODUCT, HOME, CART, HOME]);
  expect(pathOf(rec.eu)).toBe(HOME);
  for (const p of rec.pv.slice(0, 3)) expect(p.en, `time on ${p.p}`).toBeGreaterThan(500);
  const r = await today(src).pages();
  expect(r.pages.find((p) => p.path === HOME)?.pageviews).toBe(3);
});

test("time away from the app is not counted", async () => {
  const bg = named("$app_background")[0];
  const back = named("$app_open").find((e) => e.timestamp > bg.timestamp)!;
  expect(back.props?.cold).toBe(false);
  const away = back.timestamp - bg.timestamp;
  expect(away).toBeGreaterThan(AWAY_S * 600);
  expect(rec.en).toBeGreaterThan(8_000);
  expect(rec.en).toBeLessThan(rec.e - rec.s - away + 1500);
});

test("taps, with the label of what was tapped, and rage taps", async () => {
  const taps = named("$click").map((e) => String(e.props?.text ?? ""));
  expect(taps.filter((t) => t.includes("Add to cart"))).toHaveLength(1);
  expect(taps.filter((t) => t.includes("Size guide"))).toHaveLength(4);
  expect(taps.some((t) => t.includes("Checkout"))).toBe(true);
  expect(rec.n.rage).toBe(1);
  expect(rec.el.find((e) => e[3] === "r")?.[1]).toContain("Size guide");
  const add = named("$click").find((e) => String(e.props?.text).includes("Add to cart"))!.props!;
  expect(add.selector).toBeTruthy();
  for (const k of ["ex", "ey"] as const) {
    expect(add[k] as number).toBeGreaterThanOrEqual(0);
    expect(add[k] as number).toBeLessThanOrEqual(1);
  }
  const device = rec.dv;
  const heat = await today(src).clicks(PRODUCT, device);
  expect(heat.total_clicks).toBeGreaterThanOrEqual(5);
  expect(heat.points[0].doc_w).toBeGreaterThan(100);
});

test("custom events, conversions and the signed-in user", async () => {
  expect(named("checkout_started")[0]?.props).toEqual({ items: 1, total: 180, currency: "INR" });
  expect(rec.uid).toBe("user-42");
  const o = await today(src).overview(false);
  expect(o.metrics.conversion_rate.value).toBe(100);
});

test("the bug people ran into", async () => {
  expect(rec.n.err).toBeGreaterThanOrEqual(1);
  expect(rec.er.map((e) => e[0]).join("\n")).toContain("Cart total is not a number");
});

test("typed text and masked content never leave the device", async () => {
  const everything = JSON.stringify([rec, log, replay]);
  expect(everything).not.toContain("SECRET123");
  expect(everything).not.toContain("4921 8830");
  // Four digits turn up in base64 pictures and inside timestamps by chance: the short check reads everything but the
  // pictures, and looks for the digits standing on their own.
  expect(everything.replace(/data:image\/[a-z]+;base64,[^"]+/g, "")).not.toMatch(/(?<![0-9A-Za-z+/])4921(?![0-9])/);
});

test("pictures of every screen, for heatmaps and replay", async () => {
  test.skip(PICTURES === "none", "this SDK sends no pictures");
  expect(rec.rp).toBeGreaterThan(0);
  expect(replay.slice(0, 2).map((e) => e.type)).toEqual([EventType.Meta, EventType.Snapshot]);
  const metas = replay.filter((e) => e.type === EventType.Meta).map((e) => pathOf((e.data as { href: string }).href));
  for (const s of new Set([HOME, PRODUCT, CART])) expect(metas).toContain(s);
  expect(replay.some((e) => e.type === EventType.Click)).toBe(true);
  const restart = named("$app_open").filter((e) => e.props?.cold === true)[1].timestamp;
  expect(replay.some((e) => e.type === EventType.Snapshot && e.timestamp > restart), "recording goes on after a restart").toBe(true);
  for (const s of new Set([HOME, PRODUCT, CART])) {
    const snap = await today(src).snapshot(s, rec.dv);
    expect(snap.doc_w).toBeGreaterThan(100);
    if (PICTURES !== "image") continue;
    const uri = /"src":"(data:image\/(webp|jpeg|png);base64,[^"]+)"/.exec(JSON.stringify(snap.events));
    expect(uri, `picture of ${s}`).toBeTruthy();
    const bytes = Buffer.from(uri![1].split(",")[1], "base64");
    expect(bytes.byteLength).toBeGreaterThan(1000);
    writeFileSync(`${SHOTS}${FRAMEWORK}-${s.replace(/\W+/g, "_")}.${uri![2]}`, bytes);
  }
  if (PICTURES === "image") {
    // Every picture, for a look at what was covered.
    let n = 0;
    for (const m of JSON.stringify(replay).matchAll(/data:image\/(webp|jpeg|png);base64,([^"]+)/g)) {
      writeFileSync(`${SHOTS}${FRAMEWORK}-${String(n++).padStart(3, "0")}.${m[1]}`, Buffer.from(m[2], "base64"));
    }
    expect(n).toBeGreaterThan(4);
    const bytes = (await src.replay(rec.id, dayOf(rec.s)))!.byteLength;
    expect(bytes, "a short visit stays small").toBeLessThan(4_000_000);
  }
});

test("the dashboard shows it", async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, baseURL: APP });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await page.fill("#email", state.email);
  await page.fill("#password", state.password);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  const q = `project=${state.projectId}&range=today`;
  /** Opens a page, checks that it speaks of an app, and takes its picture. */
  const shot = async (url: string, name: string, settle = 2500, says: string[] = []) => {
    await page.goto(url);
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {}); // a dev server may still be reloading
    await page.waitForTimeout(settle);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    for (const text of says) await expect(page.getByText(text, { exact: true }).first(), `${name}: "${text}"`).toBeVisible();
    await expect(page.getByText(/page ?views?\b|visitors?\b/i), `${name} speaks of websites`).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}${FRAMEWORK}-dashboard-${name}.png`, fullPage: true });
  };
  await shot(`/overview?${q}`, "overview", 2500, ["Screen views", "App versions", "Crash-free sessions"]);
  await shot(`/sessions/${rec.id}?${q}`, "session", 5000, ["Opened the app"]);
  await shot(`/heatmaps?${q}&device=${rec.dv}&path=${encodeURIComponent(PRODUCT)}`, "heatmap", 4000);
  await shot(`/traffic?${q}`, "audience");
  await shot(`/performance?${q}`, "performance", 2500, ["Crash-free sessions", "By app version"]);
  expect(errors).toEqual([]);
  await ctx.close();
});
