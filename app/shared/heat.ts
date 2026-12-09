/**
 * Heatmap accumulation and merging. The ProjectDO accumulates deltas, the StoreDO merges them into the stored
 * part for the day, and the dashboard merges parts across days. All three use these functions.
 */
import type { ClickCell, DeviceType, HeatDevice, HeatIndex, HeatPart, MoveCell } from "./model";

export const SCROLL_BUCKETS = 21; // 0%, 5%, ... 100%
const MAX_SNAPS = 5;
const MAX_CLICK_CELLS = 4000;
const MAX_MOVE_CELLS = 6000;

export function emptyDevice(): HeatDevice {
  return { pv: 0, clicks: 0, c: [], m: [], s: new Array(SCROLL_BUCKETS).fill(0), f: [0, 0, 0], t: {}, snap: [] };
}

const q = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 50) / 50;

/** Mutable accumulator for one (path, device), with keyed cells for fast updates. */
export class DeviceAcc {
  pv = 0;
  clicks = 0;
  cells = new Map<string, ClickCell>();
  moves = new Map<string, MoveCell>();
  s = new Array<number>(SCROLL_BUCKETS).fill(0);
  f: [number, number, number] = [0, 0, 0];
  t: Record<string, string> = {};
  snap: [string, number][] = [];

  click(sel: string, ex: number, ey: number, x: number, y: number, dw: number, dh: number, text: string, kind: "c" | "r" | "d") {
    const exq = q(ex);
    const eyq = q(ey);
    const key = `${sel}|${exq}|${eyq}`;
    let c = this.cells.get(key);
    if (!c) {
      if (this.cells.size >= MAX_CLICK_CELLS) return;
      c = [sel, exq, eyq, 0, 0, 0, 0, 0, 0, 0];
      this.cells.set(key, c);
    }
    if (kind === "c") {
      c[3] += x;
      c[4] += y;
      c[5] += dw;
      c[6] += dh;
      c[7] += 1;
      this.clicks += 1;
    } else if (kind === "r") c[8] += 1;
    else c[9] += 1;
    if (text && !this.t[sel]) this.t[sel] = text.slice(0, 120);
  }

  move(x: number, y: number, dw: number) {
    const xq = Math.round(x / 16) * 16;
    const yq = Math.round(y / 16) * 16;
    const dq = Math.round(dw / 100) * 100;
    const key = `${xq}|${yq}|${dq}`;
    const m = this.moves.get(key);
    if (m) m[3] += 1;
    else if (this.moves.size < MAX_MOVE_CELLS) this.moves.set(key, [xq, yq, dq, 1]);
  }

  scroll(pct: number, fold: number, docH: number) {
    this.pv += 1;
    const top = Math.max(0, Math.min(SCROLL_BUCKETS - 1, Math.floor(pct / 5)));
    for (let i = 0; i <= top; i++) this.s[i] += 1;
    if (fold > 0 && docH > 0) {
      this.f[0] += fold;
      this.f[1] += docH;
      this.f[2] += 1;
    }
  }

  addSnap(sid: string, ts: number) {
    if (this.snap.length < MAX_SNAPS && !this.snap.some((s) => s[0] === sid)) this.snap.push([sid, ts]);
  }

  isEmpty() {
    return !this.pv && !this.cells.size && !this.moves.size && !this.snap.length;
  }

  toDevice(): HeatDevice {
    return { pv: this.pv, clicks: this.clicks, c: [...this.cells.values()], m: [...this.moves.values()], s: this.s, f: this.f, t: this.t, snap: this.snap };
  }

