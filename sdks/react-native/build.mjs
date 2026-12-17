// Compiles src/ to dist/ as plain CommonJS files, one per source file. Nothing is bundled: Metro has to see each
// require() exactly where it is, or it cannot leave out the optional ones (src/optional.ts).
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const file = "src/version.ts";
const text = readFileSync(file, "utf8");
const fixed = text.replace(/SDK_VERSION = "[^"]*"/, `SDK_VERSION = "${version}"`);
if (fixed !== text) writeFileSync(file, fixed);

rmSync("dist", { recursive: true, force: true });
const tsc = createRequire(import.meta.url).resolve("typescript/package.json").replace(/package\.json$/, "bin/tsc");
execFileSync(process.execPath, [tsc, "-p", "tsconfig.build.json"], { stdio: "inherit" });

// The web tracker travels along, for apps that also run in a browser.
const tracker = "../../sdk/dist/index.cjs";
if (!existsSync(tracker)) throw new Error("Build the web tracker first: npm run build --prefix ../../sdk");
copyFileSync(tracker, "dist/web-tracker.js");
writeFileSync("dist/web-tracker.js", readFileSync("dist/web-tracker.js", "utf8").replace(/\n?\/\/# sourceMappingURL=.*\s*$/, "\n"));

// Every optional require must stand directly in a try block, or apps without that module cannot be built.
const optional = readFileSync("dist/optional.js", "utf8");
const all = optional.match(/require\("[^"]+"\)/g) ?? [];
const guarded = optional.match(/try \{\s*return (?:main\()?require\("[^"]+"\)/g) ?? [];
if (!all.length || all.length !== guarded.length) throw new Error(`optional.js: ${guarded.length} of ${all.length} requires are inside try`);
console.log(`built @insightflow/react-native ${version}`);
