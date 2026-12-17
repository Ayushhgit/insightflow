import type { ProjectKind, ProjectSettings } from "../../shared/model";
import { currentUser, requireOrgRole, requireProject, type ProjectRow } from "../auth";
import { HttpError, int, json, newId, noContent, nowIso, readJson, reqStr, str } from "../http";
import { forgetProjectKey, parseSettings, projectStub } from "../projects-cache";
import type { Router } from "../router";

const BOOL_KEYS = [
  "replay_enabled",
  "capture_clicks",
  "capture_scroll",
  "capture_mousemove",
  "capture_errors",
  "capture_performance",
  "mask_all_inputs",
  "mask_all_text",
  "respect_dnt",
  "require_consent",
  "store_ip",
] as const;
const RATE_KEYS = ["replay_sample_rate", "sample_rate"] as const;
const LIST_KEYS = ["mask_selectors", "block_selectors", "allowed_domains", "conversion_events"] as const;
const WIDGET_TYPES = new Set(["metric", "timeseries", "breakdown", "funnel", "retention", "events"]);

function newPublicKey(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const b = crypto.getRandomValues(new Uint8Array(24));
  return "if_" + [...b].map((x) => alphabet[x % alphabet.length]).join("");
}

function cleanDomain(d: string): string {
  let s = d.trim().toLowerCase();
  for (const p of ["https://", "http://"]) if (s.startsWith(p)) s = s.slice(p.length);
  return s.split("/")[0].slice(0, 253);
}

/** An app's bundle id or package name, kept in `domain`. */
function cleanAppId(d: string): string {
  const s = d.trim().toLowerCase();
  if (s && !/^[a-z0-9][a-z0-9._-]{0,252}$/.test(s)) throw new HttpError(422, "domain: an app id looks like com.example.app");
  return s;
}

const kindOf = (p: Pick<ProjectRow, "kind">): ProjectKind => (p.kind === "app" ? "app" : "web");
const cleanAddress = (kind: ProjectKind, v: string) => (kind === "app" ? cleanAppId(v) : cleanDomain(v));

function settingsPatch(raw: unknown, current: ProjectSettings): ProjectSettings {
  if (raw === undefined || raw === null) return current;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(422, "settings: must be an object");
  const s = raw as Record<string, unknown>;
  const out: ProjectSettings = { ...current };
  for (const k of BOOL_KEYS) {
    if (s[k] === undefined || s[k] === null) continue;
    if (typeof s[k] !== "boolean") throw new HttpError(422, `settings.${k}: must be a boolean`);
    out[k] = s[k] as boolean;
  }
  for (const k of RATE_KEYS) {
    if (s[k] === undefined || s[k] === null) continue;
    const v = s[k];
    if (typeof v !== "number" || v < 0 || v > 1) throw new HttpError(422, `settings.${k}: must be between 0 and 1`);
    out[k] = v;
  }
  for (const k of LIST_KEYS) {
    if (s[k] === undefined || s[k] === null) continue;
    const v = s[k];
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new HttpError(422, `settings.${k}: must be a list of strings`);
    out[k] = (v as string[]).map((x) => x.trim().slice(0, 300)).filter(Boolean).slice(0, 100);
  }
  if (s.retention_days !== undefined && s.retention_days !== null) {
    const v = s.retention_days;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 1095) throw new HttpError(422, "settings.retention_days: must be 1..1095");
    out.retention_days = v;
  }
  return out;
}

export function projectOut(p: ProjectRow, origin: string) {
  const script = `<script async src="${origin}/tracker.js" data-project-id="${p.public_key}"></script>`;
  const npm =
    "npm install @insightflow/tracker\n\n" +
    'import InsightFlow from "@insightflow/tracker";\n\n' +
    `InsightFlow.init({\n  projectId: "${p.public_key}",\n  apiHost: "${origin}",\n});`;
  return {
    id: p.id,
    organization_id: p.organization_id,
    name: p.name,
    kind: kindOf(p),
    domain: p.domain,
    public_key: p.public_key,
    created_at: p.created_at,
    settings: parseSettings(p.settings),
    snippet: script,
    npm_snippet: npm,
  };
}

/** Tell the project's Durable Object about new settings and quota right away. */
async function pushConfig(env: Env, p: ProjectRow) {
  const sub = await env.DB.prepare("SELECT monthly_event_quota AS q FROM subscriptions WHERE organization_id = ?").bind(p.organization_id).first<{ q: number }>();
  await projectStub(env, p.id).configure({ projectId: p.id, settings: parseSettings(p.settings), quota: sub?.q ?? 1_000_000 });
}

