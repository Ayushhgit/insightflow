// Plays the Corner Shop scenario with the any-language example client, to check the server, the dashboard and
// app.spec.ts itself without a device. Run after setup.mjs, with IF_KEY and IF_HOST set.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { InsightFlow } from "../../examples/any-language/insightflow.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const options = {
  projectId: process.env.IF_KEY,
  apiHost: process.env.IF_HOST || "http://localhost:5190",
  app: { id: "dev.insightflow.cornershop", version: "1.2.3", build: "45" },
  dataDir: mkdtempSync(path.join(tmpdir(), "if-node-")),
};

let app = new InsightFlow(options);
await app.start("Home", 640);
await wait(2000);
app.tap("#product-filter-coffee", "Filter coffee", 200, 300, 412, 915);
app.screen("Product", { id: "filter-coffee" });
await wait(2000);
app.tap("#add-to-cart", "Add to cart", 206, 700, 412, 915);
await wait(800);
for (let i = 0; i < 4; i++) app.tap("#size-guide", "Size guide", 206, 760, 412, 915);
app.track("$rageclick", { selector: "#size-guide", text: "Size guide", x: 206, y: 760, clicks: 4 });
await wait(1500);
app.screen("Home");
await wait(1500);
app.tap("#open-cart", "Cart", 380, 60, 412, 915);
app.screen("Cart");
await wait(1500);
app.tap("#checkout", "Checkout", 206, 800, 412, 915);
app.track("checkout_started", { items: 1, total: 180, currency: "INR" });
app.identify("user-42", { plan: "pro" });
await wait(1000);
await app.background();
await wait(6000);
await app.foreground();
await wait(1500);
app.error(new Error("Cart total is not a number"), true); // crash: the process dies without a clean shutdown
clearInterval(app.timer);

app = new InsightFlow(options);
await app.start("Home", 590);
await wait(2000);
await app.background();
clearInterval(app.timer);
console.log("played");
