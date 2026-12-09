/** Small HTTP helpers: JSON responses, typed errors, body parsing and field validation. */

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = "Not found") => new HttpError(404, what);
export const badRequest = (msg: string) => new HttpError(400, msg);

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ detail: e.message }, e.status);
  console.error("unhandled error", e instanceof Error ? (e.stack ?? e.message) : String(e));
  return json({ detail: "Internal server error" }, 500);
}

const MAX_JSON_BYTES = 256 * 1024;

export async function readJson(req: Request, maxBytes = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new HttpError(413, "Request body too large");
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > maxBytes) throw new HttpError(413, "Request body too large");
    body = text ? JSON.parse(text) : {};
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw badRequest("Body must be valid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw badRequest("Body must be a JSON object");
  return body as Record<string, unknown>;
}

// ------------------------------------------------------------------ field validation

export function str(
  body: Record<string, unknown>,
  key: string,
  opts: { min?: number; max: number; optional?: boolean; trim?: boolean },
): string | undefined {
  const v = body[key];
  if (v === undefined || v === null) {
    if (opts.optional) return undefined;
    throw new HttpError(422, `${key}: field required`);
  }
  if (typeof v !== "string") throw new HttpError(422, `${key}: must be a string`);
  const s = opts.trim === false ? v : v.trim();
  if (s.length < (opts.min ?? 0)) throw new HttpError(422, `${key}: must be at least ${opts.min} characters`);
  if (s.length > opts.max) throw new HttpError(422, `${key}: must be at most ${opts.max} characters`);
  return s;
}

export function reqStr(body: Record<string, unknown>, key: string, min: number, max: number): string {
  return str(body, key, { min, max }) as string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function email(body: Record<string, unknown>, key = "email"): string {
  const v = reqStr(body, key, 3, 320).toLowerCase();
  if (!EMAIL_RE.test(v)) throw new HttpError(422, `${key}: value is not a valid email address`);
  return v;
}

export function int(body: Record<string, unknown>, key: string, min: number, max: number, dflt?: number): number {
  const v = body[key];
  if (v === undefined || v === null) {
    if (dflt !== undefined) return dflt;
    throw new HttpError(422, `${key}: field required`);
  }
  if (typeof v !== "number" || !Number.isInteger(v)) throw new HttpError(422, `${key}: must be an integer`);
  if (v < min || v > max) throw new HttpError(422, `${key}: must be between ${min} and ${max}`);
  return v;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Random hex id (default 128 bits). */
export function newId(bytes = 16): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function b64Decode(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison of two equal-length strings. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
