import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

// Dashboard analytics engine tests: plain Node, session records built by the Worker's own sessionizer.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@insightflow/replay": fileURLToPath(new URL("../sdk/src/replay/index.ts", import.meta.url)),
    },
  },
  test: {
    include: ["test/engine/**/*.test.ts"],
    environment: "node",
  },
});
