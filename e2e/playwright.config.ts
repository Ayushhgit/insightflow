import { defineConfig } from "@playwright/test";

// Runs against the Cloudflare app (Worker + Durable Objects + D1 + dashboard). Locally that is `cf dev` on port 5190;
// set APP_URL to test a deployed copy instead.
const APP = process.env.APP_URL || "http://localhost:5190";
const local = /^http:\/\/(localhost|127\.0\.0\.1)/.test(APP);

export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  globalSetup: "./global-setup.ts",
  // One tsconfig for every loaded file, so the dashboard engine sources resolve their "@/..." imports.
  tsconfig: "./tsconfig.json",
  use: { baseURL: "http://localhost:8090", trace: "retain-on-failure" },
  webServer: [
    { command: "node serve-testsite.mjs", url: "http://localhost:8090/index.html", reuseExistingServer: true },
    ...(local
      ? [{ command: "npx --prefix ../app cf dev -- --port 5190 --strictPort", cwd: "../app", url: `${APP}/api/health`, reuseExistingServer: true, timeout: 180_000 }]
      : []),
  ],
});
