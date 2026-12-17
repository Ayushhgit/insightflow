// @vitest-environment jsdom
import { createElement, Fragment, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { Player } from "../../../sdk/src/replay/player";
import type { ReplayEvent } from "../../../sdk/src/replay/types";
import { findNavigation, nativeTag, pathTo } from "../src/fiber";
import { InsightFlowBlock, InsightFlowMask } from "../src/marks";
import { diff, isEmpty } from "../src/replay/diff";
import type { ElementNode, Node } from "../src/replay/format";
import { color, gradientCss } from "../src/replay/style";
import { drawScreen, isPublicImage } from "../src/replay/wireframe";
import { controlAt, selectorOf } from "../src/targets";
import { host, rectOf, Screen } from "./tree";

const options = { maskAllText: false, maskAllInputs: true, fontScale: 1, ios: false, rectOf };
const draw = (s: Screen, o = {}) => drawScreen(s.root, { ...options, ...o })!;
const textIn = (nodes: Node[]): string => nodes.map((n) => (n.t === 3 ? n.x : textIn(n.c))).join(" ");
const all = (nodes: Node[]): ElementNode[] => nodes.flatMap((n) => (n.t === 3 ? [] : [n, ...all(n.c)]));
const noop = () => {};

/** Like React Native's own: several components deep, with one native view. */
const Pressable = ({ children, box, ...p }: { children?: ReactNode; box: [number, number, number, number] } & Record<string, unknown>) =>
  createElement(PressableInner, p as never, createElement("RCTView", { box, testID: p.testID, accessibilityLabel: p.accessibilityLabel, style: p.style } as never, children));
const PressableInner = ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children);
(Pressable as unknown as { displayName: string }).displayName = "Pressable";

const app = (...children: ReactNode[]) => host("RCTView", [0, 0, 412, 915], { style: { flex: 1, backgroundColor: "#faf7f2" } }, ...children);

