import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

/**
 * InsightFlow on Cloudflare: one Worker serves the dashboard (static assets), the tracker files, the ingest
 * endpoint (/i) and the API (/api/*). See docs/architecture.md.
 */
export default defineConfig({
  worker: {
    name: "insightflow",
    compatibilityDate: "2026-12-01",
    entrypoint,
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/i"],
    },
    exports: {
      ProjectDO: exports.durableObject({ storage: "sqlite" }),
      StoreDO: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      DB: bindings.d1({ name: "insightflow" }),
      PROJECTS: bindings.durableObject({ worker: "insightflow", exportName: "ProjectDO" }),
      STORES: bindings.durableObject({ worker: "insightflow", exportName: "StoreDO" }),
      /** HMAC key for access tokens. */
      JWT_SECRET: bindings.secret(),
      /** Server-side pepper mixed into stored password hashes. */
      PEPPER: bindings.secret(),
    },
    triggers: [triggers.scheduled({ schedule: "17 3 * * *" })],
  },
});
