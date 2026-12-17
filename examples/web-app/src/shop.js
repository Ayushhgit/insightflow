/** Corner Shop as web pages inside an app. The same files run in Electron, Capacitor, Cordova, Tauri or any WebView. */
import InsightFlow from "@insightflow/tracker";
import "@insightflow/tracker/recorder";
import { version } from "../package.json";
import { host, projectId } from "./insightflow.json";

InsightFlow.init({
  projectId,
  apiHost: host,
  app: { id: "dev.insightflow.cornershop", version, build: "45", startedAt: window.appInfo?.startedAt },
  debug: true,
});

const products = [
  { id: "filter-coffee", name: "Filter coffee", price: "₹180", about: "Slow dripped through a brass filter, with hot milk on the side. Served in a steel tumbler." },
  { id: "masala-chai", name: "Masala chai", price: "₹120", about: "Boiled with ginger, cardamom and a little too much sugar." },
];

const cup = (size) => `
  <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M17 8h1a4 4 0 1 1 0 8h-1" /><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" /><path d="M6 2v2M10 2v2M14 2v2" />
  </svg>`;
const back = `<button class="back" id="back">‹ Back</button>`;

/** Each screen: its HTML, and what its buttons do. */
const screens = {
  home: () => ({
    html: `
      <h1>Corner Shop</h1>
      <p class="loyalty" data-if-mask>Loyalty card 4921 8830 1177</p>
      ${products.map((p) => `<button class="row" id="product-${p.id}"><span class="thumb ${p.id}">${cup(28)}</span><span>${p.name}</span><span>${p.price}</span></button>`).join("")}
      <button id="open-cart">Cart</button>`,
    does: { ...Object.fromEntries(products.map((p) => [`product-${p.id}`, () => go(`/product/${p.id}`)])), "open-cart": () => go("/cart") },
  }),
  product: (id) => {
    const p = products.find((x) => x.id === id) ?? products[0];
    let inCart = 0;
    return {
      html: `
        ${back}
        <div class="hero ${p.id}">${cup(56)}</div>
        <h1>${p.name}</h1>
        <p>${p.price}</p>
        <p>${p.about}</p>
        <p id="in-cart">In cart: 0</p>
        <button id="add-to-cart">Add to cart</button>
        <button id="size-guide" class="quiet">Size guide</button>`,
      does: { "add-to-cart": () => (document.getElementById("in-cart").textContent = `In cart: ${++inCart}`) },
    };
  },
  cart: () => ({
    html: `
      ${back}
      <h1>Your cart</h1>
      <div class="row"><span>${products[0].name}</span><span>${products[0].price}</span></div>
      <input id="coupon" placeholder="Coupon code" autocapitalize="characters" autocomplete="off" />
      <button id="checkout">Checkout</button>
      <p id="status" role="status"></p>
      <button id="sign-in" class="quiet">Sign in</button>
      <button id="break-things" class="quiet">Break things</button>`,
    does: {
      checkout: () => {
        InsightFlow.track("checkout_started", { items: 1, total: 180, currency: "INR" });
        document.getElementById("status").textContent = "Order placed";
      },
      "sign-in": () => InsightFlow.identify("user-42", { plan: "pro" }),
      "break-things": () => {
        throw new Error("Cart total is not a number");
      },
    },
  }),
};

const go = (path) => {
  location.hash = path;
};

function show() {
  const [, name, id] = location.hash.split("/");
  const screen = (screens[name] ?? screens.home)(id);
  const main = document.getElementById("screen");
  main.innerHTML = screen.html;
  for (const [button, f] of Object.entries({ back: () => history.back(), ...screen.does })) document.getElementById(button)?.addEventListener("click", f);
}
addEventListener("hashchange", show);
show();
