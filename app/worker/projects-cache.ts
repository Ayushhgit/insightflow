/** Project lookup by public tracking key (isolate-level cache) and typed Durable Object stubs. */
import { DEFAULT_SETTINGS, type ProjectSettings } from "../shared/model";
import type { ProjectDO } from "./do/project";
import type { StoreDO } from "./do/store";

export interface ProjectInfo {
  id: string;
  organizationId: string;
  domain: string;
  settings: ProjectSettings;
  quota: number;
}

const TTL_MS = 60_000;
const cache = new Map<string, { until: number; info: ProjectInfo | null }>();

export function parseSettings(raw: string | null | undefined): ProjectSettings {
  let s: Partial<ProjectSettings> = {};
  try {
    s = raw ? JSON.parse(raw) : {};
  } catch {
    s = {};
  }
  return { ...DEFAULT_SETTINGS, ...s };
}

export async function projectByKey(env: Env, key: string): Promise<ProjectInfo | null> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.info;
  const row = await env.DB.prepare(
    "SELECT p.id, p.organization_id, p.domain, p.settings, s.monthly_event_quota AS quota FROM projects p LEFT JOIN subscriptions s ON s.organization_id = p.organization_id WHERE p.public_key = ?",
  )
    .bind(key)
    .first<{ id: string; organization_id: string; domain: string; settings: string; quota: number | null }>();
  const info: ProjectInfo | null = row
    ? { id: row.id, organizationId: row.organization_id, domain: row.domain, settings: parseSettings(row.settings), quota: row.quota ?? 1_000_000 }
    : null;
  if (cache.size > 5000) cache.clear();
  cache.set(key, { until: Date.now() + TTL_MS, info });
  return info;
}

export function forgetProjectKey(key: string) {
  cache.delete(key);
}

// The config binds the classes by worker name, so the generated Env types them loosely; narrow them here.
export function projectStub(env: Env, projectId: string) {
  return (env.PROJECTS as unknown as DurableObjectNamespace<ProjectDO>).getByName(projectId);
}

export function storeStub(env: Env, projectId: string, day: string) {
  return (env.STORES as unknown as DurableObjectNamespace<StoreDO>).getByName(`${projectId}:${day}`);
}
