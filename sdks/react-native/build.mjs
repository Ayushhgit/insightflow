// Compiles src/ to dist/ as plain CommonJS files, one per source file. Nothing is bundled: Metro has to see each
// require() exactly where it is, or it cannot leave out the optional ones (see src/optional.ts).
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// Nothing but React, React Native and fflate may be required outside optional/, and there only as the first thing in a try
// block at the top level. Anything else breaks apps without that module: see src/optional.ts.
const needed = /^(\.|react$|react-native$|fflate$)/;
for (const name of readdirSync("dist", { recursive: true }).map(String)) {
  if (!name.endsWith(".js") || name === "web-tracker.js") continue;
  const code = readFileSync(`dist/${name}`, "utf8");
  const others = [...code.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]).filter((m) => !needed.test(m));
  const guarded = [...code.matchAll(/^(?:}\n?catch[^{]*\{\n {4})?(?: {4})?try \{\n\s+exports\.\w+ = (?:\(0, main_1\.main\)\()?require\("([^"]+)"\)/gm)].map((m) => m[1]);
  if (/^optional[\\/]/.test(name) ? others.join() !== guarded.join() : others.length) throw new Error(`dist/${name} requires ${others.join(", ")}; safely: ${guarded.join(", ") || "none"}`);
}
console.log(`built @insightflow/react-native ${version}`);
