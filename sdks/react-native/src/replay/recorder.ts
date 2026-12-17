/**
 * Records the app as a series of pictures plus touches. A picture is taken only when something may have changed, only the
 * difference to the last one is kept, and the pace follows how long taking one really costs on this phone.
 */
import { canMeasureNow, currentRoot, HOST_VIEW, measureLater, measureNow, nativeTag, walk, type Fiber, type Rect } from "../fiber";
import { diff, isEmpty } from "./diff";
import { encodeFrame } from "./frames";
import { CLICK, FORMAT_VERSION, META, MUTATION, POINTER, SNAPSHOT, type ElementNode, type Node, type ReplayEvent } from "./format";
import { drawScreen, type Picture } from "./wireframe";

const DOC = 1;
const HTML = 2;
const HEAD = 3;
const STYLE = 4;
const BODY = 5;

const CSS =
  "html,body{margin:0;height:100%;overflow:hidden}" +
  'body{position:relative;background:#fff;color:#000;font:14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
  "div,svg,img{position:absolute;box-sizing:border-box}div{isolation:isolate}i{box-sizing:border-box}";

/** How soon to look again after a screen change, a tap, and while a finger moves. */
const SETTLE_SCREEN_MS = 400;
const SETTLE_TAP_MS = 350;
const ACTIVE_MS = 1000;
const IDLE_MS = 4000;
/** After this long without touches or changes the screen is only checked now and then. */
const ACTIVE_FOR_MS = 6000;
const MIN_GAP_MS = 500;
/** Share of the JavaScript thread that pictures may take. */
const MAX_LOAD = 0.04;
const FULL_EVERY_MS = 10 * 60_000;
const MAX_SESSION_BYTES = 8 * 1024 * 1024;
const FRAME_EVENTS = 100;
const POINTER_MS = 100;

export interface RecorderOptions {
  anyFiber: () => Fiber | null;
  /** Current session id and screen URL, or null while there is nothing to record. */
  where: () => { session: string; href: string } | null;
  send: (session: string, frame: Uint8Array) => void;
  /** Frames of a session are numbered without repeats, also when the app was restarted in between. */
  firstIndex: (session: string) => number;
  nextIndex: (session: string, next: number) => void;
  maskAllText: () => boolean;
  maskAllInputs: () => boolean;
  fontScale: () => number;
  ios: boolean;
  log: (msg: string) => void;
}

export class Recorder {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private due = 0;
  private last: Picture | null = null;
  private lastFull = 0;
  private session = "";
  private href = "";
  private index = 0;
  private bytes = 0;
  private events: ReplayEvent[] = [];
  private activeUntil = 0;
  private lastShot = 0;
  private gap = MIN_GAP_MS;
  private busy = false;
  private running = false;
  private path: [number, number, number][] = [];
  private pathStart = 0;

