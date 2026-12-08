import { defineConfig } from "@playwright/test";

// Requires the API at API_URL (default http://localhost:8000) with Postgres/ClickHouse/Redis running.
export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  globalSetup: "./global-setup.ts",
  use: { baseURL: "http://localhost:8090", trace: "retain-on-failure" },
  webServer: [
    { command: "node serve-testsite.mjs", url: "http://localhost:8090/index.html", reuseExistingServer: true },
    // Dashboard (Vite dev server) for the UI verification spec.
    { command: "npm --prefix ../frontend run dev -- --port 5173 --strictPort", url: "http://localhost:5173", reuseExistingServer: true, timeout: 120_000 },
  ],
});
