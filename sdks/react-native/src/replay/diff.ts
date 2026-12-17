/** What changed between two pictures, as one Mutation event. */
import type { ElementNode, Mutation, Node } from "./format";

export function diff(parent: number, before: Node[], after: Node[]): Mutation {
  const m: Mutation = { r: [], a: [], t: [], at: [] };
  compare(parent, before, after, m);
  return m;
}

export const isEmpty = (m: Mutation): boolean => !m.r.length && !m.a.length && !m.t.length && !m.at.length;

const sameKind = (a: Node, b: Node): boolean => a.t === b.t && (a.t === 3 || a.g === (b as ElementNode).g);

function compare(parent: number, before: Node[], after: Node[], m: Mutation): void {
  const old = new Map(before.map((n) => [n.id, n]));
  const stays = inOrder(before, after);
  const keep = new Set<number>();
  for (const n of after) {
    const o = old.get(n.id);
    if (o && stays.has(n.id) && sameKind(o, n)) keep.add(n.id);
  }
  for (const o of before) if (!keep.has(o.id)) m.r.push({ p: parent, id: o.id });
  // From the end, so the element an addition goes in front of is always there already.
  for (let i = after.length - 1; i >= 0; i--) {
    const n = after[i];
    if (!keep.has(n.id)) m.a.push({ p: parent, n: after[i + 1]?.id ?? null, node: n });
  }
  for (const n of after) {
    if (!keep.has(n.id)) continue;
    const o = old.get(n.id)!;
    if (n.t === 3) {
      if (n.x !== (o as typeof n).x) m.t.push({ id: n.id, x: n.x });
      continue;
    }
    const was = o as ElementNode;
    for (const k in n.a) if (n.a[k] !== was.a[k]) m.at.push({ id: n.id, k, v: n.a[k] });
    for (const k in was.a) if (!(k in n.a)) m.at.push({ id: n.id, k, v: null });
    compare(n.id, was.c, n.c, m);
  }
}

/** The largest set of elements whose order did not change; the others are moved by removing and adding them again. */
function inOrder(before: Node[], after: Node[]): Set<number> {
  const position = new Map(before.map((n, i) => [n.id, i]));
  const seq = after.filter((n) => position.has(n.id)).map((n) => ({ id: n.id, at: position.get(n.id)! }));
  if (seq.every((s, i) => i === 0 || s.at > seq[i - 1].at)) return new Set(seq.map((s) => s.id));
  // Longest increasing subsequence.
  const tails: number[] = [];
  const prev: number[] = new Array(seq.length).fill(-1);
  seq.forEach((s, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]].at < s.at) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const out = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.add(seq[i].id);
  return out;
}
