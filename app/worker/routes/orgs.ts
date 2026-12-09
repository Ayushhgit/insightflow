import { currentUser, requireOrgRole, ROLES, roleRank, type Role } from "../auth";
import { email, HttpError, json, newId, noContent, nowIso, readJson, reqStr } from "../http";
import type { Router } from "../router";
import { projectStub } from "../projects-cache";
import { createOrgStatements } from "./auth";

function checkRole(role: unknown): Role {
  if (typeof role !== "string" || !ROLES.includes(role as Role)) throw new HttpError(422, `role must be one of ${JSON.stringify(ROLES)}`);
  return role as Role;
}

async function ownerCount(env: Env, orgId: string): Promise<number> {
  const r = await env.DB.prepare("SELECT count(*) AS n FROM memberships WHERE organization_id = ? AND role = 'owner'").bind(orgId).first<{ n: number }>();
  return r?.n ?? 0;
}

async function subscription(env: Env, orgId: string) {
  const sub = await env.DB.prepare("SELECT * FROM subscriptions WHERE organization_id = ?").bind(orgId).first<{
    plan: string;
    status: string;
    monthly_event_quota: number;
    billing_provider: string | null;
    current_period_end: string | null;
  }>();
  // Events this month = sum over the org's projects (each ProjectDO counts its own).
  const projects = await env.DB.prepare("SELECT id FROM projects WHERE organization_id = ?").bind(orgId).all<{ id: string }>();
  let used: number | null = 0;
  try {
    const counts = await Promise.all(projects.results.map((p) => projectStub(env, p.id).monthCount()));
    used = counts.reduce((a, b) => a + b, 0);
  } catch {
    used = null;
  }
  return {
    plan: sub?.plan ?? "free",
    status: sub?.status ?? "active",
    monthly_event_quota: sub?.monthly_event_quota ?? 1_000_000,
    events_this_month: used,
    billing_provider: sub?.billing_provider ?? null,
    current_period_end: sub?.current_period_end ?? null,
  };
}

export function orgRoutes(r: Router) {
  r.get("/api/organizations", async ({ req, env }) => {
    const user = await currentUser(req, env);
    const rows = await env.DB.prepare(
      "SELECT o.id, o.name, m.role, o.created_at FROM organizations o JOIN memberships m ON m.organization_id = o.id WHERE m.user_id = ? ORDER BY o.created_at",
    )
      .bind(user.id)
      .all();
    return json(rows.results);
  });

  r.post("/api/organizations", async ({ req, env }) => {
    const user = await currentUser(req, env);
    const name = reqStr(await readJson(req), "name", 1, 200);
    const { orgId, stmts } = createOrgStatements(env, user.id, name);
    await env.DB.batch(stmts);
    const org = await env.DB.prepare("SELECT created_at FROM organizations WHERE id = ?").bind(orgId).first<{ created_at: string }>();
    return json({ id: orgId, name, role: "owner", created_at: org?.created_at }, 201);
  });

  r.get("/api/organizations/:id", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const role = await requireOrgRole(env, user.id, params.id);
    const [org, members, invites] = await env.DB.batch([
      env.DB.prepare("SELECT id, name, created_at FROM organizations WHERE id = ?").bind(params.id),
      env.DB.prepare(
        "SELECT u.id AS user_id, u.email, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? ORDER BY u.email",
      ).bind(params.id),
      env.DB.prepare("SELECT id, email, role, created_at FROM invitations WHERE organization_id = ? ORDER BY created_at").bind(params.id),
    ]);
    const o = org.results[0] as { id: string; name: string; created_at: string };
    return json({
      ...o,
      role,
      members: members.results,
      invitations: invites.results,
      subscription: await subscription(env, params.id),
    });
  });

  r.patch("/api/organizations/:id", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireOrgRole(env, user.id, params.id, "admin");
    const name = reqStr(await readJson(req), "name", 1, 200);
    await env.DB.prepare("UPDATE organizations SET name = ? WHERE id = ?").bind(name, params.id).run();
    return json({ id: params.id, name });
  });

  r.post("/api/organizations/:id/members", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const myRole = await requireOrgRole(env, user.id, params.id, "admin");
    const body = await readJson(req);
    const mail = email(body);
    const role = checkRole(body.role ?? "member");
    if (roleRank(role) > roleRank(myRole)) throw new HttpError(403, "Cannot grant a role higher than your own");
    const target = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(mail).first<{ id: string }>();
    if (target) {
      const exists = await env.DB.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND organization_id = ?").bind(target.id, params.id).first();
      if (exists) throw new HttpError(409, "User is already a member");
      await env.DB.prepare("INSERT INTO memberships (user_id, organization_id, role, created_at) VALUES (?, ?, ?, ?)").bind(target.id, params.id, role, nowIso()).run();
      return json({ status: "added" }, 201);
    }
    // No email provider: the invitation is accepted when that address registers.
    await env.DB.prepare(
      "INSERT INTO invitations (id, email, organization_id, role, invited_by, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email, organization_id) DO UPDATE SET role = excluded.role",
    )
      .bind(newId(), mail, params.id, role, user.id, nowIso())
      .run();
    return json({ status: "invited" }, 201);
  });

  r.patch("/api/organizations/:id/members/:userId", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const myRole = await requireOrgRole(env, user.id, params.id, "admin");
    const role = checkRole((await readJson(req)).role);
    const m = await env.DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND organization_id = ?").bind(params.userId, params.id).first<{ role: Role }>();
    if (!m) throw new HttpError(404, "Member not found");
    if (roleRank(role) > roleRank(myRole) || roleRank(m.role) > roleRank(myRole)) throw new HttpError(403, "Insufficient role");
    if (m.role === "owner" && role !== "owner" && (await ownerCount(env, params.id)) <= 1) {
      throw new HttpError(400, "An organization needs at least one owner");
    }
    await env.DB.prepare("UPDATE memberships SET role = ? WHERE user_id = ? AND organization_id = ?").bind(role, params.userId, params.id).run();
    return json({ user_id: params.userId, role });
  });

  r.delete("/api/organizations/:id/members/:userId", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const myRole = await requireOrgRole(env, user.id, params.id, params.userId === user.id ? "viewer" : "admin");
    const m = await env.DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND organization_id = ?").bind(params.userId, params.id).first<{ role: Role }>();
    if (!m) throw new HttpError(404, "Member not found");
    if (roleRank(m.role) > roleRank(myRole)) throw new HttpError(403, "Insufficient role");
    if (m.role === "owner" && (await ownerCount(env, params.id)) <= 1) throw new HttpError(400, "Cannot remove the last owner");
    await env.DB.prepare("DELETE FROM memberships WHERE user_id = ? AND organization_id = ?").bind(params.userId, params.id).run();
    return noContent();
  });

  r.delete("/api/organizations/:id/invitations/:invitationId", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    await requireOrgRole(env, user.id, params.id, "admin");
    const res = await env.DB.prepare("DELETE FROM invitations WHERE id = ? AND organization_id = ?").bind(params.invitationId, params.id).run();
    if (!res.meta.changes) throw new HttpError(404, "Invitation not found");
    return noContent();
  });
}
