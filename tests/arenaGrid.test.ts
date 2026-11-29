// The box grid (arena.ts boxesNear) must give exactly the plain loop's answers: moves and rays on Coliseum.
import { describe, expect, it } from "vitest";
import { boxesNear, moveBody, rayArena, rayBox, useBoxGrid } from "../src/core/yeet/arena";
import { levelById } from "../src/core/yeet/levels";

const rand = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

describe("arena box grid", () => {
  const arena = levelById("coliseum").arena;
  it("finds every box a rectangle overlaps", () => {
    for (let k = 0; k < 300; k++) {
      const x = (rand() - 0.5) * 120, z = (rand() - 0.5) * 120, r = rand() * 6;
      const got = new Set(boxesNear(arena, x - r, z - r, x + r, z + r));
      for (const b of arena.boxes) if (b.max.x >= x - r && b.min.x <= x + r && b.max.z >= z - r && b.min.z <= z + r) expect(got.has(b)).toBe(true);
    }
  });
  it("rays and moves match the plain loop over all boxes", () => {
    const brute = (o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, m: number) => arena.boxes.reduce((b, bx) => Math.min(b, rayBox(o, d, bx.min, bx.max)), m);
    for (let k = 0; k < 400; k++) {
      const o = { x: (rand() - 0.5) * 100, y: rand() * 12, z: (rand() - 0.5) * 100 };
      const a = rand() * Math.PI * 2, e = (rand() - 0.5) * 1.2;
      const d = { x: Math.cos(a) * Math.cos(e), y: Math.sin(e), z: Math.sin(a) * Math.cos(e) };
      const m = rand() < 0.2 ? Infinity : rand() * 80;
      expect(rayArena(arena, o, d, m)).toBe(brute(o, d, m));
    }
    for (let k = 0; k < 200; k++) {
      // bodies never start inside a solid (the sim keeps them out), so neither do the samples
      const p0 = { x: (rand() - 0.5) * 90, y: rand() * 8, z: (rand() - 0.5) * 90 };
      if (arena.boxes.some((b) => p0.x + 0.4 > b.min.x && p0.x - 0.4 < b.max.x && p0.y + 1.8 > b.min.y && p0.y < b.max.y && p0.z + 0.4 > b.min.z && p0.z - 0.4 < b.max.z)) continue;
      const v0 = { x: (rand() - 0.5) * 60, y: (rand() - 0.5) * 30, z: (rand() - 0.5) * 60 };
      const pa = { ...p0 }, va = { ...v0 }, pb = { ...p0 }, vb = { ...v0 };
      const ra = moveBody(arena, pa, va, 1 / 60, 0.4, 1.8);
      useBoxGrid(false);
      const rb = moveBody(arena, pb, vb, 1 / 60, 0.4, 1.8);
      useBoxGrid(true);
      expect(pa).toEqual(pb); expect(ra).toEqual(rb);
    }
  });
});
