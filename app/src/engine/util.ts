/** Small numeric and grouping helpers shared by the report modules. */

export const round = (v: number, digits = 1): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

/** Percentage n/d, or null when there is no denominator. */
export function pct(n: number | null | undefined, d: number | null | undefined, digits = 1): number | null {
  if (!d) return null;
  return round((100 * (n ?? 0)) / d, digits);
}

export function changePct(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return round((100 * (cur - prev)) / prev, 1);
}

export function avg(xs: number[]): number | null {
  if (!xs.length) return null;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Quantile with linear interpolation between closest ranks. */
export function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export const median = (xs: number[]) => quantile(xs, 0.5);

export const iso = (ms: number | null | undefined): string | null =>
  ms == null || !Number.isFinite(ms) || ms <= 0 ? null : new Date(ms).toISOString();

/** Group rows by a key and keep a running aggregate per key. */
export function group<T, A>(items: Iterable<T>, key: (t: T) => string, init: () => A, add: (acc: A, t: T) => void): Map<string, A> {
  const out = new Map<string, A>();
  for (const it of items) {
    const k = key(it);
    let a = out.get(k);
    if (a === undefined) {
      a = init();
      out.set(k, a);
    }
    add(a, it);
  }
  return out;
}

/** Most common entries of a counter, ties broken by first insertion (like Python's Counter.most_common). */
export function mostCommon<K>(counts: Map<K, number>, n: number): [K, number][] {
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

export function inc<K>(m: Map<K, number>, k: K, by = 1) {
  m.set(k, (m.get(k) ?? 0) + by);
}

export function parseBool(v: unknown): boolean | null {
  if (v === true || v === "true" || v === "1" || v === 1) return true;
  if (v === false || v === "false" || v === "0" || v === 0) return false;
  return null;
}

export function parseNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** "1 rage click" / "3 rage clicks" for generated text. */
export function count(n: number | null | undefined, one: string, many = `${one}s`): string {
  const v = n ?? 0;
  return `${v} ${v === 1 ? one : many}`;
}
