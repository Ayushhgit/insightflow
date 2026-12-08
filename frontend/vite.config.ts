import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // InsightFlow replay engine (format + player), shared with the tracking SDK.
      "@insightflow/replay": fileURLToPath(new URL("../sdk/src/replay/index.ts", import.meta.url)),
    },
  },
  server: { port: 5173 },
  build: {
    chunkSizeWarningLimit: 1500,
  },
});
