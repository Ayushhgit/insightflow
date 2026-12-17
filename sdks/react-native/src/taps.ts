/** Tells taps from scrolls, and spots the ones people repeat because nothing happened. */

const TAP_MOVE_PX = 10;
const TAP_MS = 500;
const RAGE_WINDOW_MS = 1000;
const RAGE_RADIUS_PX = 30;
const RAGE_TAPS = 3;

export interface Tap<T> {
  x: number;
  y: number;
  at: number;
  target: T;
}

/** Follows one finger. Returns a tap when the finger is lifted close to where it came down, and soon. */
export class TouchTracker<T> {
  private down: { x: number; y: number; at: number; target: T } | null = null;
  private far = false;

  start(x: number, y: number, fingers: number, target: T, now: number): void {
    this.down = fingers > 1 ? null : { x, y, at: now, target };
    this.far = false;
  }

  move(x: number, y: number): void {
    if (this.down && Math.hypot(x - this.down.x, y - this.down.y) >= TAP_MOVE_PX) this.far = true;
  }

  end(x: number, y: number, now: number): Tap<T> | null {
    this.move(x, y);
    const d = this.down;
    this.down = null;
    return d && !this.far && now - d.at < TAP_MS ? { x: d.x, y: d.y, at: now, target: d.target } : null;
  }

  /**
   * react-native-gesture-handler takes a touch over as soon as it recognises a gesture, and React Native then sees a
   * cancelled touch. When that happens without any movement, what it recognised was a tap; a scroll always moves first.
   */
  cancel(x: number | undefined, y: number | undefined, now: number): Tap<T> | null {
    const d = this.down;
    if (!d || now - d.at < 25) {
      this.down = null;
      return null;
    }
    return this.end(x ?? d.x, y ?? d.y, now);
  }
}

/** Groups fast taps on one spot. `report` is called once per burst, when it has ended. */
export class RageDetector<T> {
  private taps: Tap<T>[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private report: (last: Tap<T>, count: number) => void) {}

  add(tap: Tap<T>): void {
    this.taps = this.taps.filter((t) => tap.at - t.at <= RAGE_WINDOW_MS);
    this.taps.push(tap);
    const first = this.taps[0];
    if (!this.taps.every((t) => Math.hypot(t.x - first.x, t.y - first.y) <= RAGE_RADIUS_PX)) {
      this.taps = [tap];
      return;
    }
    if (this.taps.length < RAGE_TAPS) return;
    const count = this.taps.length;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.taps = [];
      this.report(tap, count);
    }, RAGE_WINDOW_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.taps = [];
  }
}
