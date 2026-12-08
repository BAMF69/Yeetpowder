import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { KillStreaks, STREAK, streakCall, streakTier } from "../src/core/killStreak";

describe("kill streaks", () => {
  it("calls the tiers, then the top one again every five", () => {
    const called = Array.from({ length: 21 }, (_, n) => n).filter((n) => streakTier(n));
    expect(called).toEqual([2, 3, 4, 5, 7, 10, 15, 20]);
  });
  it("counts knockouts in a row and ends the streak of the one knocked out", () => {
    const s = new KillStreaks();
    s.down(1, 0); s.down(0, 1); s.down(0, 2);
    expect(s.down(0, 1, false, 0)).toEqual({ stamp: "HAT TRICK!", line: "streak_3_a" });
    expect([s.count(0), s.count(1)]).toEqual([3, 0]);
    s.down(2, 0);
    expect(s.count(0)).toBe(0);
  });
  it("says what it stamps, for every alternate", () => {
    const lines = JSON.parse(readFileSync("data/dialogue.json", "utf8")).lines as { id: string; text: string }[];
    for (const tier of STREAK.tiers) {
      tier.stamps.forEach((_, i) => {
        const call = streakCall(tier, i / tier.stamps.length);
        expect(lines.find((l) => l.id === `announcer.${call.line}`)?.text.toUpperCase()).toBe(call.stamp);
      });
    }
  });
  it("ignores self knockouts, the arena's own, and hits that land after the killer is down", () => {
    const s = new KillStreaks();
    s.down(0, 1);
    s.down(0, 2, true);
    expect(s.count(0)).toBe(1);
    s.down(0, 0);
    expect(s.count(0)).toBe(0);
    expect(s.down(-1, 1)).toBeNull();
  });
  it("ends on a death with no knockout event, and on a new match", () => {
    const s = new KillStreaks();
    s.down(0, 1); s.down(2, 3);
    s.observe(0, 0);
    expect(s.count(0)).toBe(1);
    s.observe(0, 5);
    expect(s.count(0)).toBe(0);
    s.reset();
    expect(s.count(2)).toBe(0);
  });
});