function jsonList(rows: Record<string, unknown>[], keys: string[]) {
  return rows.map((r) => {
    const o = { ...r };
    for (const k of keys) if (typeof o[k] === "string") o[k] = JSON.parse(o[k] as string);
    return o;
  });
}

function validateSteps(raw: unknown) {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 10) throw new HttpError(422, "steps: between 2 and 10 steps required");
  return raw.map((s, i) => {
    if (!s || typeof s !== "object") throw new HttpError(422, `steps.${i}: must be an object`);
    const o = s as Record<string, unknown>;
    const step: Record<string, string> = { event: reqStr(o, "event", 1, 200) };
    const path = str(o, "path", { max: 1024, optional: true });
    const label = str(o, "label", { max: 200, optional: true });
    if (path) step.path = path;
    if (label) step.label = label;
    return step;
  });
}

function validateWidgets(raw: unknown) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 40) throw new HttpError(422, "widgets: at most 40 widgets");
  return raw.map((w, i) => {
    if (!w || typeof w !== "object") throw new HttpError(422, `widgets.${i}: must be an object`);
    const o = w as Record<string, unknown>;
    const type = reqStr(o, "type", 1, 40);
    if (!WIDGET_TYPES.has(type)) throw new HttpError(422, `widgets.${i}.type: must be one of ${[...WIDGET_TYPES].sort().join(", ")}`);
    const config = o.config && typeof o.config === "object" && !Array.isArray(o.config) ? o.config : {};
    return { id: str(o, "id", { max: 64, optional: true }) || newId(6), type, title: str(o, "title", { max: 200, optional: true }) ?? "", config };
  });
}

