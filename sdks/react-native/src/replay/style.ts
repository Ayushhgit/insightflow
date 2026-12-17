/** React Native styles as CSS, for the pictures the dashboard draws. Position and size come from measuring, not from here. */
import { StyleSheet } from "react-native";

export type Style = Record<string, unknown>;

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const round = (v: number) => Math.round(v * 10) / 10;

/** iOS semantic and Android theme colours have no value in JavaScript; these are their light-mode looks. */
const SYSTEM: [RegExp, string][] = [
  [/secondarylabel|textcolorsecondary/i, "#6c6c70"],
  [/label|textcolorprimary|oncolor|onsurface|onbackground/i, "#000"],
  [/secondarysystembackground|groupedbackground|surfacevariant/i, "#f2f2f7"],
  [/background|surface/i, "#fff"],
  [/blue|tint|colorprimary|coloraccent|link/i, "#007aff"],
  [/red|error|destructive/i, "#ff3b30"],
  [/green/i, "#34c759"],
  [/separator|divider|outline/i, "#c6c6c8"],
  [/gr[ae]y/i, "#8e8e93"],
];

/** Numbers are packed ARGB when a native prop has been through processColor, RGBA when written in a style. */
export function color(v: unknown, packed: "argb" | "rgba" = "rgba"): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (typeof v === "number") {
    const n = v >>> 0;
    const [a, r, g, b] = packed === "argb" ? [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255] : [n & 255, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255];
    return a === 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${Math.round((a / 255) * 100) / 100})`;
  }
  if (v && typeof v === "object") {
    const o = v as { semantic?: string[]; resource_paths?: string[]; dynamic?: { light?: unknown } };
    if (o.dynamic) return color(o.dynamic.light, packed);
    const name = (o.semantic ?? o.resource_paths)?.[0];
    if (name) return SYSTEM.find(([re]) => re.test(name))?.[1];
  }
  return undefined;
}

const length = (v: unknown): string | undefined => (typeof v === "number" ? `${round(v)}px` : typeof v === "string" && /^[\d.]+%$/.test(v) ? v : undefined);

const WEIGHTS: [RegExp, number][] = [
  [/thin|hairline/i, 100],
  [/extra[-_ ]?light|ultra[-_ ]?light/i, 200],
  [/semi[-_ ]?bold|demi[-_ ]?bold/i, 600],
  [/extra[-_ ]?bold|ultra[-_ ]?bold/i, 800],
  [/light/i, 300],
  [/medium/i, 500],
  [/bold/i, 700],
  [/black|heavy/i, 900],
];

/** Custom fonts are not uploaded. The stand-in keeps the genre, and the weight that fonts carry in their name. */
function font(family: unknown, weight: unknown): string {
  const name = typeof family === "string" ? family : "";
  const generic = /mono|courier|menlo|consol|\bcode\b/i.test(name) ? "ui-monospace,monospace" : /serif|georgia|times|playfair|merriweather|lora|garamond/i.test(name) && !/sans/i.test(name) ? "Georgia,serif" : "";
  const w = weight && weight !== "normal" && weight !== "400" ? weight : WEIGHTS.find(([re]) => re.test(name))?.[1];
  return (generic ? `font-family:${generic};` : "") + (w ? `font-weight:${String(w)};` : "");
}

/** Text properties; they apply to the block and, when nested text sets them, to the span. */
export function textCss(s: Style, fontScale: number): string {
  const size = num(s.fontSize);
  const line = num(s.lineHeight);
  const spacing = num(s.letterSpacing);
  const align = s.textAlign;
  let css = font(s.fontFamily, s.fontWeight);
  const c = color(s.color);
  if (c) css += `color:${c};`;
  if (size) css += `font-size:${round(size * fontScale)}px;`;
  if (line) css += `line-height:${round(line * fontScale)}px;`;
  if (spacing) css += `letter-spacing:${round(spacing)}px;`;
  if (s.fontStyle === "italic") css += "font-style:italic;";
  if (typeof s.textDecorationLine === "string" && s.textDecorationLine !== "none") css += `text-decoration:${s.textDecorationLine};`;
  if (typeof s.textTransform === "string" && s.textTransform !== "none") css += `text-transform:${s.textTransform};`;
  if (align === "center" || align === "right" || align === "justify") css += `text-align:${align};`;
  return css;
}

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const;

/** Border widths [top, right, bottom, left]: absolutely positioned children are placed inside them. */
export function borders(s: Style): [number, number, number, number] {
  const all = num(s.borderWidth) ?? 0;
  const side = (n: string, logical?: string) => num(s[`border${n}Width`]) ?? (logical ? num(s[`border${logical}Width`]) : undefined) ?? all;
  return [side("Top"), side("Right", "End"), side("Bottom"), side("Left", "Start")];
}

/** Everything about a box except where it is. */
export function boxCss(s: Style): string {
  let css = "";
  const bg = color(s.backgroundColor);
  if (bg && bg !== "transparent") css += `background:${bg};`;
  const image = s.backgroundImage ?? s.experimental_backgroundImage;
  if (typeof image === "string" && /gradient\(/.test(image)) css += `background-image:${image};`;
  const w = borders(s);
  if (w.some((x) => x > 0)) {
    const kind = typeof s.borderStyle === "string" ? s.borderStyle : "solid";
    const colors = SIDES.map((n) => color(s[`border${n}Color`]) ?? color(s.borderColor) ?? "#000");
    css += `border-style:${kind};border-width:${w.map((x) => `${round(x)}px`).join(" ")};border-color:${colors.every((x) => x === colors[0]) ? colors[0] : colors.join(" ")};`;
  }
  const r = length(s.borderRadius);
  const corners = CORNERS.map((c) => length(s[`border${c}Radius`]) ?? r ?? "0px");
  if (corners.some((x) => x !== "0px")) css += `border-radius:${corners.every((x) => x === corners[0]) ? corners[0] : corners.join(" ")};`;
  const opacity = num(s.opacity);
  if (opacity !== undefined && opacity < 1) css += `opacity:${Math.round(opacity * 100) / 100};`;
  if (s.overflow === "hidden" || s.overflow === "scroll") css += "overflow:hidden;";
  const z = num(s.zIndex);
  if (z) css += `z-index:${z};`;
  return css + shadow(s);
}

function shadow(s: Style): string {
  if (typeof s.boxShadow === "string") return `box-shadow:${s.boxShadow};`;
  const elevation = num(s.elevation);
  const alpha = num(s.shadowOpacity);
  if (alpha) {
    const o = (s.shadowOffset ?? {}) as { width?: number; height?: number };
    return `box-shadow:${o.width ?? 0}px ${o.height ?? 0}px ${num(s.shadowRadius) ?? 3}px rgba(0,0,0,${Math.round(alpha * 100) / 100});`;
  }
  return elevation ? `box-shadow:0 ${round(elevation / 2)}px ${round(elevation)}px rgba(0,0,0,.2);` : "";
}

/** CSS gradient of an expo-linear-gradient or react-native-linear-gradient view. */
export function gradientCss(p: Style): string {
  const colors = (p.colors as unknown[] | undefined)?.map((c) => color(c, typeof c === "number" ? "argb" : "rgba") ?? "transparent");
  if (!Array.isArray(colors) || colors.length < 2) return "";
  const point = (v: unknown, x: number, y: number): [number, number] =>
    Array.isArray(v) ? [Number(v[0]), Number(v[1])] : v && typeof v === "object" ? [Number((v as { x: number }).x), Number((v as { y: number }).y)] : [x, y];
  const [x0, y0] = point(p.startPoint ?? p.start, 0.5, 0);
  const [x1, y1] = point(p.endPoint ?? p.end, 0.5, 1);
  const angle = Math.round((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 90);
  const stops = p.locations as number[] | undefined;
  return `background-image:linear-gradient(${angle}deg,${colors.map((c, i) => (stops?.[i] !== undefined ? `${c} ${Math.round(stops[i] * 100)}%` : c)).join(",")});`;
}

// Styles are mostly constants of the app, so converting each one once saves most of the work of a picture.
const flatCache = new WeakMap<object, Style>();

export function flatten(style: unknown): Style {
  if (!style) return {};
  if (typeof style !== "object") return StyleSheet.flatten(style) ?? {};
  let flat = flatCache.get(style);
  if (!flat) {
    flat = StyleSheet.flatten(style) ?? {};
    flatCache.set(style, flat);
  }
  return flat;
}
