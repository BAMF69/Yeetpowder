// The ground marks (tire tracks, scratched rings, pink stains): deterministic, inside the ground, and absent where a
// level has no decal. Pure data, so no canvas here (the drawing is src/game/yeet/groundDecals.ts).
import { describe, expect, it } from "vitest";
import { levelById } from "../src/core/yeet/levels";
import { groundMarksFor } from "../src/core/yeet/groundMarks";

describe("ground marks", () => {
  it("has marks for the junkyard, its Party map and the coliseum, and none for the rest", () => {
    for (const id of ["junkyard", "junkyard-party", "coliseum"]) expect(groundMarksFor(levelById(id)), id).not.toBeNull();
    for (const id of ["sandbox", "fight", "duel", "island", "industrial", "industrial-party"]) expect(groundMarksFor(levelById(id)), id).toBeNull();
  });
  it("is the same every time", () => {
    for (const id of ["junkyard", "coliseum"]) expect(groundMarksFor(levelById(id))).toEqual(groundMarksFor(levelById(id)));
  });
  it("keeps every tyre point on the ground, clear of the fence", () => {
    for (const id of ["junkyard", "junkyard-party"]) {
      const m = groundMarksFor(levelById(id))!;
      expect(m.tracks.length).toBeGreaterThan(8);
      for (const t of m.tracks) for (const p of t.pts) {
        expect(p.x).toBeGreaterThan(m.x0 + 1); expect(p.x).toBeLessThan(m.x1 - 1);
        expect(p.z).toBeGreaterThan(m.z0 + 1); expect(p.z).toBeLessThan(m.z1 - 1);
      }
    }
  });
  it("keeps the coliseum's scratches and stains on the sand disc, inside the first stone tier", () => {
    const m = groundMarksFor(levelById("coliseum"))!;
    expect(m.tracks.length).toBeGreaterThan(8);
    for (const t of m.tracks) for (const p of t.pts) expect(Math.hypot(p.x, p.z)).toBeLessThan(32);
    for (const s of m.stains) expect(Math.hypot(s.x, s.z)).toBeLessThan(32);
  });
  it("puts a stain by each floor-level weapon pickup (not the health pack, not on a roof)", () => {
    const level = levelById("junkyard");
    const m = groundMarksFor(level)!;
    for (const p of level.pickups.filter((q) => q.pos.y <= 0.2 && q.weapon !== "health")) {
      expect(m.stains.some((s) => Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < 2.5), p.weapon).toBe(true);
    }
  });
  it("has more wear on the bigger yard", () => {
    expect(groundMarksFor(levelById("junkyard-party"))!.tracks.length).toBeGreaterThan(groundMarksFor(levelById("junkyard"))!.tracks.length);
  });
});
