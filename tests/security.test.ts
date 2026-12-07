// Security hardening (docs/SECURITY_AUDIT.md): server limits, origin check, look cap, names, codes, rename throttle.
import { describe, expect, it } from "vitest";
import { originAllowed, ServerGuard, SERVER_LIMITS, TokenBucket } from "../src/net/serverGuard";
import { LookLimiter, MAX_OWED } from "../src/net/lookLimit";
import { playerProfile, nameAllowed } from "../src/net/profile";
import { makeCode, secureRandom } from "../src/net/protocol";
import { Room } from "../src/net/room";
import { TUNING } from "../src/core/yeet/tuning";

describe("ServerGuard", () => {
  it("caps sockets per address and frees them on release", () => {
    const g = new ServerGuard({ ...SERVER_LIMITS, socketsPerIp: 2 });
    expect(g.admit("a")).toBe(""); expect(g.admit("a")).toBe("");
    expect(g.admit("a")).not.toBe(""); expect(g.admit("b")).toBe("");
    g.release("a"); expect(g.admit("a")).toBe("");
  });
  it("caps rooms per address and globally", () => {
    const g = new ServerGuard({ ...SERVER_LIMITS, roomsPerIp: 1, maxRooms: 3 });
    expect(g.canCreateRoom("a", 0)).toBe(""); g.roomMade("a", "ABCD");
    expect(g.canCreateRoom("a", 1)).not.toBe("");
    g.roomGone("ABCD"); expect(g.canCreateRoom("a", 0)).toBe("");
    expect(g.canCreateRoom("b", 3)).not.toBe("");
  });
  it("blocks code guessing after repeated failures, then forgets", () => {
    let t = 0;
    const g = new ServerGuard({ ...SERVER_LIMITS, joinFailures: 3, joinWindowMs: 1000 }, () => t);
    for (let i = 0; i < 3; i++) { expect(g.joinBlocked("a")).toBe(false); g.joinFailed("a"); }
    expect(g.joinBlocked("a")).toBe(true); expect(g.joinBlocked("b")).toBe(false);
    t = 1500; expect(g.joinBlocked("a")).toBe(false);
  });
  it("token bucket allows the burst then the rate", () => {
    let t = 0;
    const b = new TokenBucket(10, 5, () => t);
    for (let i = 0; i < 5; i++) expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
    t = 100; expect(b.take()).toBe(true); expect(b.take()).toBe(false);
  });
});

describe("originAllowed", () => {
  it("refuses other websites, allows same host, LAN and non-browsers", () => {
    expect(originAllowed("https://evil.example", "game.example:7357", [])).toBe(false);
    expect(originAllowed("https://game.example", "game.example", [])).toBe(true);
    expect(originAllowed("https://192.168.1.20:5180", "localhost:7357", [])).toBe(true);
    expect(originAllowed("https://localhost:5180", "localhost:7357", [])).toBe(true);
    expect(originAllowed(undefined, "x", [])).toBe(true);
    expect(originAllowed("not a url", "x", [])).toBe(false);
  });
  it("uses only the allow list when one is set", () => {
    const list = ["https://yeet.example/"];
    expect(originAllowed("https://yeet.example", "h", list)).toBe(true);
    expect(originAllowed("https://localhost:5180", "localhost", list)).toBe(false);
  });
});

describe("LookLimiter", () => {
  it("spreads a snap over steps without losing any of it", () => {
    const l = new LookLimiter(0.5);
    const first = l.take(Math.PI, -0.2);
    expect(first.dYaw).toBe(0.5); expect(first.dPitch).toBeCloseTo(-0.2);
    let total = first.dYaw;
    while (l.owing) total += l.take(0, 0).dYaw;
    expect(total).toBeCloseTo(Math.PI);
  });
  it("bounds the owed amount and ignores non-finite input", () => {
    const l = new LookLimiter(0.5);
    for (let i = 0; i < 100; i++) l.take(1e6, NaN);
    let total = 0; while (l.owing) total += l.take(0, 0).dYaw;
    expect(total).toBeLessThanOrEqual(MAX_OWED);
    expect(Number.isFinite(total)).toBe(true);
  });
});

describe("room inputs and renames", () => {
  it("never applies more than the look cap in one step", () => {
    const room = new Room("ABCD", { capacity: 2, botFill: false });
    const slot = room.join();
    room.push(slot, [{ seq: 1, dYaw: 3, dPitch: 0, moveX: 0, moveZ: 0, select: -1 } as never]);
    const before = room.sim.players[slot].yaw;
    room.step();
    expect(Math.abs(room.sim.players[slot].yaw - before)).toBeLessThanOrEqual(TUNING.maxLookPerStep + 1e-9);
  });
  it("throttles renames to one a second, keeping the latest", () => {
    const room = new Room("ABCD", { capacity: 2, botFill: false });
    const slot = room.join({ name: "First", operator: "navy" });
    room.setProfile(slot, { name: "Second", operator: "navy" });
    room.setProfile(slot, { name: "Third", operator: "navy" });
    expect(room.profiles[slot].name).toBe("Second");
    for (let i = 0; i < 1 / TUNING.step + 1; i++) room.step();
    expect(room.profiles[slot].name).toBe("Third");
  });
});

describe("names and codes", () => {
  it("refuses impersonation, lookalikes and hidden characters", () => {
    expect(nameAllowed("Admin")).toBe(false);
    expect(nameAllowed("ADM1N")).toBe(false);
    expect(nameAllowed("Аdmin")).toBe(false); // Cyrillic A
    expect(nameAllowed("Devon")).toBe(true);
    expect(playerProfile({ name: "Mod​" }, "P1").name).toBe("P1");
    expect(playerProfile({ name: "Ａｂｃ" }).name).toBe("Abc"); // full-width folded by NFKC
    expect(playerProfile({ name: "<b>Hi</b>" }).name).toBe("bHi/b");
  });
  it("makes valid codes from the secure source", () => {
    for (let i = 0; i < 50; i++) { const r = secureRandom(); expect(r).toBeGreaterThanOrEqual(0); expect(r).toBeLessThan(1); }
    // first tries are themed words (BOOM, SPIN: may use I and O); after 3 collisions, random letters without I and O
    expect(makeCode(secureRandom)).toMatch(/^[A-Z]{4}$/);
    expect(makeCode(secureRandom, 3)).toMatch(/^[A-HJ-NP-Z]{4}$/);
  });
});
