/**
 * DOM recorder for the InsightFlow replay format (see ./types.ts).
 *
 * - Snapshot: serialises the document once (and again on demand), assigning each node a numeric id.
 * - MutationObserver batches become Mutation events. Additions are emitted in reverse document order so the
 *   "next sibling" each addition refers to is always already present when the player applies it.
 * - Pointer moves are sampled, scroll / resize are throttled, form input is captured from input/change events.
 * - CSSOM edits (insertRule / deleteRule, used by CSS-in-JS libraries) are captured as full stylesheet text.
 * - Privacy is enforced here, before anything leaves the browser.
 */
import {
  EventType,
  FORMAT_VERSION,
  type EventTypeValue,
  type MutationData,
  type ReplayEvent,
  type SElement,
  type SNode,
} from "./types";
import { LocalAssets } from "./assets";

export interface RecordOptions {
  emit: (event: ReplayEvent) => void;
  /** Elements matching this selector are replaced by a same-size placeholder; their content is never read. */
  blockSelector?: string;
  /** Text inside elements matching this selector is replaced by `*` ("*" masks all text). */
  maskTextSelector?: string;
  /** Mask the value of every form control (default true). Sensitive fields are masked regardless. */
  maskAllInputs?: boolean;
  pointerSampleMs?: number;
  scrollThrottleMs?: number;
  /** Address of the current page (default: origin + pathname). */
  href?: () => string;
  /** The page belongs to an app: files only this device has are recorded with the page instead of by address. */
  insideApp?: boolean;
}

export interface Recorder {
  /** Emit a fresh Meta + Snapshot (ids restart). */
  snapshot(): void;
  stop(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const SKIP_TAGS = new Set(["SCRIPT", "NOSCRIPT", "TEMPLATE"]);
const URL_ATTRS = new Set(["src", "href", "poster", "action", "background", "xlink:href"]);
const SENSITIVE_AUTOCOMPLETE = /cc-|password|one-time-code/i;
const SENSITIVE_NAME = /pass|card|cvv|cvc|iban|ssn/i;
const POINTER_FLUSH_MS = 500;
const MAX_POINTS = 40;

function isFormControl(el: Element): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const t = el.tagName;
  return t === "INPUT" || t === "TEXTAREA" || t === "SELECT";
}

function isCheckable(el: Element): boolean {
  const type = (el.getAttribute("type") || "").toLowerCase();
  return el.tagName === "INPUT" && (type === "checkbox" || type === "radio");
}

export function record(opts: RecordOptions): Recorder {
  const doc = document;
  const win = window;
  const maskAllInputs = opts.maskAllInputs !== false;
  const pointerSampleMs = opts.pointerSampleMs ?? 50;
  const scrollThrottleMs = opts.scrollThrottleMs ?? 150;
  const local = opts.insideApp ? new LocalAssets() : null;

  let ids = new WeakMap<Node, number>();
  let nextId = 1;
  let converted = new WeakSet<Element>(); // <link rel=stylesheet> recorded as <style>
  let stopped = false;
  const cleanups: Array<() => void> = [];

  const emit = <T extends EventTypeValue>(type: T, data: Extract<ReplayEvent, { type: T }>["data"], ts = Date.now()) => {
    if (!stopped) opts.emit({ type, timestamp: ts, data } as ReplayEvent);
  };
  const assign = (n: Node): number => {
    const id = nextId++;
    ids.set(n, id);
    return id;
  };

  // ---------------------------------------------------------------- privacy & sanitising

  const matches = (el: Element, sel?: string) => {
    if (!sel) return false;
    try {
      return el.matches(sel);
    } catch {
      return false;
    }
  };
  const isBlocked = (el: Element) => matches(el, opts.blockSelector);
  const textMasked = (n: Node): boolean => {
    const el = n.parentElement;
    if (!el || !opts.maskTextSelector) return false;
    try {
      return !!el.closest(opts.maskTextSelector);
    } catch {
      return false;
    }
  };
  const maskText = (s: string) => s.replace(/\S/g, "*");
  const valueMasked = (el: Element): boolean => {
    if (maskAllInputs) return true;
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type === "password" || type === "email" || type === "tel") return true;
    if (SENSITIVE_AUTOCOMPLETE.test(el.getAttribute("autocomplete") || "")) return true;
    return SENSITIVE_NAME.test(`${el.getAttribute("name") || ""} ${el.id}`);
  };
  const maskValue = (v: string) => "*".repeat(Math.min(v.length, 32));

