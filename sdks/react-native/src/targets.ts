/** What a tap was meant for: the control around the touched view, its label, and a selector that stays the same. */
import { firstView, HOST_TEXT, HOST_VIEW, walk, type Fiber } from "./fiber";
import { cleanLabel } from "./privacy";
import { isBlock, isMask } from "./marks";

/* eslint-disable @typescript-eslint/no-explicit-any */
type P = Record<string, any>;

const PRESS_PROPS = ["onPress", "onPressIn", "onPressOut", "onLongPress", "onClick", "onValueChange", "onCheckedChange", "onSelect"];
const PRESS_ROLES = /^(button|link|tab|switch|checkbox|radio|menuitem|togglebutton|imagebutton|search)$/i;
export const TEXT_INPUT = /TextInput/;

const propsOf = (f: Fiber): P => (f.memoizedProps && typeof f.memoizedProps === "object" ? f.memoizedProps : {});
const isInput = (f: Fiber): boolean => f.tag === HOST_VIEW && typeof f.type === "string" && TEXT_INPUT.test(f.type);

export function reactsToTaps(f: Fiber): boolean {
  if (f.tag === HOST_TEXT) return false;
  const p = propsOf(f);
  if (p.disabled === true) return false;
  return isInput(f) || PRESS_PROPS.some((k) => typeof p[k] === "function") || PRESS_ROLES.test(String(p.accessibilityRole ?? p.role ?? ""));
}

/** Readable component name. Release builds shorten function names, but many components set displayName. */
function typeName(f: Fiber): string {
  if (typeof f.type === "string") return isInput(f) ? "TextInput" : f.type.replace(/^(RCT|Android|RNS|RNGestureHandler|ViewManagerAdapter_)/, "").replace(/View$/, "") || "View";
  const t = f.type?.render ?? f.type?.type ?? f.type;
  const name: unknown = f.type?.displayName ?? t?.displayName ?? t?.name;
  return typeof name === "string" && name.length > 2 ? name.replace(/^(Animated|memo|ForwardRef|withRef)\((.*)\)$/i, "$2") : "";
}

/** Visible text below a fiber, without typed text and without anything marked private. */
export function textOf(f: Fiber): string {
  if (f.tag === HOST_TEXT) return String(f.memoizedProps ?? "");
  const parts: string[] = [];
  let length = 0;
  walk(
    f,
    (c) => {
      if (length > 200 || isInput(c) || isMask(c) || isBlock(c)) return false;
      if (c.tag === HOST_TEXT) {
        const t = String(c.memoizedProps ?? "");
        // Icon fonts draw their pictures with characters from the private range.
        if (!/^[\uE000-\uF8FF\s]*$/.test(t) && !/^[\u{F0000}-\u{10FFFF}\s]*$/u.test(t)) {
          parts.push(t);
          length += t.length;
        }
      } else if (c.tag === HOST_VIEW && propsOf(c).style && hidden(propsOf(c).style)) return false;
    },
    400,
  );
  return parts.join(" ");
}

function hidden(style: unknown): boolean {
  if (Array.isArray(style)) return style.some(hidden);
  return !!style && typeof style === "object" && (style as P).display === "none";
}

export interface Control {
  /** The component that reacts to the tap. */
  fiber: Fiber;
  /** Its outermost native view, for position and size. */
  host: Fiber;
  testId: string | null;
  label: string;
  type: string;
  /** Inside something marked private, or all text is masked. */
  masked: boolean;
}

/** Describes the control a component forms. `outer` are the fibers above it, nearest last. */
export function describeControl(f: Fiber, outer: Fiber[], maskAll: boolean): Control | null {
  const host = firstView(f);
  if (!host) return null;
  let testId: string | null = null;
  let spoken = "";
  let type = "";
  let masked = maskAll || [...outer, f].some((x) => isMask(x) || isBlock(x));
  // Pressable and friends are several components deep; id and label may sit on any of them down to the native view.
  for (let x: Fiber | null = f; x; x = x === host ? null : x.child) {
    const p = propsOf(x);
    testId ??= typeof p.testID === "string" && p.testID ? p.testID : typeof p.nativeID === "string" && p.nativeID ? p.nativeID : null;
    spoken ||= typeof p.accessibilityLabel === "string" ? p.accessibilityLabel : typeof p["aria-label"] === "string" ? p["aria-label"] : "";
    type ||= typeName(x);
    masked ||= isMask(x) || isBlock(x);
  }
  const placeholder = isInput(host) ? String(propsOf(host).placeholder ?? "") : "";
  const label = masked ? "" : cleanLabel(isInput(host) ? spoken || placeholder : textOf(f) || spoken);
  return { fiber: f, host, testId, label, type: type || "View", masked };
}

/**
 * The control for a path from the root to the touched view: the innermost component that reacts to taps, or the touched
 * view itself when nothing does.
 */
export function controlAt(path: Fiber[], maskAll: boolean): Control | null {
  let at = -1;
  for (let i = path.length - 1; i >= 0; i--) {
    if (!reactsToTaps(path[i])) continue;
    at = i;
    break;
  }
  if (at < 0) return describeControl(path[path.length - 1], path.slice(0, -1), maskAll);
  // Climb to the outermost layer of the same control: <Pressable> passes its handlers through several components that all
  // share one native view.
  const host = firstView(path[at]);
  while (at > 0 && reactsToTaps(path[at - 1]) && firstView(path[at - 1]) === host) at--;
  return describeControl(path[at], path.slice(0, at), maskAll);
}

const quote = (s: string) => s.replace(/["\\]/g, "\\$&");

/**
 * Selector of a control. It is also valid CSS for the pictures the recorder draws, so the dashboard can put a tap on the
 * right element even when the layout differs between phones.
 */
export function selectorOf(c: Control): string {
  if (c.testId) return /^[a-z][\w-]*$/i.test(c.testId) ? `#${c.testId}` : `[id="${quote(c.testId)}"]`;
  if (c.label) return `[aria-label="${quote(c.label)}"]`;
  return c.type;
}
