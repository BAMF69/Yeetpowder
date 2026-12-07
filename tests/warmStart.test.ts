// ---------------------------------------------------------------------------
// warmStart.test.ts
// Purpose : The landing page's warm start (src/game/warmStart.ts): when it runs (warmRules.ts), and the room rules
//           the drop-in relies on: a Quick Play room watched by nobody seated is all bots, and a watcher's claim
//           takes one bot's seat without changing anyone else's.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { warmWanted } from "../src/core/warmRules";
import { Room } from "../src/net/room";
import { quickOptions } from "../src/net/roomOptions";

const p = (q: string) => new URLSearchParams(q);

it("keeps LAN quiet until the user passes the title", () => {
  const env = { params: new URLSearchParams("lan=1") };
  expect(warmWanted(env)).toBe(false);
  expect(warmWanted(env, true)).toBe(true);
});

describe("warmWanted", () => {
  it("warms up on the plain landing page", () => {
    expect(warmWanted({ params: p("") })).toBe(true);
    expect(warmWanted({ params: p("noart"), effectiveType: "4g" })).toBe(true);
  });
  it("stays out of deep links, drives and ?nowarm", () => {
    for (const q of ["play", "quick", "online=1&room=ABCD", "couch", "make-room", "drive=menus", "nowarm", "tv", "tv&o=abc", "pad=ABCD"]) expect(warmWanted({ params: p(q) })).toBe(false);
  });
  it("skips Save-Data and 2G, and automation unless it asks with ?warm", () => {
    expect(warmWanted({ params: p(""), saveData: true })).toBe(false);
    expect(warmWanted({ params: p(""), effectiveType: "slow-2g" })).toBe(false);
    expect(warmWanted({ params: p(""), effectiveType: "2g" })).toBe(false);
    expect(warmWanted({ params: p(""), effectiveType: "3g" })).toBe(true);
    expect(warmWanted({ params: p(""), automated: true })).toBe(false);
    expect(warmWanted({ params: p("warm"), automated: true })).toBe(true);
  });
});

describe("a watched Quick Play room", () => {
  it("is all bots until a watcher claims a seat, which replaces one bot", () => {
    const room = new Room("TEST", quickOptions("coliseum"));
    expect(room.empty).toBe(true);
    expect(room.active.every(Boolean)).toBe(true); // eight combatants, all bots
    for (let i = 0; i < 240; i++) room.step(); // the match plays on while only watched
    const slot = room.join({ name: "Watcher", operator: "ninja" });
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(room.present.filter(Boolean)).toHaveLength(1);
    expect(room.bots.filter(Boolean)).toHaveLength(7);
    expect(room.profiles[slot]).toEqual({ name: "Watcher", operator: "ninja" });
  });
});
