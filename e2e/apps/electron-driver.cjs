// Runs inside Electron around the example's own main script (see play-electron.mjs).
const { app, BrowserWindow } = require("electron");
const { writeFileSync } = require("node:fs");
const path = require("node:path");

const { IF_FOLDER: folder, IF_PART: part, IF_SHOTS: shots } = process.env;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

require(path.join(folder, "electron/main.cjs"));

async function play(win) {
  const page = win.webContents;
  page.on("console-message", (e) => console.log(`[page] ${e.message}`));
  page.on("render-process-gone", (_e, d) => console.log(`the window's process is gone: ${d.reason}`));
  let n = part === "first" ? 0 : 50;
  const shot = async (name) => {
    if (!shots) return;
    const file = path.join(shots, `${String(++n).padStart(2, "0")}-${name}.png`);
    for (let i = 0; i < 5; i++) {
      try {
        return writeFileSync(file, (await page.capturePage()).toPNG());
      } catch (e) {
        console.log(`no picture yet: ${e.message}`); // without a graphics card, Chromium sometimes has none ready
        await wait(500);
      }
    }
  };
  const place = async (id) => {
    for (let i = 0; i < 100; i++) {
      const at = await page.executeJavaScript(
        `(() => { const e = document.getElementById(${JSON.stringify(id)}); if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`,
      );
      if (at) return at;
      await wait(200);
    }
    throw new Error(`#${id} is not in the window`);
  };
  const click = async (id, times = 1) => {
    const at = await place(id);
    for (let i = 0; i < times; i++) {
      page.sendInputEvent({ type: "mouseDown", ...at, button: "left", clickCount: 1 });
      page.sendInputEvent({ type: "mouseUp", ...at, button: "left", clickCount: 1 });
      await wait(120);
    }
    await wait(1500);
    await shot(id);
  };

  await place("product-filter-coffee");
  await wait(3000);
  await shot("home");
  if (part === "first") {
    await click("product-filter-coffee");
    await wait(2000);
    await click("add-to-cart");
    await click("size-guide", 4);
    await click("back");
    await click("open-cart");
    await click("coupon");
    for (const keyCode of "SECRET123") page.sendInputEvent({ type: "char", keyCode });
    await wait(1000);
    await shot("typed");
    await click("checkout");
    await click("sign-in");
    win.hide(); // what "close to tray" does
    await wait(6000);
    win.show();
    await wait(1500);
    await click("break-things");
    await wait(2500);
  } else {
    win.hide();
    await wait(4000);
  }
}

app.on("browser-window-created", (_e, win) => {
  win.webContents.once("did-finish-load", () => {
    play(win).then(
      () => console.log(`played ${part}`),
      (e) => {
        console.error(e);
        process.exit(1);
      },
    );
  });
});
