import { describe, expect, it } from "vitest";
import { grenadeAim, grenadeLanding } from "../src/core/yeet/grenadeAim";
import { levelById } from "../src/core/yeet/levels";
import { TUNING } from "../src/core/yeet/tuning";
import { aimDir } from "../src/core/yeet/vec";

describe("grenade guide landing point", () => {
  const arena = levelById("coliseum").arena;
  const eye = { x: 0, y: 1.6, z: 0 };
  const dir = aimDir(0, -0.2); // down-range onto open floor, short of the ring walls
  it("stops at the first touch of the ground, before any bounce", () => {
    const pts = grenadeLanding(arena, eye, dir, TUNING);
    const land = pts.at(-1)!;
    expect(land.y).toBeLessThan(0.3); // on the floor
    expect(pts.slice(1, -1).every((p) => p.y > land.y)).toBe(true); // nothing after the first touch
  });
  it("lands short of where the full bounce-and-roll path comes to rest", () => {
    const land = grenadeLanding(arena, eye, dir, TUNING).at(-1)!;
    const rest = grenadeAim(arena, eye, dir, TUNING).at(-1)!;
    expect(Math.hypot(land.x - eye.x, land.z - eye.z)).toBeLessThan(Math.hypot(rest.x - eye.x, rest.z - eye.z));
  });
});