  static from(d: HeatDevice): DeviceAcc {
    const a = new DeviceAcc();
    a.pv = d.pv;
    a.clicks = d.clicks;
    for (const c of d.c) a.cells.set(`${c[0]}|${c[1]}|${c[2]}`, [...c] as ClickCell);
    for (const m of d.m) a.moves.set(`${m[0]}|${m[1]}|${m[2]}`, [...m] as MoveCell);
    a.s = d.s.length === SCROLL_BUCKETS ? [...d.s] : new Array(SCROLL_BUCKETS).fill(0);
    a.f = [...d.f] as [number, number, number];
    a.t = { ...d.t };
    a.snap = d.snap.map((s) => [...s] as [string, number]);
    return a;
  }

  merge(d: HeatDevice) {
    this.pv += d.pv;
    this.clicks += d.clicks;
    for (const c of d.c) {
      const key = `${c[0]}|${c[1]}|${c[2]}`;
      const cur = this.cells.get(key);
      if (cur) for (let i = 3; i < 10; i++) (cur[i] as number) += c[i] as number;
      else if (this.cells.size < MAX_CLICK_CELLS) this.cells.set(key, [...c] as ClickCell);
    }
    for (const m of d.m) {
      const key = `${m[0]}|${m[1]}|${m[2]}`;
      const cur = this.moves.get(key);
      if (cur) cur[3] += m[3];
      else if (this.moves.size < MAX_MOVE_CELLS) this.moves.set(key, [...m] as MoveCell);
    }
    for (let i = 0; i < SCROLL_BUCKETS; i++) this.s[i] += d.s[i] ?? 0;
    for (let i = 0; i < 3; i++) this.f[i] += d.f[i] ?? 0;
    for (const [k, v] of Object.entries(d.t)) if (!this.t[k]) this.t[k] = v;
    for (const [sid, ts] of d.snap) this.addSnap(sid, ts);
  }
}

/** Accumulates heat for many paths. */
export class HeatAcc {
  paths = new Map<string, Map<DeviceType, DeviceAcc>>();

  dev(path: string, device: DeviceType): DeviceAcc {
    let p = this.paths.get(path);
    if (!p) {
      p = new Map();
      this.paths.set(path, p);
    }
    let d = p.get(device);
    if (!d) {
      d = new DeviceAcc();
      p.set(device, d);
    }
    return d;
  }

  get size() {
    return this.paths.size;
  }

  part(path: string): HeatPart | null {
    const devs = this.paths.get(path);
    if (!devs) return null;
    const d: HeatPart["d"] = {};
    for (const [dev, acc] of devs) if (!acc.isEmpty()) d[dev] = acc.toDevice();
    return Object.keys(d).length ? { path, d } : null;
  }

  /** Adds stored parts back (used when a flush fails). */
  absorb(parts: HeatPart[]) {
    for (const p of parts) for (const [dev, d] of Object.entries(p.d) as [DeviceType, HeatDevice][]) this.dev(p.path, dev).merge(d);
  }

  parts(): HeatPart[] {
    const out: HeatPart[] = [];
    for (const [path, devs] of this.paths) {
      const d: HeatPart["d"] = {};
      for (const [dev, acc] of devs) if (!acc.isEmpty()) d[dev] = acc.toDevice();
      if (Object.keys(d).length) out.push({ path, d });
    }
    return out;
  }
}

/** Merge several parts for the same path into one. */
export function mergeParts(path: string, parts: HeatPart[]): HeatPart {
  const devs = new Map<DeviceType, DeviceAcc>();
  for (const p of parts) {
    for (const [dev, d] of Object.entries(p.d) as [DeviceType, HeatDevice][]) {
      const acc = devs.get(dev);
      if (acc) acc.merge(d);
      else devs.set(dev, DeviceAcc.from(d));
    }
  }
  const d: HeatPart["d"] = {};
  for (const [dev, acc] of devs) d[dev] = acc.toDevice();
  return { path, d };
}

export function indexEntry(part: HeatPart): HeatIndex[string] {
  const out: HeatIndex[string] = {};
  for (const [dev, d] of Object.entries(part.d) as [DeviceType, HeatDevice][]) {
    out[dev] = [d.clicks, d.pv, d.snap.length ? 1 : 0];
  }
  return out;
}
