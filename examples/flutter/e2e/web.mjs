// Opens the web build of Corner Shop in a phone's browser, visits two screens, leaves and comes back, and checks what
// reaches the server. The web differs most from the other platforms: no isolates, other numbers, minified names.
// Usage, from the folder e2e: node ../examples/flutter/e2e/web.mjs <web build> <folder for the results>
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const [build, out] = process.argv.slice(2).map((folder) => path.resolve(folder));
const { chromium, devices } = createRequire(`${process.cwd()}/`)("@playwright/test");
await mkdir(out, { recursive: true });

const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".otf": "font/otf", ".ttf": "font/ttf" };
const site = createServer(async (request, response) => {
  const file = path.join(build, new URL(request.url, "http://localhost").pathname.replace(/\/$/, "/index.html"));
  try {
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(0);

/** Takes an upload apart (docs/app-protocol.md). */
function read(body) {
  const end = body.indexOf("\n");
  const pictures = [];
  for (let at = end + 1; at < body.length; at += 8 + body.readUInt32BE(at + 4)) {
    assert.ok(body.readUInt32BE(at) & 0x80000000, "frames from a browser are not compressed");
    pictures.push(...JSON.parse(body.subarray(at + 8, at + 8 + body.readUInt32BE(at + 4)).toString()));
  }
  return { head: JSON.parse(body.subarray(0, end).toString()), pictures };
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
const uploads = [];
page.on("console", (message) => console.log(`[page] ${message.text()}`));
page.on("response", async (response) => {
  if (response.request().method() !== "POST" || !response.url().endsWith("/i")) return;
  const reply = await response.json().catch(() => null); // lost when the page is left at that moment
  uploads.push({ ...read(response.request().postDataBuffer()), status: response.status(), reply });
});

const events = () => uploads.flatMap((upload) => upload.head.e);
async function until(what, isTrue) {
  for (let i = 0; i < 120; i++) {
    if (isTrue()) return;
    await page.waitForTimeout(250);
  }
  await page.screenshot({ path: path.join(out, "stuck.png") });
  throw new Error(`no ${what}; events: ${events().map((event) => event.n)}`);
}
async function tap(name, x, y) {
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
}
const look = (state) =>
  page.evaluate((visibility) => {
    Object.defineProperty(document, "visibilityState", { value: visibility, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

const url = `http://localhost:${site.address().port}/?utm_source=poster&token=SECRET123`;
await page.goto(url);
await until("start", () => events().some((event) => event.n === "$app_open"));
await page.waitForTimeout(2000);
await page.screenshot({ path: path.join(out, "home.png") });
await tap("product", 206, 180);
await tap("back", 28, 28);
await tap("cart", 206, 316);
await look("hidden");
await until("goodbye", () => events().some((event) => event.n === "$app_background"));
await look("visible");
await until("return", () => events().some((event) => event.n === "$app_open" && event.pr.cold === false));

const first = uploads.length;
await page.goto(url);
await until("second start", () => uploads.slice(first).some((upload) => upload.head.e.some((event) => event.pr.cold === true)));
await browser.close();
site.close();

console.log(events().map((event) => `${event.n} ${event.url} ${JSON.stringify(event.pr)}`).join("\n"));
for (const { status, reply, head } of uploads) if (reply) assert.deepEqual([status, reply.accepted], [200, head.e.length]);
assert.deepEqual(Object.keys(uploads[0].head).sort(), ["e", "k", "t"], "the first upload says nothing about the visitor");
const visits = uploads.slice(1);
const { a, d, tz } = visits[0].head;
assert.partialDeepStrictEqual(a, { pl: "web", fw: "flutter", v: "1.2.3", b: "45" });
assert.ok(tz && d.sc && d.vp && d.dpr && d.ln, JSON.stringify({ tz, d }));
assert.equal(new Set(visits.map((upload) => upload.head.v)).size, 1, "one visitor, also after the page was loaded again");
assert.equal(new Set(events().map((event) => event.s)).size, 1, "one session");
const named = (name) => events().filter((event) => event.n === name);
assert.ok(named("$app_open")[0].pr.start_ms > 0);
assert.ok(named("$click").some((event) => event.pr.text.includes("Filter coffee")));
assert.ok(named("$pageview").some((event) => event.url.endsWith("/Cart")));
const text = JSON.stringify(uploads.map((upload) => [upload.head, upload.pictures]));
assert.ok(text.includes("utm_source=poster") && !text.includes("SECRET123") && !text.includes("4921 8830"));
const pictures = [...text.matchAll(/data:image\/(png|jpeg);base64,([^"\\]+)/g)];
assert.ok(pictures.length >= 4, `${pictures.length} pictures`);
let size = 0;
for (const [i, [, type, data]] of pictures.entries()) {
  const bytes = Buffer.from(data, "base64");
  size += bytes.length;
  await writeFile(path.join(out, `picture-${String(i).padStart(2, "0")}.${type}`), bytes);
}
console.log(`${pictures.length} pictures, ${Math.round(size / pictures.length / 1024)} KB on average`);
