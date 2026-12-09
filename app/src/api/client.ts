import type { TokenPair } from "./types";

/** The API is served by the same Worker as the dashboard, under /api. */
export const API_URL: string = (import.meta.env?.VITE_API_URL || "/api").replace(/\/+$/, "");

const ACCESS_KEY = "if_access_token";
const REFRESH_KEY = "if_refresh_token";

export const tokens = {
  get access(): string | null {
    try {
      return localStorage.getItem(ACCESS_KEY);
    } catch {
      return null;
    }
  },
  get refresh(): string | null {
    try {
      return localStorage.getItem(REFRESH_KEY);
    } catch {
      return null;
    }
  },
  set(pair: Pick<TokenPair, "access_token" | "refresh_token">) {
    localStorage.setItem(ACCESS_KEY, pair.access_token);
    localStorage.setItem(REFRESH_KEY, pair.refresh_token);
    authListeners.forEach((l) => l("login"));
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    authListeners.forEach((l) => l("logout"));
  },
};

type AuthEvent = "login" | "logout";
const authListeners = new Set<(e: AuthEvent) => void>();
export function onAuthChange(fn: (e: AuthEvent) => void) {
  authListeners.add(fn);
  return () => {
    authListeners.delete(fn);
  };
}

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export function isNotFound(e: unknown) {
  return e instanceof ApiError && e.status === 404;
}

function messageFromDetail(status: number, body: unknown): string {
  if (body && typeof body === "object" && "detail" in body) {
    const d = (body as { detail: unknown }).detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d)) {
      // FastAPI validation errors
      return d
        .map((x) => {
          if (x && typeof x === "object") {
            const o = x as { loc?: unknown[]; msg?: string };
            const loc = Array.isArray(o.loc) ? o.loc.filter((p) => p !== "body" && p !== "query").join(".") : "";
            return loc ? `${loc}: ${o.msg ?? "invalid"}` : (o.msg ?? "Invalid request");
          }
          return String(x);
        })
        .join("; ");
    }
  }
  if (status === 0) return "Cannot reach the InsightFlow API. Check your connection.";
  if (status >= 500) return `Server error (${status})`;
  return `Request failed (${status})`;
}

export type QueryValue = string | number | boolean | null | undefined;

export function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(API_URL + path, typeof location === "undefined" ? "http://localhost" : location.origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Record<string, QueryValue>;
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
}

let refreshing: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  const rt = tokens.refresh;
  if (!rt) return false;
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(buildUrl("/auth/refresh"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: rt }),
        });
        if (!res.ok) return false;
        const pair = (await res.json()) as TokenPair;
        if (!pair?.access_token || !pair?.refresh_token) return false;
        localStorage.setItem(ACCESS_KEY, pair.access_token);
        localStorage.setItem(REFRESH_KEY, pair.refresh_token);
        return true;
      } catch {
        return false;
      } finally {
        setTimeout(() => {
          refreshing = null;
        }, 0);
      }
    })();
  }
  return refreshing;
}

async function rawRequest(path: string, opts: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.auth !== false && tokens.access) headers.Authorization = `Bearer ${tokens.access}`;
  try {
    return await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, messageFromDetail(0, null));
  }
}

/** Request with token refresh; returns the response for 2xx and 404, throws ApiError otherwise. */
export async function apiResponse(path: string, opts: RequestOptions = {}): Promise<Response> {
  const res = await authedRequest(path, opts);
  if (res.ok || res.status === 404) return res;
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* plain text */
  }
  throw new ApiError(res.status, messageFromDetail(res.status, body), body);
}

async function authedRequest(path: string, opts: RequestOptions): Promise<Response> {
  let res = await rawRequest(path, opts);
  if (res.status === 401 && opts.auth !== false) {
    const ok = await refreshTokens();
    if (ok) {
      res = await rawRequest(path, opts);
    }
    if (!ok || res.status === 401) {
      tokens.clear();
      throw new ApiError(401, "Your session has expired. Please sign in again.");
    }
  }
  return res;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await authedRequest(path, opts);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!res.ok) throw new ApiError(res.status, messageFromDetail(res.status, body), body);
  return body as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
