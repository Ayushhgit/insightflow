/**
 * UI verification: the dashboard renders the data produced by 1-visitors.spec.ts from the live API.
 * Fails on any API error response, uncaught page error, or error-state panel.
 */
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const state = JSON.parse(readFileSync(new URL("../.state.json", import.meta.url), "utf8"));
const APP = process.env.APP_URL || "http://localhost:5173";
const API = process.env.API_URL || "http://localhost:8000";

function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    if (r.url().startsWith(API) && r.status() >= 400) problems.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return problems;
}

async function login(page: Page) {
  await page.goto(`${APP}/login`);
  await page.fill("#email", state.email);
  await page.fill("#password", state.password);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 });
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(300);
  await expect(page.locator("[role=alert]")).toHaveCount(0);
}

const ROUTES = ["/overview", "/traffic", "/engagement", "/sessions", "/heatmaps", "/events", "/funnels", "/retention", "/journeys", "/performance", "/ai", "/dashboards", "/settings"];

test.describe.serial("dashboard", () => {
  test("every section loads real data without errors", async ({ page }) => {
    const problems = watch(page);
    await login(page);
    for (const r of ROUTES) {
      await page.goto(`${APP}${r}?project=${state.projectId}`);
      await settle(page);
      await page.screenshot({ path: `test-results/dashboard${r.replace(/\//g, "-")}.png`, fullPage: true });
    }
    expect(problems).toEqual([]);
  });

  test("overview shows the simulated visitors; sessions list links to a replay", async ({ page }) => {
    const problems = watch(page);
    await login(page);
    const overview = await fetch(`${API}/analytics/overview?project_id=${state.projectId}`, { headers: { Authorization: `Bearer ${state.token}` } }).then((r) => r.json());
    await page.goto(`${APP}/overview?project=${state.projectId}`);
    await settle(page);
    await expect(page.getByText(String(overview.metrics.pageviews.value), { exact: true }).first()).toBeVisible();

    const list = await fetch(`${API}/analytics/sessions?project_id=${state.projectId}&page_size=100`, { headers: { Authorization: `Bearer ${state.token}` } }).then((r) => r.json());
    const withReplay = list.items.find((s: any) => s.has_replay);
    expect(withReplay).toBeTruthy();
    await page.goto(`${APP}/sessions/${withReplay.session_id}?project=${state.projectId}`);
    await settle(page);
    await expect(page.locator("iframe").first()).toBeAttached({ timeout: 15_000 }); // replay player renders the page in a sandboxed iframe
    // The recorded page is rebuilt from our own snapshot format: its header text must be there.
    await expect(page.frameLocator("iframe").first().locator("body")).toContainText("Northwind Gear", { timeout: 15_000 });
    await page.getByRole("button", { name: "Play" }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByRole("button", { name: "Pause" }).or(page.getByRole("button", { name: "Play" }))).toBeVisible();
    await page.screenshot({ path: "test-results/dashboard-session-replay.png", fullPage: true });
    expect(problems).toEqual([]);
  });

  test("heatmap draws on a canvas over the captured page", async ({ page }) => {
    const problems = watch(page);
    await login(page);
    await page.goto(`${APP}/heatmaps?project=${state.projectId}`);
    await settle(page);
    await expect(page.locator("canvas").first()).toBeAttached({ timeout: 15_000 });
    await expect(page.frameLocator("iframe").first().locator("#hero-cta")).toBeAttached({ timeout: 15_000 });
    await page.screenshot({ path: "test-results/dashboard-heatmap.png", fullPage: true });
    expect(problems).toEqual([]);
  });
});
