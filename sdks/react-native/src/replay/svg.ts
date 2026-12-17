/** react-native-svg views as SVG elements. Most icon sets (Lucide, Phosphor, Heroicons, Tabler) draw with them. */
import { color } from "./style";

type P = Record<string, unknown>;

const TAGS: Record<string, string> = {
  RNSVGGroup: "g",
  RNSVGPath: "path",
  RNSVGCircle: "circle",
  RNSVGEllipse: "ellipse",
  RNSVGRect: "rect",
  RNSVGLine: "line",
  RNSVGDefs: "defs",
  RNSVGClipPath: "clipPath",
};
const COPY: Record<string, string> = { d: "d", cx: "cx", cy: "cy", r: "r", rx: "rx", ry: "ry", x: "x", y: "y", x1: "x1", y1: "y1", x2: "x2", y2: "y2", width: "width", height: "height" };
const CAPS = ["butt", "round", "square"];
const JOINS = ["miter", "round", "bevel"];

export const isSvgRoot = (type: string): boolean => /^RNSVGSvgView/.test(type);
export const svgTag = (type: string): string | undefined => TAGS[type];

/** A brush is null (none), a packed colour, or { type: 0 colour | 1 gradient | 2 currentColor, payload }. */
function brush(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (v === null) return "none";
  if (typeof v === "object") {
    const b = v as { type?: number; payload?: unknown };
    if (b.type === 2) return "currentColor";
    if (b.type === 1) return "rgba(128,128,128,.4)"; // a gradient: its definition is not worth its size
    return color(b.payload, "argb");
  }
  return color(v, "argb");
}

const px = (v: unknown): string | undefined => (typeof v === "number" || (typeof v === "string" && v) ? String(v) : Array.isArray(v) ? v.join(" ") : undefined);

export function svgAttrs(p: P): Record<string, string> {
  const a: Record<string, string> = {};
  for (const k in COPY) {
    const v = px(p[k]);
    if (v !== undefined) a[COPY[k]] = v.slice(0, 4000);
  }
  // propList names what this element set itself, and is missing when that is nothing. The other values are defaults of the
  // library, which would hide what the element inherits.
  const own = Array.isArray(p.propList) ? (p.propList as string[]) : [];
  const set = (name: string) => own.includes(name);
  if (set("fill")) put(a, "fill", brush(p.fill));
  if (set("stroke")) put(a, "stroke", brush(p.stroke));
  if (set("strokeWidth")) put(a, "stroke-width", px(p.strokeWidth));
  if (set("strokeLinecap") && typeof p.strokeLinecap === "number") put(a, "stroke-linecap", CAPS[p.strokeLinecap]);
  if (set("strokeLinejoin") && typeof p.strokeLinejoin === "number") put(a, "stroke-linejoin", JOINS[p.strokeLinejoin]);
  if (set("strokeDasharray")) put(a, "stroke-dasharray", px(p.strokeDasharray));
  if (set("fillOpacity") && p.fillOpacity !== 1) put(a, "fill-opacity", px(p.fillOpacity));
  if (set("strokeOpacity") && p.strokeOpacity !== 1) put(a, "stroke-opacity", px(p.strokeOpacity));
  if (set("fillRule") && p.fillRule === 0) a["fill-rule"] = "evenodd";
  if (p.opacity !== undefined && p.opacity !== 1) put(a, "opacity", px(p.opacity));
  const m = p.matrix;
  if (Array.isArray(m) && m.length === 6 && m.some((v, i) => v !== [1, 0, 0, 1, 0, 0][i])) a.transform = `matrix(${m.join(",")})`;
  return a;
}

function put(a: Record<string, string>, k: string, v: string | undefined): void {
  if (v !== undefined) a[k] = v;
}

export function svgRootAttrs(p: P): Record<string, string> {
  const w = Number(p.vbWidth);
  const h = Number(p.vbHeight);
  const a: Record<string, string> = {};
  if (w > 0 && h > 0) a.viewBox = `${Number(p.minX) || 0} ${Number(p.minY) || 0} ${w} ${h}`;
  const c = color(p.color ?? p.tintColor, "argb");
  if (c) a.color = c;
  return a;
}
