import { defineConfig } from "@playwright/test";

// Checks what an app SDK sent to a running server. Order: `node apps/setup.mjs`, play the Corner Shop scenario on a
// device (apps/README.md), then `npx playwright test -c playwright.apps.config.ts`.
export default defineConfig({
  testDir: "./apps",
  testMatch: "*.spec.ts",
  timeout: 90_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  outputDir: "./test-results/apps",
  tsconfig: "./tsconfig.json",
  use: { trace: "retain-on-failure" },
});
