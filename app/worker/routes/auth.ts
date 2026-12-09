import {
  checkStretchedKey,
  currentUser,
  hashPassword,
  issueTokens,
  userOut,
  verifyPassword,
  type UserRow,
} from "../auth";
import { email, HttpError, json, newId, noContent, nowIso, readJson, reqStr, sha256Hex, str } from "../http";
import type { Router } from "../router";

const MAX_FAILED_LOGINS = 10;
const LOCK_MINUTES = 15;

/** Creates an organization owned by the user, with a free subscription. Returns D1 statements to batch. */
export function createOrgStatements(env: Env, userId: string, name: string, orgId = newId()) {
  const now = nowIso();
  return {
    orgId,
    stmts: [
      env.DB.prepare("INSERT INTO organizations (id, name, created_at) VALUES (?, ?, ?)").bind(orgId, name, now),
      env.DB.prepare("INSERT INTO memberships (user_id, organization_id, role, created_at) VALUES (?, ?, 'owner', ?)").bind(userId, orgId, now),
      env.DB.prepare("INSERT INTO subscriptions (organization_id) VALUES (?)").bind(orgId),
    ],
  };
}

async function revokeAllRefresh(env: Env, userId: string) {
  await env.DB.prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(nowIso(), userId).run();
}

export function authRoutes(r: Router) {
  r.post("/api/auth/register", async ({ req, env }) => {
    const body = await readJson(req);
    const mail = email(body);
    const password = reqStr(body, "password", 1, 200);
    const name = reqStr(body, "name", 1, 200);
    checkStretchedKey(password);
    const exists = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(mail).first();
    if (exists) throw new HttpError(409, "An account with this email already exists");

    const { salt, hash } = await hashPassword(env, password);
    const user: UserRow = {
      id: newId(),
      email: mail,
      name,
      password_salt: salt,
      password_hash: hash,
      is_active: 1,
      failed_logins: 0,
      locked_until: null,
      created_at: nowIso(),
    };
    const stmts = [
      env.DB.prepare("INSERT INTO users (id, email, name, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(
        user.id,
        user.email,
        user.name,
        salt,
        hash,
        user.created_at,
      ),
    ];
    // Pending invitations turn into memberships; otherwise the user gets their own organization.
    const invites = await env.DB.prepare("SELECT id, organization_id, role FROM invitations WHERE email = ?")
      .bind(mail)
      .all<{ id: string; organization_id: string; role: string }>();
    if (invites.results.length) {
      for (const inv of invites.results) {
        stmts.push(
          env.DB.prepare("INSERT INTO memberships (user_id, organization_id, role, created_at) VALUES (?, ?, ?, ?)").bind(user.id, inv.organization_id, inv.role, user.created_at),
          env.DB.prepare("DELETE FROM invitations WHERE id = ?").bind(inv.id),
        );
      }
    } else {
      stmts.push(...createOrgStatements(env, user.id, `${name}'s Org`).stmts);
    }
    try {
      await env.DB.batch(stmts);
    } catch (e) {
      if (String(e).includes("UNIQUE")) throw new HttpError(409, "An account with this email already exists");
      throw e;
    }
    return json(await issueTokens(env, user), 201);
  });

  r.post("/api/auth/login", async ({ req, env }) => {
    const body = await readJson(req);
    const mail = email(body);
    const password = reqStr(body, "password", 1, 200);
    const user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(mail).first<UserRow>();
    const invalid = new HttpError(401, "Invalid email or password");
    if (!user || !user.is_active) throw invalid;
    if (user.locked_until && Date.parse(user.locked_until) > Date.now()) {
      throw new HttpError(429, "Too many failed sign-in attempts. Try again in a few minutes.");
    }
    if (!(await verifyPassword(env, password, user.password_salt, user.password_hash))) {
      const failed = user.failed_logins + 1;
      const lock = failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
      await env.DB.prepare("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?").bind(lock ? 0 : failed, lock, user.id).run();
      throw invalid;
    }
    if (user.failed_logins || user.locked_until) {
      await env.DB.prepare("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?").bind(user.id).run();
    }
    return json(await issueTokens(env, user));
  });

  r.post("/api/auth/refresh", async ({ req, env }) => {
    const body = await readJson(req);
    const token = reqStr(body, "refresh_token", 1, 500);
    const hash = await sha256Hex(token);
    const rt = await env.DB.prepare("SELECT user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ?")
      .bind(hash)
      .first<{ user_id: string; expires_at: string; revoked_at: string | null }>();
    const invalid = new HttpError(401, "Invalid refresh token");
    if (!rt) throw invalid;
    if (rt.revoked_at) {
      // A rotated token was used again: someone may hold a stolen copy. End every session of this user.
      await revokeAllRefresh(env, rt.user_id);
      throw invalid;
    }
    if (Date.parse(rt.expires_at) < Date.now()) throw invalid;
    const res = await env.DB.prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL").bind(nowIso(), hash).run();
    if (!res.meta.changes) throw invalid; // lost a race with a concurrent refresh
    const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(rt.user_id).first<UserRow>();
    if (!user || !user.is_active) throw invalid;
    return json(await issueTokens(env, user));
  });

  r.post("/api/auth/logout", async ({ req, env }) => {
    const body = await readJson(req);
    const token = str(body, "refresh_token", { max: 500, optional: true });
    if (token) {
      await env.DB.prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL").bind(nowIso(), await sha256Hex(token)).run();
    }
    return noContent();
  });

  r.get("/api/auth/me", async ({ req, env }) => {
    const user = await currentUser(req, env);
    const orgs = await env.DB.prepare(
      "SELECT o.id, o.name, m.role FROM organizations o JOIN memberships m ON m.organization_id = o.id WHERE m.user_id = ? ORDER BY o.created_at",
    )
      .bind(user.id)
      .all();
    return json({ user: userOut(user), organizations: orgs.results });
  });

  r.patch("/api/auth/me", async ({ req, env }) => {
    const user = await currentUser(req, env);
    const body = await readJson(req);
    const name = str(body, "name", { min: 1, max: 200, optional: true });
    const password = str(body, "password", { min: 1, max: 200, optional: true, trim: false });
    if (name) {
      await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, user.id).run();
      user.name = name;
    }
    if (password) {
      checkStretchedKey(password);
      const current = str(body, "current_password", { max: 200, optional: true, trim: false });
      if (!current || !(await verifyPassword(env, current, user.password_salt, user.password_hash))) {
        throw new HttpError(400, "Current password is incorrect");
      }
      const { salt, hash } = await hashPassword(env, password);
      await env.DB.prepare("UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?").bind(salt, hash, user.id).run();
      await revokeAllRefresh(env, user.id);
    }
    return json(userOut(user));
  });

  // ---- personal API keys (programmatic access: Authorization: Bearer ifk_...)
  r.get("/api/auth/api-keys", async ({ req, env }) => {
    const user = await currentUser(req, env);
    const rows = await env.DB.prepare(
      "SELECT id, label, prefix, created_at, last_used_at FROM api_keys WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at",
    )
      .bind(user.id)
      .all();
    return json(rows.results);
  });

  r.post("/api/auth/api-keys", async ({ req, env }) => {
    const user = await currentUser(req, env);
    const label = reqStr(await readJson(req), "label", 1, 200);
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const raw = "ifk_" + [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 43);
    const id = newId();
    const created = nowIso();
    await env.DB.prepare("INSERT INTO api_keys (key_hash, id, user_id, label, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(await sha256Hex(raw), id, user.id, label, raw.slice(0, 10), created)
      .run();
    return json({ id, label, prefix: raw.slice(0, 10), key: raw, created_at: created, note: "Store this key now; it is not shown again." }, 201);
  });

  r.delete("/api/auth/api-keys/:id", async ({ req, env, params }) => {
    const user = await currentUser(req, env);
    const res = await env.DB.prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
      .bind(nowIso(), params.id, user.id)
      .run();
    if (!res.meta.changes) throw new HttpError(404, "API key not found");
    return noContent();
  });
}