  const abs = (url: string, base: string = doc.baseURI): string => {
    const u = url.trim();
    if (!u || u.startsWith("#") || /^(data|blob|about|mailto|tel):/i.test(u)) return url;
    try {
      return new URL(u, base).href;
    } catch {
      return url;
    }
  };
  const absSrcset = (v: string) =>
    v
      .split(",")
      .map((part) => {
        const p = part.trim();
        const sp = p.search(/\s/);
        return sp < 0 ? abs(p) : abs(p.slice(0, sp)) + p.slice(sp);
      })
      .join(", ");
  const absCss = (css: string, base: string = doc.baseURI) =>
    css.replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/g, (_m, q: string, u: string) => {
      const full = abs(u, base);
      return local?.isLocal(full) ? 'url("")' : `url(${q}${full}${q})`;
    });

  /** A file inside the app: an image is added to the recording as soon as it is loaded, other addresses are dropped. */
  const localUrl = (el: Element, attr: string, url: string): string | null => {
    if (el.tagName === "A") return "#";
    if (el.tagName !== "IMG" || attr !== "src") return null;
    const now = local!.image(url, (data) => {
      const id = ids.get(el);
      if (id !== undefined && el.isConnected && abs(el.getAttribute("src") || "") === url) emit(EventType.Mutation, { r: [], a: [], t: [], at: [{ id, k: "src", v: data }] });
    });
    return now || null;
  };

  /** Sanitised attribute value, or null to drop the attribute. */
  const attrValue = (el: Element, name: string, value: string): string | null => {
    const n = name.toLowerCase();
    if (n.startsWith("on")) return null;
    if (n === "value" && isFormControl(el) && !isCheckable(el)) return valueMasked(el) ? maskValue(value) : value;
    if (URL_ATTRS.has(n)) {
      if (/^\s*javascript:/i.test(value)) return null;
      const url = abs(value);
      return local?.isLocal(url) ? localUrl(el, n, url) : url;
    }
    if (n === "srcset") return local ? null : absSrcset(value);
    if (n === "style") return absCss(value);
    return value;
  };

  const sheetText = (el: HTMLStyleElement | HTMLLinkElement): string | null => {
    try {
      const sheet = el.sheet;
      if (!sheet) return null;
      const rules = sheet.cssRules; // throws for cross-origin sheets
      let out = "";
      for (let i = 0; i < rules.length; i++) out += rules[i].cssText + "\n";
      return absCss(out, sheet.href || doc.baseURI);
    } catch {
      return null;
    }
  };
  const styleCss = (el: Element): string | null => {
    if (el.tagName === "STYLE") return sheetText(el as HTMLStyleElement) ?? absCss(el.textContent || "");
    return sheetText(el as HTMLLinkElement);
  };
  const isStylesheetLink = (el: Element) => el.tagName === "LINK" && /(^|\s)stylesheet(\s|$)/i.test(el.getAttribute("rel") || "");

  // ---------------------------------------------------------------- serialisation

  const serialize = (n: Node): SNode | null => {
    switch (n.nodeType) {
      case 9: {
        const id = assign(n);
        return { id, t: 9, c: children(n) };
      }
      case 10: {
        const d = n as DocumentType;
        return { id: assign(n), t: 10, n: d.name, p: d.publicId || undefined, s: d.systemId || undefined };
      }
      case 3: {
        const parent = n.parentNode;
        if (parent && (parent.nodeName === "STYLE" || parent.nodeName === "TEXTAREA")) return null;
        const raw = n.textContent || "";
        return { id: assign(n), t: 3, x: textMasked(n) ? maskText(raw) : raw };
      }
      case 1:
        return serializeElement(n as Element);
      default:
        return null; // comments, processing instructions
    }
  };

  const children = (n: Node): SNode[] => {
    const out: SNode[] = [];
    for (let c = n.firstChild; c; c = c.nextSibling) {
      const s = serialize(c);
      if (s) out.push(s);
    }
    return out;
  };

  const serializeElement = (el: Element): SNode | null => {
    const tag = el.tagName;
    if (SKIP_TAGS.has(tag)) return null;
    if (tag === "LINK" && /preload|prefetch|modulepreload/i.test(el.getAttribute("rel") || "")) return null;
    const svg = el.namespaceURI === SVG_NS;
    const node: SElement = { id: assign(el), t: 1, g: svg ? el.localName : el.localName.toLowerCase(), a: {}, c: [] };
    if (svg) node.ns = 1;

    if (isBlocked(el)) {
      const r = el.getBoundingClientRect();
      if (el.id) node.a.id = el.id;
      const cls = el.getAttribute("class");
      if (cls) node.a.class = cls;
      node.a["data-if-blocked"] = "";
      node.a.style =
        `display:inline-block;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;` +
        "background:repeating-linear-gradient(45deg,#d9d9d9 0 8px,#ececec 8px 16px)";
      return node;
    }

    if (isStylesheetLink(el)) {
      const css = styleCss(el);
      if (css !== null) {
        converted.add(el);
        const media = el.getAttribute("media");
        return { id: node.id, t: 1, g: "style", a: media ? { media } : {}, c: [], css };
      }
      const href = abs(el.getAttribute("href") || "");
      if (local?.isLocal(href)) {
        // The browser does not let the page read this one (file:// files count as foreign to each other).
        const text = (css: string) => absCss(css, href);
        const now = local.css(href, (late) => {
          const id = ids.get(el);
          if (id !== undefined) emit(EventType.Style, { id, css: text(late) });
        });
        return { id: node.id, t: 1, g: "style", a: {}, c: [], css: text(now ?? "") };
      }
    }

    for (const attr of Array.from(el.attributes)) {
      const v = attrValue(el, attr.name, attr.value);
      if (v !== null) node.a[attr.name] = v;
    }

    if (tag === "STYLE") {
      node.css = styleCss(el) ?? "";
      return node;
    }
    if (isFormControl(el)) {
      if (isCheckable(el)) node.k = (el as HTMLInputElement).checked;
      else {
        const v = el.value;
        if (v) node.v = valueMasked(el) ? maskValue(v) : v;
      }
    }
    if (tag !== "TEXTAREA") node.c = children(el);
    if (el.scrollLeft || el.scrollTop) {
      if (el !== doc.documentElement && el !== doc.body) node.sc = [Math.round(el.scrollLeft), Math.round(el.scrollTop)];
    }
    return node;
  };

  // ---------------------------------------------------------------- snapshot

  const snapshot = () => {
    ids = new WeakMap();
    converted = new WeakSet();
    pendingPointer.length = 0;
    emit(EventType.Meta, { v: FORMAT_VERSION, href: opts.href?.() ?? location.origin + location.pathname, width: win.innerWidth, height: win.innerHeight });
    const node = serialize(doc) as SNode & { t: 9 };
    emit(EventType.Snapshot, { node, scroll: [Math.round(win.scrollX), Math.round(win.scrollY)] });
  };

  // ---------------------------------------------------------------- mutations

  const pendingStyles = new Set<Element>();
  let stylesScheduled = false;
  const emitStyle = (el: Element) => {
    const id = ids.get(el);
    if (id === undefined || !el.isConnected) return;
    const css = styleCss(el);
    if (css !== null) emit(EventType.Style, { id, css });
  };
  const queueStyle = (el: Element) => {
    pendingStyles.add(el);
    if (stylesScheduled) return;
    stylesScheduled = true;
    queueMicrotask(() => {
      stylesScheduled = false;
      pendingStyles.forEach(emitStyle);
      pendingStyles.clear();
    });
  };

  const processMutations = (records: MutationRecord[]) => {
    const removes: MutationData["r"] = [];
    const added = new Set<Node>();
    const texts = new Set<Node>();
    const attrs = new Map<Element, Set<string>>();

    for (const m of records) {
      const target = m.target;
      if (m.type === "childList") {
        if (target.nodeName === "STYLE") {
          queueStyle(target as Element);
          continue;
        }
        m.removedNodes.forEach((n) => {
          added.delete(n);
          const id = ids.get(n);
          const pid = ids.get(target);
          if (id !== undefined && pid !== undefined) {
            removes.push({ p: pid, id });
            ids.delete(n);
          }
        });
        m.addedNodes.forEach((n) => added.add(n));
      } else if (m.type === "characterData") {
        const parent = target.parentNode;
        if (parent && parent.nodeName === "STYLE") queueStyle(parent as Element);
        else texts.add(target);
      } else if (m.type === "attributes" && m.attributeName) {
        const el = target as Element;
        let set = attrs.get(el);
        if (!set) attrs.set(el, (set = new Set()));
        set.add(m.attributeName);
      }
    }

    // Additions: keep connected roots (nodes whose ancestors weren't also added) under a recorded parent.
    const roots: Node[] = [];
    added.forEach((n) => {
      if (!n.isConnected || n.getRootNode() !== doc) return;
      for (let p = n.parentNode; p; p = p.parentNode) if (added.has(p)) return;
      roots.push(n);
    });
    // Reverse document order: a node's following siblings are emitted (and therefore exist in the player) first.
    roots.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1));
    const adds: MutationData["a"] = [];
    for (const n of roots) {
      const parent = n.parentNode as Node;
      const pid = ids.get(parent);
      if (pid === undefined) continue;
      if (parent.nodeType === 1) {
        const pel = parent as Element;
        if (pel.tagName === "STYLE") {
          queueStyle(pel);
          continue;
        }
        if (pel.tagName === "TEXTAREA" || isBlocked(pel) || converted.has(pel)) continue;
      }
      const node = serialize(n);
      if (!node) continue;
      let nid: number | null = null;
      for (let s = n.nextSibling; s; s = s.nextSibling) {
        const i = ids.get(s);
        if (i !== undefined) {
          nid = i;
          break;
        }
      }
      adds.push({ p: pid, n: nid, node });
    }

    const textOut: MutationData["t"] = [];
    texts.forEach((n) => {
      const id = ids.get(n);
      if (id === undefined || !n.isConnected) return;
      const raw = n.textContent || "";
      textOut.push({ id, x: textMasked(n) ? maskText(raw) : raw });
    });

    const attrOut: MutationData["at"] = [];
    attrs.forEach((names, el) => {
      const id = ids.get(el);
      if (id === undefined || !el.isConnected || converted.has(el) || isBlocked(el)) return;
      names.forEach((k) => {
        const raw = el.getAttribute(k);
        if (raw === null) {
          attrOut.push({ id, k, v: null });
          return;
        }
        const v = attrValue(el, k, raw);
        if (v !== null) attrOut.push({ id, k, v });
      });
      if (el.tagName === "LINK" && isStylesheetLink(el)) queueStyle(el);
    });

    if (removes.length || adds.length || textOut.length || attrOut.length) {
      emit(EventType.Mutation, { r: removes, a: adds, t: textOut, at: attrOut });
    }
  };

  // ---------------------------------------------------------------- interaction

  const on = (target: EventTarget, type: string, fn: (e: Event) => void) => {
    const o = { capture: true, passive: true };
    target.addEventListener(type, fn, o);
    cleanups.push(() => target.removeEventListener(type, fn, o));
  };

  const pendingPointer: [number, number, number][] = [];
  let pointerStart = 0;
  let lastSample = 0;
  const flushPointer = () => {
    if (!pendingPointer.length) return;
    emit(EventType.Pointer, { p: pendingPointer.splice(0) }, pointerStart);
  };
  const onPointer = (x: number, y: number) => {
    const now = Date.now();
    if (now - lastSample < pointerSampleMs) return;
    lastSample = now;
    if (!pendingPointer.length) pointerStart = now;
    pendingPointer.push([Math.round(x), Math.round(y), now - pointerStart]);
    if (pendingPointer.length >= MAX_POINTS) flushPointer();
  };

  const nearestId = (t: EventTarget | null): number | undefined => {
    for (let n = t as Node | null; n; n = n.parentNode) {
      const id = ids.get(n);
      if (id !== undefined) return id;
    }
    return undefined;
  };

  const scrollTimers = new Map<EventTarget, ReturnType<typeof setTimeout>>();
  const emitScroll = (target: EventTarget) => {
    scrollTimers.delete(target);
    if (target === doc || target === win) {
      const id = ids.get(doc);
      if (id !== undefined) emit(EventType.Scroll, { id, x: Math.round(win.scrollX), y: Math.round(win.scrollY) });
      return;
    }
    const el = target as Element;
    const id = ids.get(el);
    if (id !== undefined) emit(EventType.Scroll, { id, x: Math.round(el.scrollLeft), y: Math.round(el.scrollTop) });
  };

  const emitInput = (e: Event) => {
    const el = e.target as Element | null;
    if (!el || !isFormControl(el)) return;
    const id = ids.get(el);
    if (id === undefined) return;
    if (isCheckable(el)) {
      const input = el as HTMLInputElement;
      emit(EventType.Input, { id, k: input.checked });
      // Selecting a radio unchecks the rest of its group without events of their own.
      if (input.type === "radio" && input.name && input.checked) {
        doc.querySelectorAll(`input[type=radio][name="${input.name.replace(/"/g, '\\"')}"]`).forEach((other) => {
          const oid = ids.get(other);
          if (other !== input && oid !== undefined) emit(EventType.Input, { id: oid, k: false });
        });
      }
      return;
    }
    const v = el.value;
    emit(EventType.Input, { id, v: valueMasked(el) ? maskValue(v) : v });
  };

  let resizeTimer: ReturnType<typeof setTimeout> | null = null;

  // ---------------------------------------------------------------- CSSOM

  const proto = typeof CSSStyleSheet !== "undefined" ? CSSStyleSheet.prototype : null;
  const origInsert = proto?.insertRule;
  const origDelete = proto?.deleteRule;
  const sheetChanged = (sheet: CSSStyleSheet) => {
    const owner = sheet.ownerNode as Element | null;
    if (owner && ids.has(owner)) queueStyle(owner);
  };

  // ---------------------------------------------------------------- start

  const start = () => {
    if (stopped) return;
    snapshot();
    const mo = new MutationObserver(processMutations);
    mo.observe(doc, { childList: true, subtree: true, attributes: true, characterData: true });
    cleanups.push(() => mo.disconnect());

    if (proto && origInsert && origDelete) {
      proto.insertRule = function (this: CSSStyleSheet, rule: string, index?: number) {
        const r = origInsert.call(this, rule, index);
        try {
          sheetChanged(this);
        } catch {
          /* never break the page */
        }
        return r;
      };
      proto.deleteRule = function (this: CSSStyleSheet, index: number) {
        origDelete.call(this, index);
        try {
          sheetChanged(this);
        } catch {
          /* never break the page */
        }
      };
      cleanups.push(() => {
        proto.insertRule = origInsert;
        proto.deleteRule = origDelete;
      });
    }

    on(doc, "mousemove", (e) => onPointer((e as MouseEvent).clientX, (e as MouseEvent).clientY));
    on(doc, "touchmove", (e) => {
      const t = (e as TouchEvent).touches[0];
      if (t) onPointer(t.clientX, t.clientY);
    });
    on(doc, "click", (e) => {
      const me = e as MouseEvent;
      const id = nearestId(me.target);
      if (id === undefined) return;
      flushPointer();
      emit(EventType.Click, { id, x: Math.round(me.clientX), y: Math.round(me.clientY) });
    });
    on(doc, "scroll", (e) => {
      const target = e.target === doc ? doc : (e.target as EventTarget);
      if (scrollTimers.has(target)) return;
      scrollTimers.set(target, setTimeout(() => emitScroll(target), scrollThrottleMs));
    });
    on(doc, "input", emitInput);
    on(doc, "change", emitInput);
    on(win, "resize", () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => emit(EventType.Viewport, { width: win.innerWidth, height: win.innerHeight }), 200);
    });
    const pointerTimer = setInterval(flushPointer, POINTER_FLUSH_MS);
    cleanups.push(() => clearInterval(pointerTimer));
  };

  if (doc.readyState === "loading") {
    const onReady = () => start();
    doc.addEventListener("DOMContentLoaded", onReady, { once: true });
    cleanups.push(() => doc.removeEventListener("DOMContentLoaded", onReady));
  } else start();

  return {
    snapshot: () => {
      if (!stopped) {
        flushPointer();
        snapshot();
      }
    },
    stop: () => {
      if (stopped) return;
      flushPointer();
      stopped = true;
      cleanups.forEach((fn) => fn());
      cleanups.length = 0;
      scrollTimers.forEach((t) => clearTimeout(t));
      if (resizeTimer) clearTimeout(resizeTimer);
    },
  };
}
