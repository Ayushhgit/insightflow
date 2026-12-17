/**
 * Read-only access to React's own tree of the app ("fibers"). It is the one place that knows what is on screen, whatever
 * navigation, styling or state library the app uses, and it needs no native code. The fields used here have not changed
 * since React 18; everything is still read defensively, because a surprise must cost a picture, never the app.
 */
import { UIManager } from "react-native";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Fiber {
  tag: number;
  type: any;
  return: Fiber | null;
  child: Fiber | null;
  sibling: Fiber | null;
  stateNode: any;
  memoizedProps: any;
  memoizedState: any;
}

export const HOST_ROOT = 3;
export const HOST_VIEW = 5;
export const HOST_TEXT = 6;
export const CONTEXT_PROVIDER = 10;
export const OFFSCREEN = 22;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The newest committed root of the tree `f` belongs to. */
export function currentRoot(f: Fiber | null | undefined): Fiber | null {
  let top = f ?? null;
  for (let i = 0; top?.return && i < 2000; i++) top = top.return;
  if (!top || top.tag !== HOST_ROOT) return null;
  return (top.stateNode?.current as Fiber | undefined) ?? top;
}

/** The native view's id, which stays the same as long as the view lives. */
export function nativeTag(f: Fiber): number | null {
  const s = f.stateNode;
  const t = s?.canonical?.nativeTag ?? s?.canonical?._nativeTag ?? s?._nativeTag ?? s?.__nativeTag;
  return typeof t === "number" ? t : null;
}

/** Content React keeps but does not show: a frozen screen, a suspended or hidden subtree. */
export const isHidden = (f: Fiber): boolean => f.tag === OFFSCREEN && f.memoizedState !== null && f.memoizedState !== undefined;

/** Visits `f`'s descendants in paint order. `visit` returns false to skip what is below a fiber. */
export function walk(f: Fiber, visit: (f: Fiber) => boolean | void, limit = 20_000): void {
  let n = 0;
  const stack: Fiber[] = [];
  let cur: Fiber | null = f.child;
  while (cur || stack.length) {
    if (!cur) {
      cur = stack.pop()!.sibling;
      continue;
    }
    if (++n > limit) return;
    const down = !isHidden(cur) && visit(cur) !== false;
    if (down && cur.child) {
      stack.push(cur);
      cur = cur.child;
    } else cur = cur.sibling;
  }
}

/** The outermost native view below a fiber. */
export function firstView(f: Fiber): Fiber | null {
  if (f.tag === HOST_VIEW) return f;
  let view: Fiber | null = null;
  walk(
    f,
    (c) => {
      if (view) return false;
      if (c.tag === HOST_VIEW) view = c;
      return !view;
    },
    500,
  );
  return view;
}

// ------------------------------------------------------------------ measuring

type Measure = (node: unknown, f: (x: number, y: number, w: number, h: number, px: number, py: number) => void) => void;
let fabricMeasure: Measure | null | undefined;

/** True on React Native's new architecture, where a view can be measured at once. */
export function canMeasureNow(): boolean {
  if (fabricMeasure === undefined) {
    const ui = (globalThis as { nativeFabricUIManager?: { measure?: Measure } }).nativeFabricUIManager;
    // Every access to a native function creates it anew, so it is kept.
    fabricMeasure = typeof ui?.measure === "function" ? ui.measure : null;
  }
  return fabricMeasure !== null;
}

/** Position of a view in the same coordinates as touches (pageX, pageY). New architecture only. */
export function measureNow(f: Fiber): Rect | null {
  const node = f.stateNode?.node;
  if (!node || !canMeasureNow()) return null;
  let r: Rect | null = null;
  try {
    fabricMeasure!(node, (_x, _y, w, h, x, y) => {
      r = { x, y, w, h };
    });
  } catch {
    return null;
  }
  return r;
}

/** The same on the old architecture, where native answers later. Views that do not answer in time are left out. */
export function measureLater(fibers: Fiber[], timeoutMs = 400): Promise<Map<number, Rect>> {
  return new Promise((resolve) => {
    const out = new Map<number, Rect>();
    let open = fibers.length;
    const timer = setTimeout(() => resolve(out), timeoutMs);
    const done = () => {
      if (--open > 0) return;
      clearTimeout(timer);
      resolve(out);
    };
    if (!open) {
      open = 1;
      return done();
    }
    for (const f of fibers) {
      const tag = nativeTag(f);
      if (tag === null || typeof UIManager.measure !== "function") {
        done();
        continue;
      }
      UIManager.measure(tag, (_x, _y, w, h, x, y) => {
        if (typeof x === "number") out.set(tag, { x, y, w, h });
        done();
      });
    }
  });
}

/** Position of one view on either architecture. */
export async function measure(f: Fiber): Promise<Rect | null> {
  if (canMeasureNow()) return measureNow(f);
  const tag = nativeTag(f);
  return tag === null ? null : ((await measureLater([f])).get(tag) ?? null);
}

// ------------------------------------------------------------------ events

/** Native id of the view a touch event hit. */
export function touchedTag(event: any): number | null {
  const t = event?.nativeEvent?.target;
  if (typeof t === "number") return t;
  if (event?._targetInst) return nativeTag(event._targetInst);
  const el = event?.target;
  return typeof el?.__nativeTag === "number" ? el.__nativeTag : typeof el?._nativeTag === "number" ? el._nativeTag : null;
}

/**
 * Fibers from the root down to the view with this native id. Found from the top because only that way leads through the
 * tree as it is now; the fiber an event carries may be a previous version with outdated text.
 */
export function pathTo(root: Fiber, tag: number): Fiber[] | null {
  const path: Fiber[] = [];
  let cur: Fiber | null = root.child;
  for (let n = 0; n < 20_000 && (cur || path.length); n++) {
    if (!cur) {
      cur = path.pop()!.sibling;
      continue;
    }
    if (cur.tag === HOST_VIEW && nativeTag(cur) === tag) return [...path, cur];
    if (cur.child && !isHidden(cur)) {
      path.push(cur);
      cur = cur.child;
    } else cur = cur.sibling;
  }
  return null;
}

// ------------------------------------------------------------------ navigation

export interface NavigationLike {
  getCurrentRoute(): { name: string; key?: string; path?: string; params?: Record<string, unknown> } | undefined;
  getRootState(): NavState | undefined;
  addListener(type: "state", f: () => void): () => void;
}
export interface NavState {
  index?: number;
  routeNames?: string[];
  routes: { name: string; key?: string; params?: Record<string, unknown>; state?: NavState }[];
}

/**
 * The app's navigation object. React Navigation (5 and later) and Expo Router (all versions, also since it has its own copy
 * of React Navigation) hand it to the screens through a context provider near the top of the tree; it is recognised by
 * its methods, so the SDK depends on neither library.
 */
export function findNavigation(root: Fiber): NavigationLike | null {
  let found: NavigationLike | null = null;
  walk(
    root,
    (f) => {
      if (found) return false;
      if (f.tag !== CONTEXT_PROVIDER) return;
      const v = f.memoizedProps?.value;
      if (v && typeof v.getCurrentRoute === "function" && typeof v.getRootState === "function" && typeof v.addListener === "function") found = v;
    },
    5000,
  );
  return found;
}
