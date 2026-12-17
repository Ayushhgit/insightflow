/**
 * Player for the InsightFlow replay format (see ./types.ts).
 *
 * The page is rebuilt inside a sandboxed iframe (`allow-same-origin` only: recorded pages never run scripts, cannot
 * navigate and cannot receive input). Seeking rebuilds from the latest Snapshot at or before the target time and
 * applies the following events synchronously; playback applies events on a requestAnimationFrame clock with
 * variable speed and optional skipping of inactive periods. A cursor overlay shows pointer movement and clicks.
 */
import {
  EventType,
  FORMAT_VERSION,
  type MetaData,
  type ReplayEvent,
  type SElement,
  type SNode,
  type SnapshotData,
} from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";
const BLANK = "<!DOCTYPE html><html><head></head><body></body></html>";
const INACTIVITY_MS = 3000;

export interface PlayerOptions {
  /** Element the player mounts into. */
  root: HTMLElement;
  speed?: number;
  skipInactive?: boolean;
  /** Show the cursor overlay (default true). */
  cursor?: boolean;
  /** The recording comes from a touch screen: show a fingertip while it touches, not an arrow that stays. */
  touch?: boolean;
  onResize?: (size: { width: number; height: number }) => void;
  onFinish?: () => void;
  onSkip?: (skipping: boolean) => void;
}

export class UnsupportedRecordingError extends Error {}

/** True when the events contain a playable recording in the current format. */
export function isPlayable(events: { type: number; data: unknown }[]): boolean {
  const meta = events.find((e) => e.type === EventType.Meta);
  return !!meta && (meta.data as MetaData)?.v === FORMAT_VERSION && events.some((e) => e.type === EventType.Snapshot);
}

export class Player {
  readonly wrapper: HTMLDivElement;
  readonly iframe: HTMLIFrameElement;
  /** Resolves once the iframe document is ready and the first frame is rendered. */
  readonly ready: Promise<void>;
  readonly start: number;
  readonly duration: number;

  private events: ReplayEvent[];
  private nodes = new Map<number, Node>();
  private docId = -1;
  private idx = 0;
  private time = 0;
  private playing = false;
  private raf = 0;
  private lastFrame = 0;
  private speed: number;
  private skipInactive: boolean;
  private skipping = false;
  private moves: [number, number, number][] = []; // [absolute time, x, y]
  private cursorEl: HTMLDivElement | null = null;
  private fingerTimer: ReturnType<typeof setTimeout> | undefined;
  private size = { width: 1280, height: 800 };
  private destroyed = false;

