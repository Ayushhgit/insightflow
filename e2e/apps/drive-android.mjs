// Plays the Corner Shop scenario (README.md) on an Android emulator or phone, from the outside, with adb: the way a person
// would use the app, without anything compiled into it.
// Usage: node e2e/apps/drive-android.mjs [--package dev.insightflow.cornershop] [--shots folder]
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const PKG = arg("package", "dev.insightflow.cornershop");
const SHOTS = arg("shots", null);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => adb("shell", cmd);

let step = 0;
function shot(name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const png = execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 64 * 1024 * 1024 });
  writeFileSync(path.join(SHOTS, `${String(++step).padStart(2, "0")}-${name}.png`), png);
}

/** What accessibility sees on the screen: every view with its text, id and bounds. */
function views() {
  for (let i = 0; i < 5; i++) {
    try {
      const xml = sh("uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; cat /sdcard/ui.xml");
      return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
        const at = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(n)?.[1] ?? "").replace(/&amp;/g, "&").replace(/&#10;/g, "\n");
        const [x1, y1, x2, y2] = (at("bounds").match(/\d+/g) ?? [0, 0, 0, 0]).map(Number);
        return { id: at("resource-id").split("/").pop(), text: at("text"), label: at("content-desc"), x: (x1 + x2) / 2, y: (y1 + y2) / 2, area: (x2 - x1) * (y2 - y1) };
      });
    } catch {
      /* the tree was changing; look again */
    }
  }
  return [];
}

/** The view with this id, or the smallest one showing this text. */
async function find(id, text, seconds = 25) {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const all = views();
    const hit =
      all.find((v) => v.id === id && v.area > 0) ??
      all.filter((v) => v.area > 0 && (v.text === text || v.label === text || v.label.split("\n").includes(text))).sort((a, b) => a.area - b.area)[0];
    if (hit) return hit;
    if (Date.now() > until) {
      shot(`missing-${id}`);
      throw new Error(`"${text}" (${id}) is not on the screen. Visible: ${all.map((v) => v.text || v.label || v.id).filter(Boolean).join(" | ").slice(0, 800)}`);
    }
    await wait(500);
  }
}

async function tap(id, text, times = 1) {
  const v = await find(id, text);
  const at = `${Math.round(v.x)} ${Math.round(v.y)}`;
  sh(Array(times).fill(`input tap ${at}`).join("; sleep 0.05; "));
  await wait(1500);
  shot(id);
}

// What a tap on the app's icon does. (`monkey -p` is shorter, but gives up when any other app hangs, as launchers do on a
// freshly booted emulator.)
const activity = sh(`cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${PKG}`).trim().split("\n").pop().trim();
const start = () => sh(`am start -W -f 0x10200000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${activity}`);

// No animations to wait for, and no "keeps stopping" dialog in the way of the next start.
sh("for s in window_animation_scale transition_animation_scale animator_duration_scale; do settings put global $s 0; done; settings put global hide_error_dialogs 1");
sh(`pm clear ${PKG}`);
start();
await find("product-filter-coffee", "Filter coffee", 120);
await wait(3000);
shot("home");
await tap("product-filter-coffee", "Filter coffee");
await find("add-to-cart", "Add to cart");
await wait(2000);
await tap("add-to-cart", "Add to cart");
await tap("size-guide", "Size guide", 4);
await wait(1000);
sh("input keyevent 4"); // back
await find("open-cart", "Cart");
await wait(1500);
await tap("open-cart", "Cart");
await tap("coupon", "Coupon code");
sh("input text SECRET123");
await wait(1200);
shot("typed");
sh("input keyevent 111"); // closes the keyboard
await wait(1200);
await tap("checkout", "Checkout");
await tap("sign-in", "Sign in");
sh("input keyevent 3"); // home screen
await wait(6000);
start();
await find("break-things", "Break things");
await wait(1500);
await tap("break-things", "Break things");
await wait(2500); // a crash report is written before the process ends
sh(`am force-stop ${PKG}`);
await wait(1000);
start();
await find("product-filter-coffee", "Filter coffee", 60);
await wait(3500);
shot("second-start");
sh("input keyevent 3");
await wait(4000);
console.log("played");
