// ---------------------------------------------------------------------------
// sceneryCompound.ts
// Purpose : The Dusk Compound's models: containers, a crate pyramid, a truck and fuel in the yard, a forklift and
//           stores in the garage, locker rows and crates in the bunker, and what shows over the wall.
// Usage   : compoundScenery(); levels.ts adds the colliders. The walls, tower and garage: levelCompound.ts.
// Notes   : No three import. Only models the other arenas already ship, so the arena downloads nothing new.
//           Heights keep docs/LEVEL_DESIGN.md's rule: a hop (<= 1.1 m) or clearly a wall (>= 1.38 m).
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import { decor, place, sceneryTop, type SceneryPlacement } from "./scenery";
import { SCALE, fuelDrum, truck } from "./sceneryIndustrial";
import { LANDMARK, lockerRow } from "./sceneryLandmarks";

const crate = (x: number, z: number, high = 1) => place("crate", x, 0, z, SCALE.crate, 0, true, high);
const container = (x: number, z: number, quarter = 0, high = 1) => place("container", x, 0, z, SCALE.container, quarter, true, high);
const compressor = (x: number, z: number, quarter = 0): SceneryPlacement => ({ ...place("compressor", x, 0, z, 1, quarter), prop: "machine" });

/** The crate pyramid (key art): columns of 1, 2, 3, 2, 1 along x, a walkable climb to the pickup on its peak. */
export const PYRAMID = { x: 3, z: -11, top: sceneryTop(crate(0, 0, 3)) } as const;

export function compoundScenery(): SceneryPlacement[] {
  return [
    // ---- yard ----
    ...[1, 2, 3, 2, 1].map((high, i) => crate(PYRAMID.x + (i - 2) * 1.01, PYRAMID.z, high)),
    // the red container and its crate steps; a two-high stack across the lane behind it
    container(13, 2), crate(9.4, 2, 2), crate(8.38, 2), container(20, -3.5, 1, 2),
    truck(14.5, -12.5), compressor(-8.8, -7.3, 1),
    fuelDrum(6.5, -17.5), fuelDrum(7.4, -18.1), fuelDrum(23, 5.5), fuelDrum(-7.5, 7.2), fuelDrum(32.6, -9),
    place("skip", 32, 0, 6.5, SCALE.skip), place("steelBeams", -1.5, 0, 14.5), crate(-9.3, 21), crate(-9.3, 22.1, 2),
    // ---- garage ----
    place("forklift", 20.5, 0, 20.5, SCALE.forklift), crate(12, 23.9, 2), crate(13.05, 23.9), compressor(24.5, 24.4),
    // ---- bunker ----
    ...lockerRow(5, 0, -25, -27), ...lockerRow(5, 2, 25, -27), ...lockerRow(3, 1, -34, -10.5),
    crate(-23, -10), crate(-24.02, -10, 2), crate(-31, 11), crate(-31, 12.05, 2), crate(-32.05, 12.05),
    crate(-24, 21.5), crate(-17.9, -24.2, 2), crate(-17.9, 24.2, 2), crate(-24.5, 4.9), decor("supplyCrate", -24.02, 1.99, -10, 1, 1),
    // ---- over the wall (drawn only) ----
    decor("latticeTower", 58, 0, 34, 15), decor("latticeTower", -66, 0, -30, 13),
    decor("brickFactory", 70, 0, -30, LANDMARK.brickFactory, 3), decor("chimneyFactory", 20, 0, -74, LANDMARK.chimneyFactory, 0),
  ];
}
// ---------------------------------------------------------------------------
// End of sceneryCompound.ts
// ---------------------------------------------------------------------------
