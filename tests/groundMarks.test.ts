// The ground marks (tire-track decals, pink stains): deterministic, inside the ground, and absent where a level has
// no decal. Pure data, so no canvas here (the drawing is src/game/yeet/groundDecals.ts).
import { describe, expect, it } from "vitest";
import { levelById } from "../src/core/yeet/levels";
import { groundMarksFor, type Skid } from "../src/core/yeet/groundMarks";

/** The four corners of a skid's image, pulled in the same 20 % groundMarks uses, in world metres. */
const corners = (s: Skid) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
  const lx = u * s.across * 0.4, lz = v * s.along * 0.4, c = Math.cos(s.rot), n = Math.sin(s.rot);
  return { x: s.x + lx * c - lz * n, z: s.z + lx * n + lz * c };
});

describe("ground marks", () => {
  it("has marks for the junkyard, its Party map and the coliseum, and none for the rest", () => {
    for (const id of ["junkyard", "junkyard-party", "coliseum"]) expect(groundMarksFor(levelById(id)), id).not.toBeNull();
    for (const id of ["sandbox", "fight", "duel", "island", "industrial", "industrial-party"]) expect(groundMarksFor(levelById(id)), id).toBeNull();
  });
  it("is the same every time", () => {
    for (const id of ["junkyard", "coliseum"]) expect(groundMarksFor(levelById(id))).toEqual(groundMarksFor(levelById(id)));
  });
  it("lays every track image on the ground, clear of the fence, with its donut round the crusher", () => {
    for (const id of ["junkyard", "junkyard-party"]) {
      const m = groundMarksFor(levelById(id))!;
      expect(m.skids.length, id).toBeGreaterThan(5);
      for (const s of m.skids) for (const p of corners(s)) {
        expect(p.x).toBeGreaterThan(m.x0 + 1); expect(p.x).toBeLessThan(m.x1 - 1);
        expect(p.z).toBeGreaterThan(m.z0 + 1); expect(p.z).toBeLessThan(m.z1 - 1);
      }
      const donut = m.skids.find((s) => s.kind === "loop")!;
      expect(Math.hypot(donut.x - (m.x0 + m.x1) / 2, donut.z - (m.z0 + m.z1) / 2)).toBeLessThan(1);
      for (const kind of ["arc", "straight"]) expect(m.skids.some((s) => s.kind === kind), `${id} ${kind}`).toBe(true);
    }
  });
  it("gives the coliseum stains but no tire tracks, all on the sand disc inside the first stone tier", () => {
    const m = groundMarksFor(levelById("coliseum"))!;
    expect(m.skids).toHaveLength(0);
    expect(m.stains.length).toBeGreaterThan(5);
    for (const s of m.stains) expect(Math.hypot(s.x, s.z)).toBeLessThan(32);
  });
  it("sizes stains 0.8 to 3 m across and picks one of the sheet's six cells", () => {
    for (const id of ["junkyard", "coliseum"]) for (const s of groundMarksFor(levelById(id))!.stains) {
      expect(s.r * 2).toBeGreaterThanOrEqual(0.8); expect(s.r * 2).toBeLessThanOrEqual(3);
      expect(Number.isInteger(s.cell) && s.cell >= 0 && s.cell < 6).toBe(true);
    }
  });
  it("puts a stain by each floor-level weapon pickup (not the health pack, not on a roof)", () => {
    const level = levelById("junkyard");
    const m = groundMarksFor(level)!;
    for (const p of level.pickups.filter((q) => q.pos.y <= 0.2 && q.weapon !== "health")) {
      expect(m.stains.some((s) => Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < 2.5), p.weapon).toBe(true);
    }
  });
  it("has more wear on the bigger yard", () => {
    expect(groundMarksFor(levelById("junkyard-party"))!.skids.length).toBeGreaterThan(groundMarksFor(levelById("junkyard"))!.skids.length);
  });
});
