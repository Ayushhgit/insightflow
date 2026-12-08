import { defineConfig } from "cf/config";

// Assets-only Worker serving the prebuilt dashboard (dist/). SPA fallback so client routes like /sessions/123 work.
export default defineConfig({
  worker: {
    name: "insightflow-dashboard",
    compatibilityDate: "2026-12-01",
    assets: { notFoundHandling: "single-page-application" },
  },
});
