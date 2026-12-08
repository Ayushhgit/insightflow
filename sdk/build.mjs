import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";

const common = { bundle: true, target: ["es2018"], sourcemap: true, legalComments: "none", logLevel: "warning" };

await Promise.all([
  // Script-tag tracker (small, no rrweb)
  build({ ...common, entryPoints: ["src/snippet.ts"], outfile: "dist/tracker.js", format: "iife", minify: true }),
  // Lazily loaded replay recorder (rrweb)
  build({ ...common, entryPoints: ["src/recorder.ts"], outfile: "dist/recorder.js", format: "iife", minify: true }),
  // npm package
  build({ ...common, entryPoints: ["src/index.ts"], outfile: "dist/index.mjs", format: "esm", platform: "browser" }),
  build({ ...common, entryPoints: ["src/index.ts"], outfile: "dist/index.cjs", format: "cjs", platform: "browser" }),
]);

for (const f of ["tracker.js", "recorder.js"]) {
  const buf = readFileSync(`dist/${f}`);
  console.log(`${f}: ${(buf.length / 1024).toFixed(1)} KB, ${(gzipSync(buf).length / 1024).toFixed(1)} KB gzip`);
}
