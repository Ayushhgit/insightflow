/** RFC4122 v4 UUID, with crypto.randomUUID when available. */
export declare function uuid(): string;
export declare function shortId(): string;
/** Session ids start with the start time in base 36, so the server can file late events under the right day. */
export declare function sessionIdAt(ms: number): string;
/** localStorage with in-memory fallback (Safari private mode, sandboxed iframes). */
export declare class Store {
    private prefix;
    private mem;
    constructor(prefix: string);
    get(key: string): string | null;
    set(key: string, value: string): void;
    remove(key: string): void;
    json<T>(key: string): T | null;
}
/**
 * Anonymous visitor + session identity.
 * Visitor: first-party id persisted in localStorage and mirrored to a 1-year cookie.
 * Session: ends after `timeoutMs` of inactivity or `MAX_SESSION_MS` total (30 min / 24 h by default).
 */
export declare class Identity {
    private store;
    private timeoutMs;
    visitorId: string;
    userId: string | null;
    /** When this browser first saw the visitor (epoch ms); used for retention cohorts. */
    firstSeen: number;
    private session;
    isNewVisitor: boolean;
    sessionIsNew: boolean;
    constructor(store: Store, timeoutMs: number);
    /** Returns the current session id, rotating it when expired. Call on every tracked activity. */
    touch(now?: number): string;
    get sessionId(): string;
    /** The current session's number for this visitor in this browser (1 = first visit). */
    get visitNumber(): number;
    /** True during the visitor's first-ever session. */
    get firstSession(): boolean;
    markSeen(): void;
    identify(userId: string): void;
    reset(): void;
}
/** Deterministic 0..1 bucket for sampling decisions. */
export declare function hashUnit(s: string): number;
