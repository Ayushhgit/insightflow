import { beforeEach, describe, expect, it } from "vitest";
import { Identity, Store, hashUnit } from "../src/identity";

const MIN = 60_000;

describe("Identity", () => {
  beforeEach(() => localStorage.clear());

  it("persists the visitor id and keeps the session while active", () => {
    const a = new Identity(new Store("if_"), 30 * MIN);
    const s1 = a.touch(1_000_000);
    expect(a.touch(1_000_000 + 29 * MIN)).toBe(s1);
    const b = new Identity(new Store("if_"), 30 * MIN);
    expect(b.visitorId).toBe(a.visitorId);
    expect(b.isNewVisitor).toBe(false);
  });

  it("rotates the session after 30 minutes of inactivity", () => {
    const id = new Identity(new Store("if_"), 30 * MIN);
    const s1 = id.touch(1_000_000);
    expect(id.touch(1_000_000 + 31 * MIN)).not.toBe(s1);
  });

  it("caps a session at 24 hours even with continuous activity", () => {
    const id = new Identity(new Store("if_"), 30 * MIN);
    const start = 1_000_000;
    const s1 = id.touch(start);
    let t = start;
    while (t < start + 24 * 60 * MIN - 10 * MIN) id.touch((t += 10 * MIN));
    expect(id.sessionId).toBe(s1);
    expect(id.touch(t + 20 * MIN)).not.toBe(s1);
  });

  it("reset() forgets the user and issues a new visitor id", () => {
    const id = new Identity(new Store("if_"), 30 * MIN);
    id.identify("u1");
    const vid = id.visitorId;
    id.reset();
    expect(id.userId).toBeNull();
    expect(id.visitorId).not.toBe(vid);
  });

  it("hashUnit is deterministic and in [0,1)", () => {
    expect(hashUnit("abc")).toBe(hashUnit("abc"));
    for (const s of ["a", "b", "visitor-123", ""]) {
      const h = hashUnit(s);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });
});