describe("drawing", () => {
  it("draws text, styles and positions relative to the surrounding view", () => {
    const s = new Screen(
      app(
        host(
          "RCTView",
          [20, 100, 372, 80],
          { style: [{ borderRadius: 12, borderWidth: 2, borderColor: "#ddd" }, { backgroundColor: "white" }] },
          host("RCTText", [36, 120, 200, 22], { style: { fontSize: 17, fontWeight: "600", color: "#222", fontFamily: "PlusJakartaSans_600SemiBold" } }, "Filter coffee"),
        ),
      ),
    );
    const p = draw(s);
    expect([p.width, p.height]).toEqual([412, 915]);
    const [root] = p.children as ElementNode[];
    const card = root.c[0] as ElementNode;
    expect(card.a.style).toContain("left:20px;top:100px;width:372px;height:80px;");
    expect(card.a.style).toContain("background:white;");
    expect(card.a.style).toContain("border-radius:12px;");
    const text = card.c[0] as ElementNode;
    expect(text.a.style).toContain("left:14px;top:18px;"); // inside the 2px border
    expect(text.a.style).toContain("font-size:17px;");
    expect(text.a.style).toContain("white-space:pre;");
    expect(textIn(p.children)).toBe("Filter coffee");
  });

  it("leaves room for the dashboard's font, which may be wider than the app's", () => {
    const hidden = { overflow: "hidden" }; // newer versions of React Native add it to every text
    const s = new Screen(
      app(
        host("RCTText", [300, 10, 40, 20], { style: hidden }, "₹180"),
        host("RCTText", [100, 40, 40, 20], { style: { ...hidden, textAlign: "center" }, numberOfLines: 1 }, "Cart"),
        host("RCTText", [100, 70, 40, 20], { style: { ...hidden, backgroundColor: "#eee" }, numberOfLines: 1 }, "New"),
        host("RCTText", [20, 100, 200, 44], { style: hidden }, "Two lines of text that fill their box"),
      ),
    );
    const [price, cart, badge, text] = all(draw(s).children).filter((e) => e.c[0]?.t === 3).map((e) => e.a.style);
    expect(price).toMatch(/^left:300px;top:10px;width:40px;/);
    expect(price).not.toContain("overflow");
    expect(cart).toMatch(/^left:97px;top:40px;width:46px;/);
    expect(cart).toContain("text-overflow:ellipsis;");
    expect(badge).toMatch(/^left:100px;top:70px;width:40px;/); // its box can be seen
    expect(text).toContain("white-space:pre-wrap;overflow:hidden;");
  });

  it("draws what is inside views that Android left out on the old architecture", () => {
    const s = new Screen(
      host(
        "RCTView",
        null,
        { pointerEvents: "box-none" },
        app(
          host("RCTView", null, { style: { flex: 1 } }, host("RCTText", [20, 120, 200, 22], null, "Filter coffee")),
          createElement(InsightFlowBlock, null, host("RCTView", null, { style: { padding: 8 } }, host("RCTText", [20, 200, 300, 40], null, "IBAN DE12"))),
        ),
      ),
    );
    const p = draw(s);
    expect([p.width, p.height]).toEqual([412, 915]);
    expect(textIn(p.children).trim()).toBe("Filter coffee");
    const box = all(p.children).find((e) => e.a.style?.includes("left:20px;top:200px;width:300px;height:40px;"));
    expect(box?.c).toEqual([]);
    expect(draw(new Screen(host("RCTView", null, null)))).toBeNull();
  });

  it("never draws typed text, and hides masked and blocked content", () => {
    const s = new Screen(
      app(
        host("AndroidTextInput", [20, 50, 300, 48], { text: "SECRET123", placeholder: "Coupon code" }),
        host("RCTSinglelineTextInputView", [20, 110, 300, 48], { placeholder: "E-mail", keyboardType: "email-address", text: "jo@example.com" }),
        host("AndroidTextInput", [20, 170, 300, 48], { placeholder: "Search" }),
        createElement(InsightFlowMask, null, host("RCTView", [20, 240, 300, 40], null, host("RCTText", [20, 240, 300, 20], null, "Loyalty card 4921 8830"))),
        createElement(InsightFlowBlock, null, host("RCTView", [20, 300, 300, 40], null, host("RCTText", [20, 300, 300, 20], null, "Balance 12,000"))),
        host("RCTView", [20, 350, 300, 40], { accessibilityLabel: "Pay", onClick: noop }, host("RCTText", [20, 350, 100, 20], null, "Pay now")),
      ),
    );
    const seen = JSON.stringify(draw(s));
    expect(seen).not.toMatch(/SECRET123|jo@example|4921|12,000|Loyalty/);
    expect(seen).toContain("•••••••••");
    expect(seen).toContain("Search");
    expect(seen).toContain("******* **** **** ****");
    expect(seen).toContain("Pay now");

    const open = JSON.stringify(draw(s, { maskAllInputs: false }));
    expect(open).toContain("SECRET123"); // the app's developer allowed it
    expect(open).not.toContain("jo@example"); // e-mail, phone and password fields stay hidden regardless

    const hidden = JSON.stringify(draw(s, { maskAllText: true }));
    expect(hidden).not.toMatch(/Pay now|Search|"Pay"/);
  });

  it("draws icon fonts as squares and SVG icons as they are", () => {
    const s = new Screen(
      app(
        host("RCTText", [10, 10, 24, 24], { style: { fontFamily: "ionicons", fontSize: 24, color: "#f00" } }, ""),
        host(
          "RNSVGSvgViewAndroid",
          [50, 10, 24, 24],
          { vbWidth: 24, vbHeight: 24, minX: 0, minY: 0 },
          host("RNSVGGroup", null, { propList: ["stroke", "strokeWidth", "fill"], stroke: { type: 0, payload: -16777216 }, strokeWidth: 2, fill: null }, host("RNSVGPath", null, { d: "M3 6h18", fill: { type: 0, payload: -16777216 } })),
        ),
      ),
    );
    const p = draw(s);
    const els = all(p.children);
    expect(els.some((e) => e.g === "i")).toBe(true);
    expect(textIn(p.children).trim()).toBe("");
    const svg = els.find((e) => e.g === "svg")!;
    expect(svg).toMatchObject({ ns: 1, a: { viewBox: "0 0 24 24" } });
    const g = svg.c[0] as ElementNode;
    expect(g.a).toEqual({ fill: "none", stroke: "rgb(0,0,0)", "stroke-width": "2" });
    expect((g.c[0] as ElementNode).a).toEqual({ d: "M3 6h18" }); // native defaults do not override the group
  });

  it("shows public pictures only", () => {
    expect(isPublicImage("https://cdn.example.com/a.png")).toBe(true);
    for (const u of ["http://192.168.1.5:8081/assets/a.png", "http://localhost:8081/a.png", "file:///data/a.png", "asset_logo", "https://10.0.2.2/a.png"]) expect(isPublicImage(u)).toBe(false);
    const s = new Screen(app(host("RCTImageView", [0, 0, 50, 50], { source: [{ uri: "https://cdn.example.com/a.png" }], resizeMode: "contain" }), host("RCTImageView", [60, 0, 50, 50], { src: [{ uri: "asset_logo" }] })));
    const els = all(draw(s).children);
    expect(els.filter((e) => e.g === "img")).toHaveLength(1);
    expect(els.find((e) => e.g === "img")!.a).toMatchObject({ src: "https://cdn.example.com/a.png", style: expect.stringContaining("object-fit:contain") });
  });

  it("draws only what can be seen: the top screen of a stack, dialogs on top, nothing off screen", () => {
    const screenOf = (title: string, props = {}) =>
      host(
        "RNSScreen",
        [0, 0, 412, 915],
        props,
        host("RNSScreenContentWrapper", [0, 80, 412, 835], null, host("RCTText", [16, 100, 200, 20], null, `${title} body`)),
        host("RNSScreenStackHeaderConfig", null, { title, backgroundColor: "#123" }),
      );
    const s = new Screen(
      app(
        host("RNSScreenStack", [0, 0, 412, 915], null, screenOf("Home"), screenOf("Product")),
        host("RCTModalHostView", null, { visible: true, transparent: true }, host("RCTView", [50, 300, 300, 200], { style: { backgroundColor: "#fff" } }, host("RCTText", [60, 310, 200, 20], null, "Sure?"))),
        host("RCTText", [0, 2000, 100, 20], null, "Far below"),
        host("RCTText", [10, 10, 100, 20], { style: { display: "none" } }, "Hidden"),
      ),
    );
    const p = draw(s);
    const t = textIn(p.children);
    expect(t).toContain("Product body");
    expect(t).toContain("Product "); // the native header's title
    expect(t).not.toMatch(/Home|Far below|Hidden/);
    expect(t.trim().endsWith("Sure?")).toBe(true);

    s.update(app(host("RNSScreenStack", [0, 0, 412, 915], null, screenOf("Home"), screenOf("Filters", { stackPresentation: "formSheet" }))));
    expect(textIn(draw(s).children)).toMatch(/Home body.*Filters body/s);
  });

  it("converts colours and gradients", () => {
    expect(color(-65536, "argb")).toBe("rgb(255,0,0)");
    expect(color(0x80ff0000, "argb")).toBe("rgba(255,0,0,0.5)");
    expect(color(0xff0000ff)).toBe("rgb(255,0,0)");
    expect(color({ semantic: ["systemBlue"] })).toBe("#007aff");
    expect(gradientCss({ colors: [-65536, -16776961], startPoint: [0, 0], endPoint: [1, 0] })).toBe("background-image:linear-gradient(90deg,rgb(255,0,0),rgb(0,0,255));");
  });
});