export function projectRoutes(r: Router) {
  r.get("/api/projects", async ({ req, env, url }) => {
    const user = await currentUser(req, env);
    const org = url.searchParams.get("organization_id");
    const q = org
      ? env.DB.prepare(
          "SELECT p.* FROM projects p JOIN memberships m ON m.organization_id = p.organization_id WHERE m.user_id = ? AND p.organization_id = ? ORDER BY p.created_at",
        ).bind(user.id, org)
      : env.DB.prepare("SELECT p.* FROM projects p JOIN memberships m ON m.organization_id = p.organization_id WHERE m.user_id = ? ORDER BY p.created_at").bind(user.id);
    const rows = await q.all<ProjectRow>();
    return json(rows.results.map((p) => projectOut(p, url.origin)));
  });

  r.post("/api/projects", async ({ req, env, url }) => {
    const user = await currentUser(req, env);
    const body = await readJson(req);
    const orgId = reqStr(body, "organization_id", 1, 64);
    await requireOrgRole(env, user.id, orgId, "admin");
    const kind = str(body, "kind", { max: 10, optional: true }) ?? "web";
    if (kind !== "web" && kind !== "app") throw new HttpError(422, "kind: must be web or app");
    const p: ProjectRow = {
      id: newId(),
      organization_id: orgId,
      name: reqStr(body, "name", 1, 200),
      domain: cleanAddress(kind, str(body, "domain", { max: 253, optional: true }) ?? ""),
      public_key: newPublicKey(),
      settings: JSON.stringify(parseSettings("{}")),
      created_at: nowIso(),
      kind,
    };
    await env.DB.prepare("INSERT INTO projects (id, organization_id, name, domain, public_key, settings, created_at, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(p.id, p.organization_id, p.name, p.domain, p.public_key, p.settings, p.created_at, p.kind)
      .run();
    await pushConfig(env, p);
    return json(projectOut(p, url.origin), 201);
  });

  r.get("/api/projects/:id", async ({ req, env, params, url }) => {
    const user = await currentUser(req, env);
    return json(projectOut(await requireProject(env, user.id, params.id), url.origin));
  });

  r.patch("/api/projects/:id", async ({ req, env, params, url }) => {
    const user = await currentUser(req, env);
    const p = await requireProject(env, user.id, params.id, "admin");
    const body = await readJson(req);
    const name = str(body, "name", { min: 1, max: 200, optional: true });
    const domain = str(body, "domain", { max: 253, optional: true });
    if (name !== undefined) p.name = name;
    if (domain !== undefined) p.domain = cleanAddress(kindOf(p), domain);
    p.settings = JSON.stringify(settingsPatch(body.settings, parseSettings(p.settings)));
    await env.DB.prepare("UPDATE projects SET name = ?, domain = ?, settings = ? WHERE id = ?").bind(p.name, p.domain, p.settings, p.id).run();
    forgetProjectKey(p.public_key);
    await pushConfig(env, p);
    return json(projectOut(p, url.origin));
  });

  r.delete("/api/projects/:id", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const p = await requireProject(env, user.id, params.id, "admin");
    await projectStub(env, p.id).destroy();
    await env.DB.prepare("DELETE FROM projects WHERE id = ?").bind(p.id).run();
    forgetProjectKey(p.public_key);
    return noContent();
  });

  r.post("/api/projects/:id/tracking-key", async ({ req, env, params, url }) => {
    const user = await currentUser(req, env);
    const p = await requireProject(env, user.id, params.id, "admin");
    forgetProjectKey(p.public_key);
    p.public_key = newPublicKey();
    await env.DB.prepare("UPDATE projects SET public_key = ? WHERE id = ?").bind(p.public_key, p.id).run();
    return json(projectOut(p, url.origin));
  });

  r.get("/api/projects/:id/install-status", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const p = await requireProject(env, user.id, params.id);
    return json(await projectStub(env, p.id).installStatus());
  });

  r.post("/api/projects/:id/data/delete", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const p = await requireProject(env, user.id, params.id, "admin");
    const body = await readJson(req);
    const visitorId = str(body, "visitor_id", { max: 100, optional: true }) || null;
    const userId = str(body, "user_id", { max: 200, optional: true }) || null;
    if (!visitorId && !userId) throw new HttpError(422, "visitor_id or user_id is required");
    const id = newId();
    await env.DB.prepare("INSERT INTO deletion_requests (id, project_id, visitor_id, user_id, requested_by, status, created_at) VALUES (?, ?, ?, ?, ?, 'scheduled', ?)")
      .bind(id, p.id, visitorId, userId, user.id, nowIso())
      .run();
    // The ProjectDO marks the request completed in D1 once every day of data has been processed.
    const result = await projectStub(env, p.id).deleteVisitor(visitorId, userId, id);
    return json({ status: result.done ? "completed" : "scheduled", id, sessions_deleted: result.sessions });
  });

  // ---- event definitions
  r.get("/api/projects/:id/event-definitions", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id);
    const rows = await env.DB.prepare("SELECT id, name, display_name, description, is_conversion, created_at FROM event_definitions WHERE project_id = ? ORDER BY name")
      .bind(params.id)
      .all<Record<string, unknown>>();
    return json(rows.results.map((d) => ({ ...d, is_conversion: !!d.is_conversion })));
  });

  r.post("/api/projects/:id/event-definitions", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const body = await readJson(req);
    const name = reqStr(body, "name", 1, 200);
    const display = str(body, "display_name", { max: 200, optional: true }) ?? null;
    const desc = str(body, "description", { max: 2000, optional: true }) ?? null;
    const conv = body.is_conversion === true ? 1 : 0;
    await env.DB.prepare(
      "INSERT INTO event_definitions (id, project_id, name, display_name, description, is_conversion, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (project_id, name) DO UPDATE SET display_name = excluded.display_name, description = excluded.description, is_conversion = excluded.is_conversion",
    )
      .bind(newId(), params.id, name, display, desc, conv, nowIso())
      .run();
    const d = await env.DB.prepare("SELECT id, name, display_name, description, is_conversion, created_at FROM event_definitions WHERE project_id = ? AND name = ?")
      .bind(params.id, name)
      .first<Record<string, unknown>>();
    return json({ ...d, is_conversion: !!d?.is_conversion }, 201);
  });

  r.delete("/api/projects/:id/event-definitions/:defId", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const res = await env.DB.prepare("DELETE FROM event_definitions WHERE id = ? AND project_id = ?").bind(params.defId, params.id).run();
    if (!res.meta.changes) throw new HttpError(404, "Event definition not found");
    return noContent();
  });

  // ---- funnels
  const funnelCols = "id, name, steps, window_days, created_at, updated_at";
  r.get("/api/projects/:id/funnels", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id);
    const rows = await env.DB.prepare(`SELECT ${funnelCols} FROM funnels WHERE project_id = ? ORDER BY created_at`).bind(params.id).all<Record<string, unknown>>();
    return json(jsonList(rows.results, ["steps"]));
  });

  r.post("/api/projects/:id/funnels", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const body = await readJson(req);
    const f = {
      id: newId(),
      name: reqStr(body, "name", 1, 200),
      steps: validateSteps(body.steps),
      window_days: int(body, "window_days", 1, 90, 7),
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    await env.DB.prepare("INSERT INTO funnels (id, project_id, name, steps, window_days, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(f.id, params.id, f.name, JSON.stringify(f.steps), f.window_days, user.id, f.created_at, f.updated_at)
      .run();
    return json(f, 201);
  });

  r.get("/api/projects/:id/funnels/:fid", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id);
    const row = await env.DB.prepare(`SELECT ${funnelCols} FROM funnels WHERE id = ? AND project_id = ?`).bind(params.fid, params.id).first<Record<string, unknown>>();
    if (!row) throw new HttpError(404, "Funnel not found");
    return json(jsonList([row], ["steps"])[0]);
  });

  r.put("/api/projects/:id/funnels/:fid", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const body = await readJson(req);
    const name = reqStr(body, "name", 1, 200);
    const steps = validateSteps(body.steps);
    const windowDays = int(body, "window_days", 1, 90, 7);
    const res = await env.DB.prepare("UPDATE funnels SET name = ?, steps = ?, window_days = ?, updated_at = ? WHERE id = ? AND project_id = ?")
      .bind(name, JSON.stringify(steps), windowDays, nowIso(), params.fid, params.id)
      .run();
    if (!res.meta.changes) throw new HttpError(404, "Funnel not found");
    const row = await env.DB.prepare(`SELECT ${funnelCols} FROM funnels WHERE id = ?`).bind(params.fid).first<Record<string, unknown>>();
    return json(jsonList([row!], ["steps"])[0]);
  });

  r.delete("/api/projects/:id/funnels/:fid", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const res = await env.DB.prepare("DELETE FROM funnels WHERE id = ? AND project_id = ?").bind(params.fid, params.id).run();
    if (!res.meta.changes) throw new HttpError(404, "Funnel not found");
    return noContent();
  });

  // ---- dashboards
  const dashCols = "id, name, widgets, created_at, updated_at";
  r.get("/api/projects/:id/dashboards", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id);
    const rows = await env.DB.prepare(`SELECT ${dashCols} FROM dashboards WHERE project_id = ? ORDER BY created_at`).bind(params.id).all<Record<string, unknown>>();
    return json(jsonList(rows.results, ["widgets"]));
  });

  r.post("/api/projects/:id/dashboards", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const body = await readJson(req);
    const d = { id: newId(), name: reqStr(body, "name", 1, 200), widgets: validateWidgets(body.widgets), created_at: nowIso(), updated_at: nowIso() };
    await env.DB.prepare("INSERT INTO dashboards (id, project_id, name, widgets, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(d.id, params.id, d.name, JSON.stringify(d.widgets), user.id, d.created_at, d.updated_at)
      .run();
    return json(d, 201);
  });

  r.get("/api/projects/:id/dashboards/:did", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id);
    const row = await env.DB.prepare(`SELECT ${dashCols} FROM dashboards WHERE id = ? AND project_id = ?`).bind(params.did, params.id).first<Record<string, unknown>>();
    if (!row) throw new HttpError(404, "Dashboard not found");
    return json(jsonList([row], ["widgets"])[0]);
  });

  r.put("/api/projects/:id/dashboards/:did", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const body = await readJson(req);
    const name = reqStr(body, "name", 1, 200);
    const widgets = validateWidgets(body.widgets);
    const res = await env.DB.prepare("UPDATE dashboards SET name = ?, widgets = ?, updated_at = ? WHERE id = ? AND project_id = ?")
      .bind(name, JSON.stringify(widgets), nowIso(), params.did, params.id)
      .run();
    if (!res.meta.changes) throw new HttpError(404, "Dashboard not found");
    const row = await env.DB.prepare(`SELECT ${dashCols} FROM dashboards WHERE id = ?`).bind(params.did).first<Record<string, unknown>>();
    return json(jsonList([row!], ["widgets"])[0]);
  });

  r.delete("/api/projects/:id/dashboards/:did", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireProject(env, user.id, params.id, "member");
    const res = await env.DB.prepare("DELETE FROM dashboards WHERE id = ? AND project_id = ?").bind(params.did, params.id).run();
    if (!res.meta.changes) throw new HttpError(404, "Dashboard not found");
    return noContent();
  });
}
