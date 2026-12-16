// ---------------------------------------------------------------------------
// couchGuard.test.ts
// Purpose : The streamer protection rules for phone controller seats (src/net/couchGuard.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-14
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { ASK_TIMEOUT_S, CouchGuard, MAX_ASKS } from "../src/net/couchGuard";

describe("couch guard", () => {
  it("asks the host about a new phone", () => {
    expect(new CouchGuard().decide("t1", false)).toBe("ask");
  });

  it("lets a seated phone reclaim its seat, even when locked", () => {
    const g = new CouchGuard();
    g.setLocked(true);
    expect(g.decide("t1", true)).toBe("reclaim");
  });

  it("a phone the host allowed comes back while locked (a reload frees its seat first)", () => {
    const g = new CouchGuard();
    g.ask(1, "Ann", "a", 0);
    g.allow(1);
    g.setLocked(true);
    expect(g.decide("a", false)).toBe("admit");
  });

  it("refuses new phones while locked", () => {
    const g = new CouchGuard();
    g.setLocked(true);
    expect(g.decide("t1", false)).toBe("locked");
    expect(g.decide("", false)).toBe("locked");
  });

  it("locking refuses the waiting requests", () => {
    const g = new CouchGuard();
    g.ask(1, "Ann", "a", 0);
    g.ask(2, "Bob", "b", 0);
    expect(g.setLocked(true).map((r) => r.id)).toEqual([1, 2]);
    expect(g.requests).toHaveLength(0);
  });

  it("an allowed phone that drops comes back without asking; a denied one is asked again", () => {
    const g = new CouchGuard();
    g.ask(1, "Ann", "a", 0);
    g.ask(2, "Bob", "b", 0);
    expect(g.allow(1)?.name).toBe("Ann");
    expect(g.deny(2)?.name).toBe("Bob");
    expect(g.decide("a", false)).toBe("admit");
    expect(g.decide("b", false)).toBe("ask");
    expect(g.decide("", false)).toBe("ask");
  });

  it("a kicked phone cannot reclaim with its token, is refused while locked, and must ask again when unlocked", () => {
    const g = new CouchGuard();
    g.ask(1, "Ann", "a", 0);
    g.allow(1);
    g.kicked("a");
    g.setLocked(true);
    expect(g.decide("a", true)).toBe("locked");
    g.setLocked(false);
    expect(g.decide("a", true)).toBe("ask");
    expect(g.decide("a", false)).toBe("ask");
    g.ask(2, "Ann", "a", 0);
    g.allow(2);
    expect(g.decide("a", false)).toBe("admit");
  });

  it("caps waiting requests and expires old ones", () => {
    const g = new CouchGuard();
    for (let n = 0; n < MAX_ASKS; n++) g.ask(n, `P${n}`, `t${n}`, n);
    expect(g.decide("x", false)).toBe("busy");
    expect(g.expire(ASK_TIMEOUT_S + 0.5).map((r) => r.id)).toEqual([0]);
    expect(g.decide("x", false)).toBe("ask");
  });

  it("keeps names short and never empty", () => {
    const g = new CouchGuard();
    expect(g.ask(1, "", "", 0).name).toBe("Player");
    expect(g.ask(2, "x".repeat(40), "", 0).name).toHaveLength(20);
  });
});

// ---------------------------------------------------------------------------
// End of couchGuard.test.ts
// ---------------------------------------------------------------------------
