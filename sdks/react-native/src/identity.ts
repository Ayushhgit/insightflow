/** Who is using the app and which visit this is. Pure state: the client loads and saves it. */
import { sessionIdAt, uuid } from "./ids";

const MAX_SESSION_MS = 24 * 60 * 60_000;
/** Calls made while the SDK was starting carry times just before the visit began; they belong to it all the same. */
const EARLY_MS = 60_000;

export interface SavedIdentity {
  visitor: string;
  firstSeen: number;
  user?: string;
  /** Number of visits this install has made. */
  visits: number;
  session?: { id: string; start: number; last: number };
}

export class Identity {
  private s: SavedIdentity;

  constructor(
    saved: Partial<SavedIdentity> | null,
    private timeoutMs: number,
    now: number,
  ) {
    const ok = !!saved && typeof saved.visitor === "string" && saved.visitor.length >= 8;
    this.s = ok
      ? { visitor: saved!.visitor!, firstSeen: Math.min(saved!.firstSeen || now, now), user: saved!.user, visits: saved!.visits || 0, session: saved!.session }
      : { visitor: uuid(), firstSeen: now, visits: 0 };
  }

  get visitorId(): string {
    return this.s.visitor;
  }
  get firstSeen(): number {
    return this.s.firstSeen;
  }
  get userId(): string | undefined {
    return this.s.user;
  }
  get sessionId(): string {
    return this.s.session!.id;
  }
  get visits(): number {
    return this.s.visits;
  }

  /** Marks activity at `now`. Returns true when that started a new session. */
  touch(now: number): boolean {
    const cur = this.s.session;
    // A clock set back would otherwise keep a session alive forever.
    if (cur && now - cur.last < this.timeoutMs && now - cur.start < MAX_SESSION_MS && now > cur.start - EARLY_MS) {
      cur.last = Math.max(cur.last, now);
      return false;
    }
    this.s.session = { id: sessionIdAt(now), start: now, last: now };
    this.s.visits += 1;
    return true;
  }

  identify(user: string): void {
    this.s.user = user;
  }

  /** Forgets the person (sign-out): the next event belongs to a new anonymous visitor in a new session. */
  reset(now: number): void {
    this.s = { visitor: uuid(), firstSeen: now, visits: 0 };
  }

  toJSON(): SavedIdentity {
    return this.s;
  }
}
