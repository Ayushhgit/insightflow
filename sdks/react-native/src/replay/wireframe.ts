/**
 * Draws the screen as positioned HTML elements, from React's tree and the measured position of every native view. Only
 * styles, text and image addresses are read. Typed text is replaced by dots and masked text by asterisks while drawing, so
 * the real text never gets into a picture.
 */
import { HOST_TEXT, HOST_VIEW, isHidden, nativeTag, walk, type Fiber, type Rect } from "../fiber";
import { isBlock, isMask } from "../marks";
import { maskText, maskWords } from "../privacy";
import { describeControl, reactsToTaps, TEXT_INPUT, type Control } from "../targets";
import type { ElementNode, Node } from "./format";
import { borders, boxCss, color, flatten, gradientCss, textCss, type Style } from "./style";
import { isSvgRoot, svgAttrs, svgRootAttrs, svgTag } from "./svg";

const MAX_ELEMENTS = 1500;
const PLACEHOLDER = "#dfe3e8";
const BLOCKED = "#c3cad3";

/** Element ids follow from the native view's id, so the same view keeps its id from one picture to the next. */
const elementId = (tag: number) => tag * 4 + 100;
const extraId = (tag: number, n: 1 | 2 | 3) => tag * 4 + 100 + n;

export interface Picture {
  children: Node[];
  width: number;
  height: number;
}

export interface DrawOptions {
  maskAllText: boolean;
  maskAllInputs: boolean;
  fontScale: number;
  ios: boolean;
  /**
   * Position of a native view, or null when it has none. Android on the old architecture leaves out views that only
   * group others (React Native calls them layout-only), so any view may be missing while its children are there.
   */
  rectOf: (f: Fiber) => Rect | null;
}

interface Place {
  /** Where the surrounding element's content area starts. */
  x: number;
  y: number;
  masked: boolean;
  clip: Rect;
  /** Directly inside a scroll view: the next view is the one that moves. */
  scrolled?: boolean;
}

type P = Record<string, unknown>;

const r1 = (v: number) => Math.round(v * 10) / 10;
const intersect = (a: Rect, b: Rect): Rect => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
};

/** Room for a wider font, on the side where the text ends. */
const widened = (r: Rect, align: unknown): Rect => {
  const more = r.w * 0.15;
  return { ...r, x: r.x - (align === "right" ? more : align === "center" ? more / 2 : 0), w: r.w + more };
};

/** Native views whose content React does not know. */
const NATIVE_CONTENT: [RegExp, string][] = [
  [/WebView/, "Web page"],
  [/Map/, "Map"],
  [/Video/, "Video"],
  [/Camera/, "Camera"],
  [/Lottie|Rive/, "Animation"],
  [/Skia|Canvas|GLView|Chart/, "Drawing"],
  [/Pdf/i, "PDF"],
];

/** Only pictures anyone can load make sense in the dashboard; files inside the app and on a developer's computer don't. */
export function isPublicImage(uri: unknown): uri is string {
  return (
    typeof uri === "string" &&
    /^https?:\/\//i.test(uri) &&
    !/^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|[^/]*:(8081|8082|19000|19006)\/)/i.test(uri)
  );
}

function imageUri(p: P): unknown {
  for (const s of [p.source, p.src, p.sources, p.defaultSource]) {
    const first = Array.isArray(s) ? s[0] : s;
    const uri = typeof first === "string" ? first : (first as { uri?: unknown } | null)?.uri;
    if (uri) return uri;
  }
  return undefined;
}

/** Fields that are always hidden, whatever the project's settings say. */
export function isSensitiveInput(p: P): boolean {
  return (
    p.secureTextEntry === true ||
    /email|phone|number|decimal|numeric/i.test(String(p.keyboardType ?? "")) ||
    /pass|cc-|card|otp|one-time|email|tel|sms/i.test(`${String(p.autoComplete ?? "")} ${String(p.textContentType ?? "")}`)
  );
}

/** Position of the first view below `f` that has one. */
function outermostRect(f: Fiber, rectOf: DrawOptions["rectOf"]): Rect | null {
  let r: Rect | null = null;
  walk(
    f,
    (c) => {
      if (!r && c.tag === HOST_VIEW) r = rectOf(c);
      return !r;
    },
    500,
  );
  return r;
}

