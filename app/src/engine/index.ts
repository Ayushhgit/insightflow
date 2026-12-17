/**
 * Analytics engine entry points used by the dashboard's API layer. Reports are computed in the browser from the
 * project's session records (see ./http.ts for loading and caching), so the Worker only stores and serves data.
 */
import { api } from "@/api/client";
import type { Scope } from "@/api/endpoints";
import type { AskResponse, FunnelRequest, FunnelResult, InsightsResponse, SavedFunnel } from "@/api/types";
import { ApiError } from "@/api/client";
import { Analysis } from "./analysis";
import { ask, type ModelTurn } from "./assistant";
import { parseFilters, parseRange } from "./ctx";
import { checkDevice } from "./heatmaps";
import { sourceFor } from "./http";
import { generateInsights } from "./insights";
import { termsFor } from "@/lib/terms";
import { replay, sessionDetail } from "./sessions";

export { sourceFor };

const MEMO_MS = 10_000;
const memo = new Map<string, { at: number; a: Analysis }>();

/** One Analysis per scope for a few seconds, so the widgets of one page share loaded data. */
export function analysis(projectId: string, from?: string, to?: string, filters: unknown = []): Analysis {
  const src = sourceFor(projectId);
  const [f, t] = parseRange(from, to, src.now());
  const fl = parseFilters(filters);
  const key = JSON.stringify([projectId, f, t, fl]);
  const now = Date.now();
  const hit = memo.get(key);
  if (hit && now - hit.at < MEMO_MS) return hit.a;
  for (const [k, v] of memo) if (now - v.at >= MEMO_MS) memo.delete(k);
  const a = new Analysis(src, f, t, fl);
  memo.set(key, { at: now, a });
  return a;
}

export const fromScope = (s: Scope) => analysis(s.projectId, s.from, s.to, s.filters);

/** Drop memoised analyses of a project (after settings or data changed). */
export function invalidate(projectId: string, what: "settings" | "data") {
  const src = sourceFor(projectId);
  if (what === "settings") src.invalidateSettings();
  else src.invalidateData();
  for (const k of [...memo.keys()]) if (k.startsWith(JSON.stringify([projectId]).slice(0, -1))) memo.delete(k);
}

export const sessionOf = (projectId: string, id: string) => sessionDetail(sourceFor(projectId), id);
export const replayOf = (projectId: string, id: string) => replay(sourceFor(projectId), id);
export const device = checkDevice;

export async function funnelFor(body: FunnelRequest & { filters?: unknown; compare?: boolean }): Promise<FunnelResult> {
  const a = analysis(body.project_id, body.date_from, body.date_to, body.filters ?? []);
  return a.funnel(body.steps, body.window_days, body.breakdown ?? null, body.identity ?? "visitor", body.compare ?? false);
}

export async function savedFunnelFor(s: Scope, funnelId: string): Promise<FunnelResult & { funnel: { id: string; name: string } }> {
  const funnels = await api<SavedFunnel[]>(`/projects/${s.projectId}/funnels`);
  const f = funnels.find((x) => x.id === funnelId);
  if (!f) throw new ApiError(404, "Funnel not found");
  const result = await fromScope(s).funnel(f.steps, f.window_days, null, "visitor", true);
  return { funnel: { id: f.id, name: f.name }, ...result };
}

let status: { at: number; data: Promise<{ llm: boolean; model: string | null }> } | null = null;
function aiStatus() {
  if (!status || Date.now() - status.at > 60_000) {
    const data = api<{ llm: boolean; model: string | null }>("/ai/status");
    status = { at: Date.now(), data };
    data.catch(() => (status = null));
  }
  return status.data;
}

export async function askQuestion(body: { project_id: string; question: string; date_from?: string; date_to?: string }): Promise<AskResponse> {
  const q = body.question.trim();
  if (q.length < 3 || q.length > 1000) throw new ApiError(422, "question: 3 to 1000 characters");
  const a = analysis(body.project_id, body.date_from, body.date_to, []);
  const [st, project] = await Promise.all([aiStatus().catch(() => ({ llm: false, model: null })), sourceFor(body.project_id).project()]);
  const call = (messages: unknown[]) => api<ModelTurn>("/ai/messages", { method: "POST", body: { project_id: body.project_id, messages } });
  return ask(a, q, project.kind === "app" ? project.name : project.domain || project.name, st.llm, call, termsFor(project.kind));
}

export async function insightsFor(projectId: string, from: string, to: string): Promise<InsightsResponse> {
  const project = await sourceFor(projectId).project();
  return generateInsights(analysis(projectId, from, to, []), termsFor(project.kind));
}
