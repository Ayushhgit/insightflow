/**
 * Authentication: HS256 access tokens, rotating refresh tokens, personal API keys, and membership checks.
 * Passwords arrive already stretched by the client (shared/kdf.ts); here they are HMAC'd with a server pepper.
 */
import { KDF_PREFIX } from "../shared/kdf";
import { b64, b64Decode, b64url, b64urlDecode, HttpError, newId, nowIso, safeEqual, sha256Hex } from "./http";

export const ROLES = ["viewer", "member", "admin", "owner"] as const;
export type Role = (typeof ROLES)[number];
export const roleRank = (r: string) => ROLES.indexOf(r as Role);

const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_DAYS = 30;

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_salt: string;
  password_hash: string;
  is_active: number;
  failed_logins: number;
  locked_until: string | null;
  created_at: string;
}

export const userOut = (u: Pick<UserRow, "id" | "email" | "name" | "created_at">) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  created_at: u.created_at,
});

function secret(env: Env, name: "JWT_SECRET" | "PEPPER"): string {
  const v = env[name];
  if (!v || v.length < 32) throw new HttpError(500, `Server misconfigured: ${name} must be set (32+ characters)`);
  return v;
}

async function hmacKey(raw: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(raw), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

// ------------------------------------------------------------------ passwords

/** Validates the client-stretched key format: "pbkdf2-sha256:" + base64 of 32 bytes. */
export function checkStretchedKey(key: string): void {
  if (!key.startsWith(KDF_PREFIX)) throw new HttpError(422, "password: must be stretched by the client (pbkdf2-sha256)");
  let raw: Uint8Array;
  try {
    raw = b64Decode(key.slice(KDF_PREFIX.length));
  } catch {
    throw new HttpError(422, "password: invalid key encoding");
  }
  if (raw.length !== 32) throw new HttpError(422, "password: invalid key length");
}

export async function hashPassword(env: Env, stretched: string, saltB64?: string): Promise<{ salt: string; hash: string }> {
  const salt = saltB64 ?? b64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await hmacKey(secret(env, "PEPPER"));
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(salt + "|" + stretched));
  return { salt, hash: b64(new Uint8Array(mac)) };
}

export async function verifyPassword(env: Env, stretched: string, salt: string, expected: string): Promise<boolean> {
  const { hash } = await hashPassword(env, stretched, salt);
  return safeEqual(hash, expected);
}

// ------------------------------------------------------------------ access tokens (JWT HS256)

export async function createAccessToken(env: Env, userId: string): Promise<{ token: string; expiresIn: number }> {
  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = b64url(enc.encode(JSON.stringify({ sub: userId, type: "access", iat: now, exp: now + ACCESS_TTL_S })));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret(env, "JWT_SECRET")), enc.encode(`${header}.${payload}`));
  return { token: `${header}.${payload}.${b64url(new Uint8Array(sig))}`, expiresIn: ACCESS_TTL_S };
}

/** Returns the user id, or null for any invalid/expired token. */
export async function verifyAccessToken(env: Env, token: string): Promise<string | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlDecode(h)));
    if (header.alg !== "HS256") return null;
    const ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret(env, "JWT_SECRET")),
      b64urlDecode(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(p)));
    if (payload.type !== "access" || typeof payload.sub !== "string") return null;
    if (typeof payload.exp !== "number" || payload.exp < Date.now() / 1000) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ token pairs

export async function issueTokens(env: Env, user: UserRow) {
  const { token, expiresIn } = await createAccessToken(env, user.id);
  const refresh = b64url(crypto.getRandomValues(new Uint8Array(36)));
  const expires = new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000).toISOString();
  await env.DB.prepare("INSERT INTO refresh_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(refresh), user.id, expires, nowIso())
    .run();
  return { access_token: token, refresh_token: refresh, token_type: "bearer", expires_in: expiresIn, user: userOut(user) };
}

// ------------------------------------------------------------------ request authentication

export async function currentUser(req: Request, env: Env): Promise<UserRow> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m) throw new HttpError(401, "Not authenticated");
  const token = m[1].trim();
  let user: UserRow | null = null;
  if (token.startsWith("ifk_")) {
    const hash = await sha256Hex(token);
    const key = await env.DB.prepare("SELECT user_id, last_used_at FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL")
      .bind(hash)
      .first<{ user_id: string; last_used_at: string | null }>();
    if (key) {
      // Throttle last_used_at writes to once an hour (D1 writes are budgeted).
      if (!key.last_used_at || Date.parse(key.last_used_at) < Date.now() - 3_600_000) {
        await env.DB.prepare("UPDATE api_keys SET last_used_at = ? WHERE key_hash = ?").bind(nowIso(), hash).run();
      }
      user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(key.user_id).first<UserRow>();
    }
  } else {
    const uid = await verifyAccessToken(env, token);
    if (uid) user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(uid).first<UserRow>();
  }
  if (!user || !user.is_active) throw new HttpError(401, "Invalid or expired token");
  return user;
}

export interface ProjectRow {
  id: string;
  organization_id: string;
  name: string;
  domain: string;
  public_key: string;
  settings: string;
  created_at: string;
  kind: string;
}

/** 404 (not 403) for non-members so other tenants' ids are not confirmed. */
export async function requireOrgRole(env: Env, userId: string, orgId: string, minRole: Role = "viewer"): Promise<Role> {
  const m = await env.DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND organization_id = ?")
    .bind(userId, orgId)
    .first<{ role: Role }>();
  if (!m) throw new HttpError(404, "Organization not found");
  if (roleRank(m.role) < roleRank(minRole)) throw new HttpError(403, `Requires ${minRole} role`);
  return m.role;
}

export async function requireProject(env: Env, userId: string, projectId: string, minRole: Role = "viewer"): Promise<ProjectRow & { role: Role }> {
  if (!projectId) throw new HttpError(422, "project_id: field required");
  const row = await env.DB.prepare(
    "SELECT p.*, m.role AS role FROM projects p JOIN memberships m ON m.organization_id = p.organization_id AND m.user_id = ? WHERE p.id = ?",
  )
    .bind(userId, projectId)
    .first<ProjectRow & { role: Role }>();
  if (!row) throw new HttpError(404, "Project not found");
  if (roleRank(row.role) < roleRank(minRole)) throw new HttpError(403, `Requires ${minRole} role`);
  return row;
}

export { newId };
