// Plays the Corner Shop scenario (README.md) in the Electron example: in a real window, with real mouse and key events.
// Usage: node e2e/apps/play-electron.mjs <folder made by examples/web-app/create.mjs> [--shots folder]
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const folder = path.resolve(process.argv[2] ?? "");
const i = process.argv.indexOf("--shots");
const shots = i > 0 ? path.resolve(process.argv[i + 1]) : "";
if (shots) mkdirSync(shots, { recursive: true });
const electron = createRequire(path.join(folder, "package.json"))("electron");
const driver = fileURLToPath(new URL("./electron-driver.cjs", import.meta.url));
const profile = mkdtempSync(path.join(tmpdir(), "if-electron-"));

/** Runs one part of the scenario. The first one ends like a crash: the process is killed without a warning. */
function play(part) {
  return new Promise((resolve, reject) => {
    const args = [driver, `--user-data-dir=${profile}`, ...(process.platform === "linux" ? ["--no-sandbox"] : [])];
    const child = spawn(electron, args, { env: { ...process.env, IF_FOLDER: folder, IF_PART: part, IF_SHOTS: shots }, stdio: ["ignore", "pipe", "inherit"] });
    const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
    let played = false;
    child.stdout.on("data", (d) => {
      process.stdout.write(d);
      if (!played && String(d).includes(`played ${part}`)) {
        played = true;
        child.kill("SIGKILL");
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (played) resolve();
      else reject(new Error(`Electron ended with ${code} before the "${part}" part was played`));
    });
  });
}

await play("first");
await new Promise((r) => setTimeout(r, 1500));
await play("second");
console.log("played");