  constructor(events: ReplayEvent[], private opts: PlayerOptions) {
    if (!isPlayable(events)) throw new UnsupportedRecordingError("Recording is missing a supported snapshot");
    this.events = [...events].sort((a, b) => a.timestamp - b.timestamp);
    this.start = this.events[0].timestamp;
    this.duration = this.events[this.events.length - 1].timestamp - this.start;
    this.speed = opts.speed ?? 1;
    this.skipInactive = opts.skipInactive ?? true;

    const docOwner = opts.root.ownerDocument;
    this.wrapper = docOwner.createElement("div");
    this.wrapper.className = "if-player";
    Object.assign(this.wrapper.style, { position: "relative", overflow: "hidden", transformOrigin: "top left" });
    this.iframe = docOwner.createElement("iframe");
    this.iframe.setAttribute("sandbox", "allow-same-origin");
    this.iframe.setAttribute("title", "Session replay");
    this.iframe.setAttribute("tabindex", "-1");
    Object.assign(this.iframe.style, { border: "0", display: "block", pointerEvents: "none", background: "#fff" });
    this.wrapper.appendChild(this.iframe);
    if (opts.cursor !== false) {
      this.cursorEl = docOwner.createElement("div");
      this.cursorEl.className = "if-player-cursor";
      if (opts.touch) {
        Object.assign(this.cursorEl.style, {
          width: "36px",
          height: "36px",
          margin: "-18px 0 0 -18px",
          borderRadius: "50%",
          background: "rgba(239,68,68,.35)",
          boxShadow: "0 0 0 2px rgba(255,255,255,.9), 0 0 0 3px rgba(0,0,0,.25)",
          opacity: "0",
        });
      } else {
        this.cursorEl.innerHTML =
          '<svg width="18" height="24" viewBox="0 0 18 24"><path d="M1 1l0 19 5-5 4 8 3-1.5-4-8 7 0z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
      }
      Object.assign(this.cursorEl.style, {
        position: "absolute",
        left: "0",
        top: "0",
        pointerEvents: "none",
        transition: "transform 60ms linear",
        transform: "translate(-100px,-100px)",
        zIndex: "2",
      });
      this.wrapper.appendChild(this.cursorEl);
    }
    const meta = this.events.find((e) => e.type === EventType.Meta)!.data as MetaData;
    this.setViewport(meta.width, meta.height);
    opts.root.appendChild(this.wrapper);

    this.ready = new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done || this.destroyed) return;
        done = true;
        this.seek(0);
        resolve();
      };
      this.iframe.addEventListener("load", finish, { once: true });
      this.iframe.srcdoc = BLANK;
      setTimeout(finish, 1500); // environments that never fire load for srcdoc
    });
  }

  // ------------------------------------------------------------------ public API

  getCurrentTime(): number {
    return this.time;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  get viewport(): { width: number; height: number } {
    return { ...this.size };
  }

  play(fromMs?: number): void {
    if (this.destroyed) return;
    if (fromMs !== undefined) this.seek(fromMs);
    else if (this.time >= this.duration) this.seek(0);
    if (this.playing) return;
    this.playing = true;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  pause(atMs?: number): void {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.setSkipping(false);
    if (atMs !== undefined) this.seek(atMs);
  }

  setSpeed(speed: number): void {
    this.speed = speed;
  }

  setSkipInactive(v: boolean): void {
    this.skipInactive = v;
  }

  /** Jump to `ms` from the start; keeps the play/pause state. */
  seek(ms: number): void {
    if (this.destroyed || !this.iframe.contentDocument) return;
    const t = Math.max(0, Math.min(ms, this.duration));
    const target = this.start + t;
    let snap = -1;
    for (let i = 0; i < this.events.length && this.events[i].timestamp <= target; i++) {
      if (this.events[i].type === EventType.Snapshot) snap = i;
    }
    if (snap < 0) snap = this.events.findIndex((e) => e.type === EventType.Snapshot);
    for (let i = snap; i >= 0; i--) {
      const e = this.events[i];
      if (e.type === EventType.Meta || e.type === EventType.Viewport) {
        this.setViewport(e.data.width, e.data.height);
        break;
      }
    }
    this.moves = [];
    let i = snap;
    for (; i < this.events.length && (i === snap || this.events[i].timestamp <= target); i++) this.apply(this.events[i], false);
    this.idx = i;
    this.time = t;
    this.flushMoves(target);
    if (this.opts.touch) this.liftFinger();
    this.lastFrame = performance.now();
  }

  /** Override the viewport size (e.g. to render a full-height page for heatmaps). */
  setViewport(width: number, height: number): void {
    if (!width || !height) return;
    this.size = { width, height };
    this.iframe.width = String(width);
    this.iframe.height = String(height);
    this.iframe.style.width = `${width}px`;
    this.iframe.style.height = `${height}px`;
    this.wrapper.style.width = `${width}px`;
    this.wrapper.style.height = `${height}px`;
    this.opts.onResize?.({ width, height });
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.fingerTimer);
    this.pause();
    this.wrapper.remove();
    this.nodes.clear();
  }

  // ------------------------------------------------------------------ clock

  private frame = (now: number) => {
    if (!this.playing) return;
    const elapsed = Math.min(now - this.lastFrame, 250) * this.speed;
    this.lastFrame = now;
    let next = this.time + elapsed;
    const upcoming = this.events[this.idx];
    if (this.skipInactive && upcoming && upcoming.timestamp - this.start - next > INACTIVITY_MS) {
      next = upcoming.timestamp - this.start - 400;
      this.setSkipping(true);
    } else if (this.skipping && upcoming && upcoming.timestamp - this.start - next < 400) {
      this.setSkipping(false);
    }
    const target = this.start + next;
    while (this.idx < this.events.length && this.events[this.idx].timestamp <= target) {
      this.apply(this.events[this.idx], true);
      this.idx++;
    }
    this.time = Math.min(next, this.duration);
    this.flushMoves(target);
    if (this.time >= this.duration) {
      this.playing = false;
      this.setSkipping(false);
      this.opts.onFinish?.();
      return;
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  private setSkipping(v: boolean) {
    if (this.skipping === v) return;
    this.skipping = v;
    this.opts.onSkip?.(v);
  }

  private flushMoves(until: number) {
    let last: [number, number] | null = null;
    while (this.moves.length && this.moves[0][0] <= until) {
      const m = this.moves.shift()!;
      last = [m[1], m[2]];
    }
    if (last) this.moveCursor(last[0], last[1]);
  }

  private moveCursor(x: number, y: number) {
    const el = this.cursorEl;
    if (!el) return;
    if (this.opts.touch) {
      // A new touch starts where it lands; only a finger that is already down glides.
      el.style.transition = el.style.opacity === "0" ? "opacity 120ms" : "transform 100ms linear, opacity 250ms";
      el.style.opacity = "1";
      clearTimeout(this.fingerTimer);
      this.fingerTimer = setTimeout(() => this.liftFinger(), 350);
    }
    el.style.transform = `translate(${x}px,${y}px)`;
  }

  private liftFinger() {
    clearTimeout(this.fingerTimer);
    if (this.cursorEl) this.cursorEl.style.opacity = "0";
  }

  private ripple(x: number, y: number) {
    const owner = this.wrapper.ownerDocument;
    const r = owner.createElement("div");
    Object.assign(r.style, {
      position: "absolute",
      left: `${x - 14}px`,
      top: `${y - 14}px`,
      width: "28px",
      height: "28px",
      borderRadius: "50%",
      border: "3px solid rgba(239,68,68,.9)",
      pointerEvents: "none",
      zIndex: "1",
      transition: "transform 450ms ease-out, opacity 450ms ease-out",
    });
    this.wrapper.appendChild(r);
    requestAnimationFrame(() => {
      r.style.transform = "scale(1.8)";
      r.style.opacity = "0";
    });
    setTimeout(() => r.remove(), 500);
  }

  // ------------------------------------------------------------------ applying events

  private apply(e: ReplayEvent, live: boolean) {
    try {
      switch (e.type) {
        case EventType.Meta:
        case EventType.Viewport:
          this.setViewport(e.data.width, e.data.height);
          break;
        case EventType.Snapshot:
          this.rebuild(e.data);
          break;
        case EventType.Mutation: {
          const d = e.data;
          for (const r of d.r) {
            const n = this.nodes.get(r.id);
            n?.parentNode?.removeChild(n);
            this.nodes.delete(r.id);
          }
          for (const a of d.a) {
            const parent = this.nodes.get(a.p);
            if (!parent) continue;
            const built = this.build(a.node, this.doc());
            if (!built) continue;
            const next = a.n === null ? null : this.nodes.get(a.n);
            if (next && next.parentNode === parent) parent.insertBefore(built, next);
            else parent.appendChild(built);
          }
          for (const t of d.t) {
            const n = this.nodes.get(t.id);
            if (n) n.textContent = t.x;
          }
          for (const at of d.at) {
            const el = this.nodes.get(at.id) as Element | undefined;
            if (!el || el.nodeType !== 1) continue;
            if (at.v === null) el.removeAttribute(at.k);
            else this.setAttr(el, at.k, at.v);
          }
          break;
        }
        case EventType.Style: {
          const el = this.nodes.get(e.data.id);
          if (el) el.textContent = e.data.css;
          break;
        }
        case EventType.Input: {
          const el = this.nodes.get(e.data.id) as HTMLInputElement | undefined;
          if (!el) break;
          if (e.data.k !== undefined) el.checked = e.data.k;
          if (e.data.v !== undefined) el.value = e.data.v;
          break;
        }
        case EventType.Scroll: {
          const { id, x, y } = e.data;
          if (id === this.docId) {
            const se = this.doc().scrollingElement;
            if (se) {
              se.scrollLeft = x;
              se.scrollTop = y;
            }
          } else {
            const el = this.nodes.get(id) as Element | undefined;
            if (el) {
              el.scrollLeft = x;
              el.scrollTop = y;
            }
          }
          break;
        }
        case EventType.Pointer:
          for (const [x, y, dt] of e.data.p) this.moves.push([e.timestamp + dt, x, y]);
          if (!live) this.flushMoves(Number.POSITIVE_INFINITY);
          break;
        case EventType.Click:
          this.moves = this.moves.filter((m) => m[0] > e.timestamp);
          this.moveCursor(e.data.x, e.data.y);
          if (live) this.ripple(e.data.x, e.data.y);
          break;
      }
    } catch {
      /* a malformed event must not stop playback */
    }
  }

  private doc(): Document {
    return this.iframe.contentDocument as Document;
  }

  private rebuild(data: SnapshotData) {
    const doc = this.doc();
    this.nodes.clear();
    this.docId = data.node.id;
    this.nodes.set(data.node.id, doc);
    const htmlNode = data.node.c.find((c): c is SElement => c.t === 1);
    if (htmlNode) {
      const built = this.build(htmlNode, doc);
      if (built) {
        if (doc.documentElement) doc.replaceChild(built, doc.documentElement);
        else doc.appendChild(built);
      }
    }
    const se = doc.scrollingElement;
    if (se) {
      se.scrollLeft = data.scroll[0];
      se.scrollTop = data.scroll[1];
    }
    this.restoreScroll(htmlNode);
  }

  private restoreScroll(n: SNode | undefined) {
    if (!n || n.t !== 1) return;
    if (n.sc) {
      const el = this.nodes.get(n.id) as Element | undefined;
      if (el) {
        el.scrollLeft = n.sc[0];
        el.scrollTop = n.sc[1];
      }
    }
    for (const c of n.c) this.restoreScroll(c);
  }

  private setAttr(el: Element, k: string, v: string) {
    const name = k.toLowerCase();
    if (name.startsWith("on")) return;
    if (el.localName === "iframe" && (name === "src" || name === "srcdoc")) return;
    if (el.localName === "meta" && name === "http-equiv") return;
    try {
      el.setAttribute(k, v);
    } catch {
      return; // invalid attribute name
    }
    if (name === "value" && (el.localName === "input" || el.localName === "textarea")) (el as HTMLInputElement).value = v;
  }

  private build(n: SNode, doc: Document): Node | null {
    if (n.t === 3) {
      const t = doc.createTextNode(n.x);
      this.nodes.set(n.id, t);
      return t;
    }
    if (n.t !== 1) return null;
    let el: Element;
    try {
      el = n.ns ? doc.createElementNS(SVG_NS, n.g) : doc.createElement(n.g);
    } catch {
      return null;
    }
    this.nodes.set(n.id, el);
    for (const k in n.a) this.setAttr(el, k, n.a[k]);
    if (n.css !== undefined) el.textContent = n.css;
    for (const c of n.c) {
      const b = this.build(c, doc);
      if (b) el.appendChild(b);
    }
    if (n.k !== undefined) (el as HTMLInputElement).checked = n.k;
    if (n.v !== undefined) (el as HTMLInputElement).value = n.v;
    return el;
  }
}
