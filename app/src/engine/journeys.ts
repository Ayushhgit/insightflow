/** Navigation paths from each session's ordered pageviews. */
import type { JourneysResponse } from "@/api/types";
import type { SessionRecord } from "../../shared/model";
import { inc, mostCommon } from "./util";

const MAX_SESSIONS = 50_000;
const NODES_PER_STEP = 8;

/** Page sequence of a session, with reloads and repeated SPA pageviews of the same page collapsed. */
export function pageSequence(r: SessionRecord): string[] {
  const seq: string[] = [];
  for (const p of r.pv) if (seq[seq.length - 1] !== p.p) seq.push(p.p);
  return seq;
}

export function journeys(ss: SessionRecord[], page: string | null, stepsIn = 4): JourneysResponse & { sessions_analyzed: number } {
  const steps = Math.max(2, Math.min(5, Math.floor(stepsIn) || 4));
  const seqs = ss
    .slice(0, MAX_SESSIONS)
    .map(pageSequence)
    .filter((s) => s.length);

  const topPaths = new Map<string, number>();
  const entries = new Map<string, number>();
  const exits = new Map<string, number>();
  for (const s of seqs) {
    inc(topPaths, JSON.stringify(s.slice(0, steps)));
    inc(entries, s[0]);
    inc(exits, s[s.length - 1]);
  }

  // Step-indexed Sankey (acyclic by construction). Less common pages per step fold into "Other".
  const perStep = Array.from({ length: steps }, () => new Map<string, number>());
  for (const s of seqs) s.slice(0, steps).forEach((p, i) => inc(perStep[i], p));
  const keep = perStep.map((c) => new Set(mostCommon(c, NODES_PER_STEP).map(([p]) => p)));
  const nodeIndex = new Map<string, number>();
  const nodes: { name: string }[] = [];
  const node = (i: number, p: string) => {
    const name = keep[i].has(p) ? p : "Other";
    const key = `${i}\u0000${name}`;
    let idx = nodeIndex.get(key);
    if (idx === undefined) {
      idx = nodes.length;
      nodeIndex.set(key, idx);
      nodes.push({ name: `${i + 1}. ${name}` });
    }
    return idx;
  };
  const links = new Map<string, number>();
  for (const s of seqs) {
    for (let i = 0; i < Math.min(s.length, steps) - 1; i++) inc(links, `${node(i, s[i])},${node(i + 1, s[i + 1])}`);
  }

  const out: JourneysResponse & { sessions_analyzed: number } = {
    top_paths: mostCommon(topPaths, 20).map(([k, n]) => ({ path: JSON.parse(k) as string[], sessions: n })),
    entries: mostCommon(entries, 20).map(([path, sessions]) => ({ path, sessions })),
    exits: mostCommon(exits, 20).map(([path, sessions]) => ({ path, sessions })),
    sankey: {
      nodes,
      links: mostCommon(links, 200).map(([k, value]) => {
        const [source, target] = k.split(",").map(Number);
        return { source, target, value };
      }),
    },
    sessions_analyzed: seqs.length,
  };
  if (page) {
    const prev = new Map<string, number>();
    const next = new Map<string, number>();
    for (const s of seqs) {
      s.forEach((p, i) => {
        if (p !== page) return;
        inc(prev, i === 0 ? "(entrance)" : s[i - 1]);
        inc(next, i === s.length - 1 ? "(exit)" : s[i + 1]);
      });
    }
    out.page = {
      path: page,
      previous: mostCommon(prev, 15).map(([path, count]) => ({ path, count })),
      next: mostCommon(next, 15).map(([path, count]) => ({ path, count })),
      exit_count: next.get("(exit)") ?? 0,
    };
  }
  return out;
}