  constructor(private o: RecorderOptions) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.active();
    this.schedule(SETTLE_SCREEN_MS);
  }

  /** Stops taking pictures. What was recorded is handed over first. */
  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.flush();
    this.last = null;
  }

  screenChanged(): void {
    this.active();
    this.schedule(SETTLE_SCREEN_MS);
  }

  tap(x: number, y: number): void {
    if (!this.running) return;
    this.active();
    this.endPath();
    this.push({ type: CLICK, timestamp: Date.now(), data: { id: BODY, x: Math.round(x), y: Math.round(y) } });
    this.schedule(SETTLE_TAP_MS);
  }

  /** A moving finger. */
  move(x: number, y: number): void {
    if (!this.running) return;
    this.active();
    const now = Date.now();
    if (!this.path.length) this.pathStart = now;
    const last = this.path[this.path.length - 1];
    if (last && now - this.pathStart - last[2] < POINTER_MS) return;
    this.path.push([Math.round(x), Math.round(y), now - this.pathStart]);
    if (this.path.length >= 50) this.endPath();
    this.schedule(ACTIVE_MS);
  }

  endPath(): void {
    if (this.path.length > 1) this.push({ type: POINTER, timestamp: this.pathStart, data: { p: this.path } });
    this.path = [];
  }

  /** Hands everything recorded so far to the uploader. */
  flush(): void {
    if (!this.events.length) return;
    const events = this.events;
    this.events = [];
    try {
      const frame = encodeFrame(this.index++, events);
      this.bytes += frame.byteLength;
      this.o.nextIndex(this.session, this.index);
      this.o.send(this.session, frame);
    } catch (e) {
      this.o.log(`replay frame dropped: ${String(e)}`);
    }
  }

  private active(): void {
    this.activeUntil = Date.now() + ACTIVE_FOR_MS;
  }

  /** Takes a picture in `ms`, or earlier if one is already planned. */
  private schedule(ms: number): void {
    if (!this.running) return;
    const at = Math.max(Date.now() + ms, this.lastShot + this.gap);
    if (this.timer && this.due <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.due = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.shoot();
    }, at - Date.now());
  }

  private async shoot(): Promise<void> {
    if (!this.running || this.busy) return;
    this.busy = true;
    try {
      const where = this.o.where();
      if (where) {
        if (where.session !== this.session) this.newSession(where.session);
        if (this.bytes < MAX_SESSION_BYTES) {
          const started = Date.now();
          const picture = await this.draw();
          this.lastShot = Date.now();
          if (canMeasureNow()) this.gap = Math.max(MIN_GAP_MS, (this.lastShot - started) / MAX_LOAD);
          if (picture && this.running) this.keep(picture, where.href);
        }
      }
    } catch (e) {
      this.o.log(`no picture: ${String(e)}`);
    } finally {
      this.busy = false;
      this.schedule(Date.now() < this.activeUntil ? ACTIVE_MS : IDLE_MS);
    }
  }

  private newSession(id: string): void {
    this.flush();
    this.session = id;
    this.index = this.o.firstIndex(id);
    this.bytes = 0;
    this.last = null;
  }

  private async draw(): Promise<Picture | null> {
    const root = currentRoot(this.o.anyFiber());
    if (!root) return null;
    let rectOf: (f: Fiber) => Rect | null = measureNow;
    if (!canMeasureNow()) {
      const views: Fiber[] = [];
      walk(root, (f) => {
        if (f.tag === HOST_VIEW) views.push(f);
      });
      const rects = await measureLater(views);
      rectOf = (f) => rects.get(nativeTag(f) ?? -1) ?? null;
    }
    return drawScreen(root, {
      maskAllText: this.o.maskAllText(),
      maskAllInputs: this.o.maskAllInputs(),
      fontScale: this.o.fontScale(),
      ios: this.o.ios,
      rectOf,
    });
  }

  private keep(p: Picture, href: string): void {
    const now = Date.now();
    const prev = this.last;
    const fresh = !prev || href !== this.href || p.width !== prev.width || p.height !== prev.height || now - this.lastFull > FULL_EVERY_MS;
    if (!fresh) {
      const m = diff(BODY, prev.children, p.children);
      if (isEmpty(m)) return;
      this.active(); // something moves by itself: keep looking
      if (m.a.length + m.r.length + m.at.length < 400) {
        this.last = p;
        this.push({ type: MUTATION, timestamp: now, data: m });
        return;
      }
    }
    this.last = p;
    this.href = href;
    this.lastFull = now;
    this.push({ type: META, timestamp: now, data: { v: FORMAT_VERSION, href, width: p.width, height: p.height } });
    this.push({ type: SNAPSHOT, timestamp: now, data: { scroll: [0, 0], node: documentOf(p.children) } });
  }

  private push(e: ReplayEvent): void {
    // Touches before the first picture of a session have nothing to be drawn on.
    if (!this.last && (e.type === CLICK || e.type === POINTER)) return;
    this.events.push(e);
    if (this.events.length >= FRAME_EVENTS) this.flush();
  }
}

function documentOf(children: Node[]): object {
  const el = (id: number, g: string, c: Node[], css?: string): ElementNode => ({ id, t: 1, g, a: {}, c, ...(css ? { css } : {}) });
  return { id: DOC, t: 9, c: [el(HTML, "html", [el(HEAD, "head", [el(STYLE, "style", [], CSS)]), el(BODY, "body", children)])] };
}
