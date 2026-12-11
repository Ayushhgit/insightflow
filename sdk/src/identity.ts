import { MAX_SESSION_MS } from "./types";

/** RFC4122 v4 UUID, with crypto.randomUUID when available. */
export function uuid(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && c.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function shortId(): string {
  return uuid().replace(/-/g, "").slice(0, 20);
}

/** Session ids start with the start time in base 36, so the server can file late events under the right day. */
export function sessionIdAt(ms: number): string {
  return `${Math.floor(ms).toString(36)}-${shortId().slice(0, 12)}`;
}

/** localStorage with in-memory fallback (Safari private mode, sandboxed iframes). */
export class Store {
  private mem = new Map<string, string>();
  constructor(private prefix: string) {}

  get(key: string): string | null {
    try {
      return window.localStorage.getItem(this.prefix + key);
    } catch {
      return this.mem.get(key) ?? null;
    }
  }
  set(key: string, value: string): void {
    try {
      window.localStorage.setItem(this.prefix + key, value);
    } catch {
      this.mem.set(key, value);
    }
  }
  remove(key: string): void {
    try {
      window.localStorage.removeItem(this.prefix + key);
    } catch {
      this.mem.delete(key);
    }
  }
  json<T>(key: string): T | null {
    const v = this.get(key);
    if (!v) return null;
    try {
      return JSON.parse(v) as T;
    } catch {
      return null;
    }
  }
}

function readCookie(name: string): string | null {
  try {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}

function writeCookie(name: string, value: string, days: number): void {
  try {
    const exp = new Date(Date.now() + days * 864e5).toUTCString();
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${name}=${encodeURIComponent(value)}; expires=${exp}; path=/; SameSite=Lax${secure}`;
  } catch {
    /* cookies disabled */
  }
}

interface SessionState {
  id: string;
  start: number;
  last: number;
  index: number;
}

/**
 * Anonymous visitor + session identity.
 * Visitor: first-party id persisted in localStorage and mirrored to a 1-year cookie.
 * Session: ends after `timeoutMs` of inactivity or `MAX_SESSION_MS` total (30 min / 24 h by default).
 */
export class Identity {
  visitorId: string;
  userId: string | null;
  /** When this browser first saw the visitor (epoch ms); used for retention cohorts. */
  firstSeen: number;
  private session: SessionState | null = null;
  isNewVisitor = false;
  sessionIsNew = false;

  constructor(private store: Store, private timeoutMs: number) {
    let vid = this.store.get("vid") || readCookie("if_vid");
    if (!vid) {
      vid = uuid();
      this.isNewVisitor = true;
    }
    this.visitorId = vid;
    this.store.set("vid", vid);
    writeCookie("if_vid", vid, 365);
    this.userId = this.store.get("uid");
    const fs = Number(this.store.get("fs"));
    this.firstSeen = Number.isFinite(fs) && fs > 0 && fs <= Date.now() ? fs : Date.now();
    this.store.set("fs", String(this.firstSeen));
  }

  /** Returns the current session id, rotating it when expired. Call on every tracked activity. */
  touch(now = Date.now()): string {
    const s = this.session ?? this.store.json<SessionState>("sess");
    if (s && now - s.last < this.timeoutMs && now - s.start < MAX_SESSION_MS) {
      s.last = now;
      this.session = s;
      this.sessionIsNew = false;
    } else {
      const index = (s?.index ?? 0) + 1;
      this.session = { id: sessionIdAt(now), start: now, last: now, index };
      this.sessionIsNew = true;
    }
    this.store.set("sess", JSON.stringify(this.session));
    return this.session.id;
  }

  get sessionId(): string {
    return this.session?.id ?? this.touch();
  }

  /** The current session's number for this visitor in this browser (1 = first visit). */
  get visitNumber(): number {
    return this.session?.index ?? 1;
  }

  /** True during the visitor's first-ever session. */
  get firstSession(): boolean {
    return (this.session?.index ?? 1) === 1 && (this.isNewVisitor || this.store.get("seen") !== "1");
  }

  markSeen(): void {
    this.store.set("seen", "1");
  }

  identify(userId: string): void {
    this.userId = userId;
    this.store.set("uid", userId);
  }

  reset(): void {
    this.store.remove("uid");
    this.store.remove("sess");
    this.store.remove("seen");
    this.userId = null;
    this.visitorId = uuid();
    this.store.set("vid", this.visitorId);
    writeCookie("if_vid", this.visitorId, 365);
    this.firstSeen = Date.now();
    this.store.set("fs", String(this.firstSeen));
    this.session = null;
    this.isNewVisitor = true;
  }
}

/** Deterministic 0..1 bucket for sampling decisions. */
export function hashUnit(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}
