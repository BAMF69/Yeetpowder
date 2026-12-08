import { describe, expect, it } from "vitest";
import { KillStreaks, streakTier } from "../src/core/killStreak";

describe("kill streaks", () => {
  it("calls the tiers, then the top one again every five", () => {
    const called = Array.from({ length: 21 }, (_, n) => n).filter((n) => streakTier(n));
    expect(called).toEqual([3, 5, 7, 10, 15, 20]);
  });
  it("counts knockouts in a row and ends the streak of the one knocked out", () => {
    const s = new KillStreaks();
    s.down(1, 0); s.down(0, 1); s.down(0, 2);
    expect(s.down(0, 1)?.stamp).toBe("ON A ROLL!");
    expect([s.count(0), s.count(1)]).toEqual([3, 0]);
    s.down(2, 0);
    expect(s.count(0)).toBe(0);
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