export function drawScreen(root: Fiber, o: DrawOptions): Picture | null {
  const screen = outermostRect(root, o.rectOf);
  if (!screen || screen.w < 1 || screen.h < 1) return null;

  const layers: Node[][] = [[]];
  let count = 0;

  const place = (r: Rect, at: Place) => `left:${r1(r.x - at.x)}px;top:${r1(r.y - at.y)}px;width:${r1(r.w)}px;height:${r1(r.h)}px;`;
  const element = (id: number, g: string, style: string, c: Node[] = []): ElementNode => {
    count++;
    return { id, t: 1, g, a: { style }, c };
  };

  const children = (f: Fiber, out: Node[], at: Place, control: Control | null) => {
    for (let c = f.child; c; c = c.sibling) visit(c, out, at, control);
  };

  const visit = (f: Fiber, out: Node[], at: Place, control: Control | null): void => {
    if (count > MAX_ELEMENTS || isHidden(f) || f.tag === HOST_TEXT) return;
    if (isBlock(f)) return cover(f, out, at);
    if (isMask(f)) at = { ...at, masked: true };
    if (!control && reactsToTaps(f)) control = describeControl(f, [], o.maskAllText || at.masked);
    if (f.tag !== HOST_VIEW) return children(f, out, at, control);

    const type = String(f.type);
    const p = (f.memoizedProps ?? {}) as P;
    if (type === "RCTModalHostView") return modal(f, p, at.masked);
    if (type === "RNSScreenStackHeaderConfig" || type === "RCTInputAccessoryView") return;
    if (/^RNS(Modal)?Screen$/.test(type) && p.activityState === 0) return;

    const style = flatten(p.style);
    if (style.display === "none" || style.opacity === 0) return;
    const r = o.rectOf(f);
    // A view without a size can still have children that stick out of it.
    if (!r || r.w <= 0 || r.h <= 0) return type === "RNSScreenStack" ? stack(f, out, at, control) : children(f, out, at, control);
    const seen = intersect(r, at.clip);
    if (seen.w <= 0 || seen.h <= 0) return;
    const tag = nativeTag(f) ?? 0;

    const own = control && control.host === f ? control : null;
    const rest = own ? null : control;
    const finish = (el: ElementNode) => {
      if (own) {
        if (own.testId) el.a.id = own.testId;
        else if (own.label) el.a["aria-label"] = own.label;
      }
      out.push(el);
    };

    if (/^RCT(Selectable)?Text$/.test(type)) return finish(textBlock(f, tag, p, style, r, at));
    if (TEXT_INPUT.test(type)) return finish(input(tag, p, style, r, at));
    if (isSvgRoot(type)) return finish(svg(f, tag, p, style, r, at));
    if (/image/i.test(type) && !/background/i.test(type)) {
      finish(image(tag, p, style, r, at));
      return children(f, out, at, rest);
    }
    if (/Switch$/.test(type)) return finish(toggle(tag, p, r, at));
    if (/ActivityIndicator|ProgressBar$/.test(type)) {
      const c = color(p.color, "argb") ?? "#8e8e93";
      const d = Math.min(r.w, r.h, 36);
      return finish(element(elementId(tag), "div", place({ x: r.x + (r.w - d) / 2, y: r.y + (r.h - d) / 2, w: d, h: d }, at) + `border:3px solid ${c};border-right-color:transparent;border-radius:50%;`));
    }
    const native = NATIVE_CONTENT.find(([re]) => re.test(type));
    if (native) {
      const el = element(elementId(tag), "div", place(r, at) + boxCss(style) + `background:${PLACEHOLDER};color:#5a6371;display:flex;align-items:center;justify-content:center;overflow:hidden;`);
      el.c.push({ id: extraId(tag, 1), t: 3, x: native[1] });
      return finish(el);
    }

    let css = boxCss(style);
    if (/LinearGradient/.test(type)) css += gradientCss(p);
    if (/Blur/.test(type)) css += `background:${p.tint === "dark" ? "rgba(20,20,20,.7)" : "rgba(250,250,250,.75)"};`;
    const scrolls = /ScrollView$/.test(type) && !/Content/.test(type);
    if (scrolls && !css.includes("overflow:hidden")) css += "overflow:hidden;";
    // Views without a look of their own are only worth an element when they move as one: what a scroll view scrolls.
    const at2: Place = { ...at, clip: css.includes("overflow:hidden") ? seen : at.clip, scrolled: scrolls };
    if (!css && !own && !at.scrolled) return type === "RNSScreenStack" ? stack(f, out, at, rest) : content(f, type, out, at2, r, rest);
    const el = element(elementId(tag), "div", place(r, at) + css);
    const [top, , , left] = borders(style);
    const inner = { ...at2, x: r.x + left, y: r.y + top };
    if (type === "RNSScreenStack") stack(f, el.c, inner, rest);
    else content(f, type, el.c, inner, r, rest);
    finish(el);
  };

  const content = (f: Fiber, type: string, out: Node[], at: Place, r: Rect, control: Control | null) => {
    children(f, out, at, control);
    if (/^RNS(Modal)?Screen$/.test(type)) header(f, out, at, r);
  };

  /** Of a native stack, what can be seen: the top screen, and the one below when the top does not cover it. */
  const stack = (f: Fiber, out: Node[], at: Place, control: Control | null) => {
    const screens: Fiber[] = [];
    walk(f, (c) => {
      if (c.tag !== HOST_VIEW) return;
      if (/^RNS(Modal)?Screen$/.test(String(c.type)) && (c.memoizedProps as P)?.activityState !== 0) screens.push(c);
      return false;
    });
    if (!screens.length) return children(f, out, at, control);
    const isSheet = (s: Fiber) => /modal|sheet|overlay/i.test(String((s.memoizedProps as P)?.stackPresentation ?? "")) && !/fullScreen/i.test(String((s.memoizedProps as P)?.stackPresentation));
    let from = screens.length - 1;
    while (from > 0 && isSheet(screens[from])) from--;
    for (const s of screens.slice(from)) visit(s, out, at, control);
  };

  /** The bar that native-stack draws natively: React only knows its settings. */
  const header = (screenFiber: Fiber, out: Node[], at: Place, r: Rect) => {
    let config: Fiber | null = null;
    let body: Rect | null = null;
    walk(screenFiber, (c) => {
      if (c.tag !== HOST_VIEW) return;
      if (c.type === "RNSScreenStackHeaderConfig") config = c;
      else if (!body && !(body = o.rectOf(c))) return;
      return false;
    });
    const bar = config as Fiber | null;
    const p = (bar?.memoizedProps ?? {}) as P;
    if (!bar || p.hidden === true) return;
    const below = body as Rect | null;
    const height = below && below.y - r.y > 20 ? below.y - r.y : 0;
    if (!height) return;
    const tag = nativeTag(bar) ?? 0;
    const title = typeof p.title === "string" ? (o.maskAllText || at.masked ? maskWords(p.title) : p.title) : "";
    const line = Math.min(height, o.ios ? 44 : 56);
    const el = element(
      elementId(tag),
      "div",
      place({ x: r.x, y: r.y, w: r.w, h: height }, at) +
        `background:${color(p.backgroundColor) ?? "#fff"};color:${color(p.titleColor) ?? "#000"};padding:${r1(height - line)}px ${o.ios ? 48 : 16}px 0;line-height:${line}px;` +
        `font-size:${typeof p.titleFontSize === "number" ? p.titleFontSize : o.ios ? 17 : 20}px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${o.ios ? "text-align:center;" : ""}`,
    );
    if (title) el.c.push({ id: extraId(tag, 1), t: 3, x: title });
    out.push(el);
    for (let c = bar.child; c; c = c.sibling) visit(c, out, at, null);
  };

  /** A Modal is a window of its own: positions inside count from its corner, and it lies above everything else. */
  const modal = (f: Fiber, p: P, masked: boolean) => {
    if (p.visible === false) return;
    const layer: Node[] = [];
    layers.push(layer);
    const full: Rect = { x: 0, y: 0, w: screen.w, h: screen.h };
    const tag = nativeTag(f) ?? 0;
    const el = element(elementId(tag), "div", `left:0;top:0;width:${r1(full.w)}px;height:${r1(full.h)}px;${p.transparent === true ? "" : "background:#fff;"}`);
    children(f, el.c, { x: 0, y: 0, masked, clip: full }, null);
    layer.push(el);
  };

  /** Blocked content: plain boxes where its outermost views are. Nothing inside is looked at. */
  const cover = (f: Fiber, out: Node[], at: Place) => {
    walk(f, (c) => {
      if (c.tag !== HOST_VIEW) return;
      const r = o.rectOf(c);
      if (!r) return;
      if (r.w > 0 && r.h > 0) out.push(element(elementId(nativeTag(c) ?? 0), "div", place(r, at) + `background:${BLOCKED};border-radius:4px;`));
      return false;
    });
  };

  // ---------------------------------------------------------------- leaves

  const textBlock = (f: Fiber, tag: number, p: P, style: Style, r: Rect, at: Place): ElementNode => {
    const size = (typeof style.fontSize === "number" ? style.fontSize : 14) * o.fontScale;
    const line = typeof style.lineHeight === "number" ? style.lineHeight * o.fontScale : size * 1.35;
    // Newer versions of React Native make "overflow: hidden" part of every text.
    const look = boxCss(style).replace("overflow:hidden;", "");
    let box = r;
    let wrap = "white-space:pre-wrap;overflow:hidden;";
    if (r.h < line * 1.7) {
      // One line stays one line, and whole: the stand-in font may run wider than the app's own.
      wrap = "white-space:pre;";
      if (p.numberOfLines === 1) {
        wrap += "overflow:hidden;text-overflow:ellipsis;";
        if (!look) box = widened(r, style.textAlign);
      }
    }
    const el = element(elementId(tag), "div", place(box, at) + look + textCss(style, o.fontScale) + wrap + padding(style));
    el.c = inline(f, tag, at.masked || o.maskAllText);
    return el;
  };

  const inline = (f: Fiber, tag: number, masked: boolean): Node[] => {
    const out: Node[] = [];
    let text = "";
    let n = 0;
    const flush = () => {
      if (!text) return;
      // Up to two runs of text per block get ids of their own; more are rare, and then share the last element's id space.
      out.push({ id: n === 0 ? extraId(tag, 1) : n === 1 ? extraId(tag, 2) : -(tag * 100 + n), t: 3, x: masked ? maskWords(text) : text });
      n++;
      text = "";
    };
    const read = (from: Fiber, hide: boolean) => {
      for (let c = from.child; c; c = c.sibling) {
        if (isHidden(c) || isBlock(c)) continue;
        if (c.tag === HOST_TEXT) {
          const t = String(c.memoizedProps ?? "");
          if (isIcon(t)) {
            flush();
            out.push(icon(nativeTag(from) ?? tag, n++));
          } else text += hide ? maskWords(t) : t;
        } else if (c.tag === HOST_VIEW) {
          if (!/Text$/.test(String(c.type))) continue; // views inside text are rare and have no place of their own
          flush();
          const t = nativeTag(c) ?? 0;
          const s = flatten((c.memoizedProps as P)?.style);
          const span = element(elementId(t), "span", textCss(s, o.fontScale) + (color(s.backgroundColor) ? `background:${color(s.backgroundColor)};` : ""));
          span.c = inline(c, t, masked || hide);
          out.push(span);
          n++;
        } else read(c, hide || isMask(c));
      }
    };
    read(f, false);
    flush();
    return out;
  };

  /** Icon fonts put their pictures on private characters. The font stays in the app, so the icon becomes a soft square. */
  const icon = (tag: number, n: number): ElementNode => ({
    id: n === 0 ? extraId(tag, 3) : -(tag * 100 + 50 + n),
    t: 1,
    g: "i",
    a: { style: "display:inline-block;width:.72em;height:.72em;margin:.14em;border-radius:.2em;background:currentColor;opacity:.45;vertical-align:middle;" },
    c: [],
  });

  const input = (tag: number, p: P, style: Style, r: Rect, at: Place): ElementNode => {
    const value = [p.text, p.value, p.defaultValue].find((v) => typeof v === "string" && v) as string | undefined;
    const hidden = o.maskAllInputs || o.maskAllText || at.masked || isSensitiveInput(p);
    const placeholder = typeof p.placeholder === "string" ? p.placeholder : "";
    const shown = value ? (hidden ? maskText(value) : value) : at.masked || o.maskAllText ? maskWords(placeholder) : placeholder;
    const faint = value ? "" : `color:${color(p.placeholderTextColor, "argb") ?? color(p.placeholderTextColor) ?? "#9aa1ab"};`;
    const el = element(
      elementId(tag),
      "div",
      place(r, at) + boxCss(style) + textCss(style, o.fontScale) + faint + padding(style) + `overflow:hidden;${p.multiline === true ? "white-space:pre-wrap;" : "display:flex;align-items:center;white-space:nowrap;"}`,
    );
    if (shown) el.c.push({ id: extraId(tag, 1), t: 3, x: shown });
    return el;
  };

  const image = (tag: number, p: P, style: Style, r: Rect, at: Place): ElementNode => {
    const uri = imageUri(p);
    const fit = String(p.contentFit ?? p.resizeMode ?? style.resizeMode ?? "cover");
    const css = place(r, at) + boxCss(style);
    const tint = color(p.tintColor ?? style.tintColor, typeof p.tintColor === "number" ? "argb" : "rgba");
    if (isPublicImage(uri) && !at.masked && !tint) {
      const el = element(elementId(tag), "img", css + `object-fit:${fit === "contain" || fit === "center" ? "contain" : fit === "stretch" || fit === "fill" ? "fill" : "cover"};`);
      el.a.src = uri;
      return el;
    }
    return element(elementId(tag), "div", css + (tint ? `background:${tint};opacity:.45;border-radius:20%;` : `background:${PLACEHOLDER};`));
  };

  const toggle = (tag: number, p: P, r: Rect, at: Place): ElementNode => {
    const on = p.value === true || p.on === true;
    const track = color(on ? (p.onTintColor ?? p.trackColorForTrue ?? p.trackTintColor) : (p.tintColor ?? p.trackColorForFalse ?? p.trackTintColor), "argb") ?? (on ? "#34c759" : "#d9dce1");
    const h = Math.min(r.h, 31);
    const el = element(elementId(tag), "div", place({ x: r.x, y: r.y + (r.h - h) / 2, w: r.w, h }, at) + `background:${track};border-radius:${r1(h / 2)}px;`);
    el.c.push({ id: extraId(tag, 1), t: 1, g: "div", a: { style: `left:${on ? r1(r.w - h + 2) : 2}px;top:2px;width:${r1(h - 4)}px;height:${r1(h - 4)}px;border-radius:50%;background:${color(p.thumbTintColor, "argb") ?? "#fff"};` }, c: [] });
    return el;
  };

  const svg = (f: Fiber, tag: number, p: P, style: Style, r: Rect, at: Place): ElementNode => {
    const el = element(elementId(tag), "svg", place(r, at) + boxCss(style));
    el.ns = 1;
    Object.assign(el.a, svgRootAttrs(p));
    const draw = (from: Fiber, out: Node[]) => {
      for (let c = from.child; c; c = c.sibling) {
        if (count > MAX_ELEMENTS || isHidden(c)) continue;
        const g = c.tag === HOST_VIEW ? svgTag(String(c.type)) : undefined;
        if (!g) {
          if (c.tag !== HOST_VIEW) draw(c, out);
          continue;
        }
        if (g === "defs" || g === "clipPath") continue;
        count++;
        const node: ElementNode = { id: elementId(nativeTag(c) ?? 0), t: 1, g, ns: 1, a: svgAttrs((c.memoizedProps ?? {}) as P), c: [] };
        draw(c, node.c);
        out.push(node);
      }
    };
    draw(f, el.c);
    return el;
  };

  const full: Rect = { x: screen.x, y: screen.y, w: screen.w, h: screen.h };
  children(root, layers[0], { x: screen.x, y: screen.y, masked: false, clip: full }, null);
  return { children: layers.flat(), width: Math.round(screen.w), height: Math.round(screen.h) };
}

const isIcon = (t: string): boolean => t.length > 0 && /^(?:[-]|[\uDB80-\uDBFF][\uDC00-\uDFFF])+$/.test(t);

function padding(s: Style): string {
  const n = (...keys: string[]) => {
    for (const k of keys) if (typeof s[k] === "number") return s[k] as number;
    return 0;
  };
  const all = [n("paddingTop", "paddingVertical", "padding"), n("paddingRight", "paddingEnd", "paddingHorizontal", "padding"), n("paddingBottom", "paddingVertical", "padding"), n("paddingLeft", "paddingStart", "paddingHorizontal", "padding")];
  return all.some((v) => v > 0) ? `padding:${all.map((v) => `${r1(v)}px`).join(" ")};` : "";
}
