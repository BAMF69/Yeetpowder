// The Industrial Yard hall roof (playtest 2026-12-08: "an invisible wall on the edges of the roof").
import { describe, expect, it } from "vitest";
import { rayArena } from "../src/core/yeet/arena";
import { isClearSupplyGround, levelById } from "../src/core/yeet/levels";
import { PARAPET_TOP } from "../src/core/yeet/levelsOutdoor";

const ROOF = 13;

describe.each([["industrial", -32, 32], ["industrial-party", -64, 64]] as const)("%s roof", (id, west, east) => {
  const level = levelById(id);

  it("is open to the yard all along its east edge", () => {
    for (const z of [-18, -10, 0, 10, 18]) {
      const from = { x: -10, y: ROOF + 1, z };
      expect(rayArena(level.arena, from, { x: 1, y: 0, z: 0 }, 200)).toBeCloseTo(east + 10, 0); // to the far yard fence
    }
  });

  it("stops at a parapet you can see on its outer edge", () => {
    const wall = level.arena.boxes.find((b) => b.kind === "wall" && b.max.x === west && b.max.z - b.min.z > 30)!;
    expect(wall.drawTop).toBe(PARAPET_TOP);
    expect(PARAPET_TOP).toBeGreaterThan(ROOF);
  });

  it("holds a second health pack on clear ground", () => {
    const roof = level.pickups.filter((p) => p.weapon === "health" && p.pos.y === ROOF);
    expect(roof).toHaveLength(1);
    expect(isClearSupplyGround(level.arena, roof[0].pos)).toBe(true);
  });
});
