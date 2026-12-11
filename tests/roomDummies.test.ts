// Make a room's practice maps and dummy options (menu simplification, 2026-12-10).
import { describe, expect, it } from "vitest";
import { Room } from "../src/net/room";
import { roomLevel, roomOptions } from "../src/net/roomOptions";
import { DEFAULT_DRAFT, draftOptions, pickSkill, skillOn } from "../src/net/roomSetup";

describe("room dummies", () => {
  it("arenas have none unless asked for", () => {
    expect(roomLevel(draftOptions(DEFAULT_DRAFT)).arena.dummySpawns).toHaveLength(0);
  });
  it("puts standing or fighting dummies on an arena", () => {
    for (const dummies of ["still", "fight"] as const) {
      const level = roomLevel(draftOptions({ ...DEFAULT_DRAFT, dummies }));
      expect(level.arena.dummySpawns.length).toBeGreaterThan(0);
      expect(level.dummiesFight).toBe(dummies === "fight");
    }
    expect(new Room("ABCD", draftOptions({ ...DEFAULT_DRAFT, dummies: "still" })).sim.dummies.length).toBeGreaterThan(0);
  });
  it("keeps a room with dummies private", () => {
    expect(draftOptions({ ...DEFAULT_DRAFT, visibility: "public", dummies: "still" }).visibility).toBe("private");
  });
  it("makes practice rooms that wait in the lobby", () => {
    const sandbox = roomOptions({ ...draftOptions({ ...DEFAULT_DRAFT, family: "sandbox", dummies: "still" }), waitForHost: true });
    expect(sandbox).toMatchObject({ practice: "sandbox", waitForHost: true, dummies: "still" });
    expect(roomLevel(sandbox).arena.dummySpawns.length).toBeGreaterThan(0);
    expect(roomLevel(roomOptions({ ...sandbox, dummies: "none" })).arena.dummySpawns).toHaveLength(0);
    expect(draftOptions({ ...DEFAULT_DRAFT, family: "tutorial" })).toMatchObject({ practice: "tutorial", invincible: true });
  });
});

describe("bot skill boxes", () => {
  it("starts Mix as easy and medium, then toggles skills in and out", () => {
    let d = pickSkill({ botSkill: "hard", botMix: ["hard"] }, "mixed");
    expect(d).toEqual({ botSkill: "mixed", botMix: ["easy", "medium"] });
    d = pickSkill(d, "hard");
    expect(d.botMix).toEqual(["easy", "medium", "hard"]);
    d = pickSkill(pickSkill(pickSkill(d, "easy"), "medium"), "hard");
    expect(d.botMix).toEqual(["hard"]); // the last one stays
    expect(skillOn(d, "mixed") && skillOn(d, "hard") && !skillOn(d, "easy")).toBe(true);
  });
  it("seats bots from the chosen mix only", () => {
    const room = new Room("ABCD", draftOptions({ ...DEFAULT_DRAFT, botSkill: "mixed", botMix: ["hard"] }));
    expect(new Set(room.bots.filter(Boolean))).toEqual(new Set(["hard"]));
  });
});
