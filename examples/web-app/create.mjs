// Creates a runnable Corner Shop app from the web pages in this folder, with the tracker of this repository.
// Usage: node examples/web-app/create.mjs electron|capacitor <folder> --key if_… --host https://… [--platform ios]
// Then: npm start (Electron), or npx cap run android|ios (Capacitor).
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [kind, folder] = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
if (!["electron", "capacitor"].includes(kind) || !folder) throw new Error("usage: create.mjs electron|capacitor <folder> --key if_… --host https://…");
const projectId = arg("key", process.env.IF_KEY);
const host = arg("host", process.env.IF_HOST);
if (!projectId || !host) throw new Error("--key and --host are missing");
const here = path.dirname(fileURLToPath(import.meta.url));
const sdk = path.resolve(here, "../../sdk");
const target = path.resolve(folder);
if (existsSync(target)) throw new Error(`${target} exists already`);
const run = (cmd, cwd = target) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, CI: "1" } });

mkdirSync(target, { recursive: true });
for (const f of ["www", "src", ...(kind === "electron" ? ["electron"] : [])]) cpSync(path.join(here, f), path.join(target, f), { recursive: true });
const page = path.join(target, "www/index.html");
writeFileSync(page, readFileSync(page, "utf8").replace("__HOST__", host));
writeFileSync(path.join(target, "src/insightflow.json"), JSON.stringify({ projectId, host }));
writeFileSync(
  path.join(target, "package.json"),
  JSON.stringify(
    {
      name: "corner-shop",
      version: "1.2.3",
      private: true,
      main: "electron/main.cjs",
      scripts: { build: "esbuild src/shop.js --bundle --outfile=www/bundle.js", ...(kind === "electron" ? { start: "npm run build && electron ." } : {}) },
    },
    null,
    2,
  ),
);

run("npm run build", sdk);
const tarball = path.join(sdk, execSync("npm pack --silent", { cwd: sdk }).toString().trim().split("\n").pop());
const platform = arg("platform", "android");
const shell = kind === "electron" ? "electron" : `@capacitor/core @capacitor/cli @capacitor/app @capacitor/${platform}`;
run(`npm install --no-audit --no-fund "${tarball}" esbuild ${shell}`);
rmSync(tarball, { force: true });
run("npm run build");

if (kind === "capacitor") {
  const config = { appId: "dev.insightflow.cornershop", appName: "Corner Shop", webDir: "www" };
  // Only for a server without https, such as a development server: its pages then have to be http as well.
  if (host.startsWith("http:")) config.server = { androidScheme: "http", cleartext: true };
  writeFileSync(path.join(target, "capacitor.config.json"), JSON.stringify(config, null, 2));
  run(`npx cap add ${platform}`);
  if (platform === "ios" && host.startsWith("http:")) {
    // iOS, too, refuses plain http unless the app allows it for the machine it runs on.
    const plist = path.join(target, "ios/App/App/Info.plist");
    const s = readFileSync(plist, "utf8");
    if (!s.includes("NSAllowsLocalNetworking")) {
      const allow = "\t<key>NSAppTransportSecurity</key>\n\t<dict>\n\t\t<key>NSAllowsLocalNetworking</key>\n\t\t<true/>\n\t</dict>\n";
      writeFileSync(plist, s.replace(/<\/dict>\s*<\/plist>\s*$/, `${allow}</dict>\n</plist>\n`));
    }
  }
}
console.log(`\nCorner Shop is ready in ${target}`);