describe("tap targets", () => {
  const ui = app(
    createElement(
      Pressable,
      { box: [20, 100, 372, 60], onPress: noop, testID: "product-filter-coffee" },
      host("RCTText", [30, 110, 200, 20], { testID: undefined, id: "label" }, "Filter coffee"),
      host("RCTText", [300, 110, 60, 20], null, "₹180"),
    ),
    createElement(Pressable, { box: [20, 200, 372, 50], onPress: noop }, host("RCTText", [30, 210, 200, 20], { id: "guide" }, "Size ", "guide")),
    createElement(InsightFlowMask, null, createElement(Pressable, { box: [20, 300, 372, 50], onPress: noop }, host("RCTText", [30, 310, 200, 20], { id: "secret" }, "Transfer ₹9000"))),
    host("AndroidTextInput", [20, 400, 372, 50], { id: "coupon", placeholder: "Coupon code", text: "SECRET123" }),
    host("RCTText", [20, 500, 372, 50], { id: "plain" }, "Just text"),
  );
  const at = (s: Screen, id: string, maskAll = false) => {
    const f = s.find((x) => x.memoizedProps?.id === id && typeof x.type === "string");
    return controlAt(pathTo(s.root, nativeTag(f)!)!, maskAll)!;
  };

  it("finds the control around the touched text, its label and a lasting selector", () => {
    const s = new Screen(ui);
    const product = at(s, "label");
    expect(product).toMatchObject({ testId: "product-filter-coffee", label: "Filter coffee ₹180", type: "Pressable", masked: false });
    expect(selectorOf(product)).toBe("#product-filter-coffee");
    expect(rectOf(product.host)).toEqual({ x: 20, y: 100, w: 372, h: 60 });
    const guide = at(s, "guide");
    expect(guide.label).toBe("Size guide");
    expect(selectorOf(guide)).toBe('[aria-label="Size guide"]');
  });

  it("says nothing about private controls and typed text", () => {
    const s = new Screen(ui);
    expect(at(s, "secret")).toMatchObject({ label: "", masked: true });
    expect(selectorOf(at(s, "secret"))).toBe("Pressable");
    expect(at(s, "coupon").label).toBe("Coupon code");
    expect(at(s, "label", true).label).toBe("");
  });

  it("falls back to the touched view when nothing reacts to taps", () => {
    expect(at(new Screen(ui), "plain").label).toBe("Just text");
  });

  it("gives the drawn element the same selector", () => {
    const s = new Screen(ui);
    const els = all(draw(s).children);
    expect(els.find((e) => e.a.id === "product-filter-coffee")).toBeTruthy();
    expect(els.find((e) => e.a["aria-label"] === "Size guide")).toBeTruthy();
    expect(JSON.stringify(els)).not.toContain("Transfer");
  });
});

describe("navigation", () => {
  it("recognises the navigation object by what it can do", async () => {
    const { createContext } = await import("react");
    const Ref = createContext<unknown>(undefined);
    const nav = { getCurrentRoute: noop, getRootState: noop, addListener: noop };
    const s = new Screen(createElement(createContext(1).Provider, { value: 2 }, createElement(Ref.Provider, { value: nav }, app())));
    expect(findNavigation(s.root)).toBe(nav);
    expect(findNavigation(new Screen(app()).root)).toBeNull();
  });
});

describe("differences", () => {
  const BODY = 5;
  const wrap = (children: Node[]): ReplayEvent["data"] =>
    ({ scroll: [0, 0], node: { id: 1, t: 9, c: [{ id: 2, t: 1, g: "html", a: {}, c: [{ id: 3, t: 1, g: "head", a: {}, c: [] }, { id: BODY, t: 1, g: "body", a: {}, c: children }] }] } }) as never;

  /** Plays a picture and then the changes to the next ones in the dashboard's player, and returns what it shows. */
  async function play(pictures: Node[][]): Promise<string> {
    const events: ReplayEvent[] = [
      { type: 1, timestamp: 0, data: { v: 1, href: "app://x/Home", width: 412, height: 915 } } as ReplayEvent,
      { type: 2, timestamp: 0, data: wrap(pictures[0]) } as ReplayEvent,
    ];
    pictures.slice(1).forEach((p, i) => events.push({ type: 3, timestamp: i + 1, data: diff(BODY, pictures[i], p) } as ReplayEvent));
    const root = document.createElement("div");
    document.body.appendChild(root);
    const player = new Player(JSON.parse(JSON.stringify(events)), { root });
    await player.ready;
    player.seek(player.duration);
    const html = player.iframe.contentDocument!.body.innerHTML;
    player.destroy();
    return html;
  }

  it("is empty when nothing changed", () => {
    const s = new Screen(app(host("RCTText", [0, 0, 100, 20], null, "Same")));
    expect(isEmpty(diff(BODY, draw(s).children, draw(s).children))).toBe(true);
  });

  it("turns one picture into the next, in the dashboard's player", async () => {
    const row = (name: string, y: number) => host("RCTView", [0, y, 412, 50], { key: name, style: { backgroundColor: "#fff" } }, host("RCTText", [10, y + 10, 100, 20], null, name));
    const list = (names: string[], cart: number) => app(host("RCTText", [10, 5, 100, 20], null, `In cart: ${cart}`), ...names.map((n, i) => row(n, 100 + i * 50)));
    const s = new Screen(list(["a", "b", "c", "d"], 0));
    const pictures = [draw(s).children];
    for (const [names, cart] of [
      [["a", "b", "c", "d"], 1],
      [["d", "a", "c", "b", "e"], 1],
      [["e"], 2],
      [["x", "e", "y"], 2],
      [["y", "x"], 3],
    ] as [string[], number][]) {
      s.update(list(names, cart));
      pictures.push(draw(s).children);
      expect(await play(pictures)).toBe(await play([pictures[pictures.length - 1]]));
    }
  }, 60_000);

  it("moves a scrolled list with a single change", () => {
    const list = (top: number) =>
      app(host("RCTScrollView", [0, 80, 412, 600], { style: { overflow: "scroll" } }, host("RCTView", [0, 80 - top, 412, 2000], { collapsable: false }, ...Array.from({ length: 8 }, (_, i) => host("RCTText", [10, 90 - top + i * 60, 200, 20], { key: i }, `Row ${i}`)))));
    const s = new Screen(list(0));
    const before = draw(s).children;
    s.update(list(5));
    const m = diff(BODY, before, draw(s).children);
    expect(m.at).toHaveLength(1);
    expect([m.a.length, m.r.length, m.t.length]).toEqual([0, 0, 0]);
  });

  it("survives any sequence of changes", async () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const make = (ids: number[]): Node[] =>
      ids.map((id) => ({ id, t: 1, g: id % 5 === 0 ? "img" : "div", a: { style: `left:${rnd(4)}px`, ...(rnd(2) ? { title: "t" } : {}) }, c: id % 2 && id % 5 ? [{ id: id * 1000, t: 3, x: `t${rnd(3)}` } as Node] : [] }));
    const pictures: Node[][] = [];
    for (let i = 0; i < 25; i++) {
      const ids = Array.from({ length: 12 }, (_, k) => k + 10).filter(() => rnd(3) > 0);
      ids.sort(() => rnd(3) - 1);
      pictures.push(make(ids));
    }
    expect(await play(pictures)).toBe(await play([pictures[pictures.length - 1]]));
  }, 60_000);
});
