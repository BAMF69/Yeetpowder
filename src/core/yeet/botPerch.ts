// ---------------------------------------------------------------------------
// botPerch.ts
// Purpose : Where a camping bot (the Sniper King persona with its Spin Doctor) can settle: perches (high flat tops it
//           can stand on: roofs, catwalks, containers, the Coliseum rings) and corners (floor spots walled in on
//           several sides). The bot walks or Boomstick-launches there and holds still.
// Usage   : perches(sim) -> Perch[] (cached per arena) ; corner(sim, near, radius) -> Vec3 | null
// Notes   : No three import. A perch is a flat spot (catwalk width or more) at one height with headroom; strips of boxes count as one
//           surface (the Coliseum's 1 m rings). A corner is a point whose 8 chest-high rays hit a wall within
//           CORNER_REACH at least CORNER_SIDES times. Sampled on a grid, so it is a good spot, not the best one.
// Authored: Written with Claude
// ---------------------------------------------------------------------------
import { rayArena, type Box } from "./arena";
import type { YeetSim } from "./sim";
import type { Vec3 } from "./vec";

const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export interface Perch {
  /** Standing point: the middle of the top. */
  pos: Vec3;
  /** The flat square around pos a landing must hit (half its side, m). */
  half: number;
}

const PERCH_MIN = 2.5; // m: lower than this is no vantage point (a crate)
const PERCH_MAX = 10; // m: higher than a Boomstick launch reliably reaches
const PERCH_HALF = 0.4; // m: the top must be flat this far round the middle (catwalks are narrow)
const HEADROOM = 2.2; // m: free space above the top (not under a roof)
const LEVEL = 0.15; // m: tops within this of each other are one surface
const CORNER_REACH = 2.5; // m: a wall this close on a side counts
const CORNER_SIDES = 3; // of 8 directions
const CORNER_STEP = 2; // m: sampling grid

const cache = new WeakMap<Box[], Perch[]>();

/** Is (x, z) covered by a top at height `top` (the foot's middle and corners), with nothing lower than headroom above? */
function standable(boxes: Box[], x: number, z: number, top: number): boolean {
  const on = (px: number, pz: number) => boxes.some((b) => b.kind !== "ceiling" && Math.abs(b.max.y - top) <= LEVEL
    && b.min.x <= px && b.max.x >= px && b.min.z <= pz && b.max.z >= pz);
  const f = 0.6;
  if (!(on(x, z) && on(x - f, z - f) && on(x + f, z - f) && on(x - f, z + f) && on(x + f, z + f))) return false;
  return !boxes.some((b) => b.min.y > top + 0.05 && b.min.y < top + HEADROOM
    && b.min.x <= x && b.max.x >= x && b.min.z <= z && b.max.z >= z);
}

/** The level's perches, found once per arena. */
export function perches(sim: YeetSim): Perch[] {
  const boxes = sim.arena.boxes;
  const known = cache.get(boxes);
  if (known) return known;
  const water = sim.level.water?.y ?? -Infinity;
  const found: Perch[] = [];
  for (const b of boxes) {
    const top = b.max.y;
    if (b.kind === "ceiling" || b.kind === "wall" || top < PERCH_MIN || top > PERCH_MAX || top < water + 1) continue;
    // try the box's middle, then points along it (long catwalks, ring strips)
    const lx = b.max.x - b.min.x, lz = b.max.z - b.min.z;
    const n = Math.max(1, Math.min(6, Math.floor(Math.max(lx, lz) / 6)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = lx >= lz ? b.min.x + lx * t : (b.min.x + b.max.x) / 2;
      const z = lx >= lz ? (b.min.z + b.max.z) / 2 : b.min.z + lz * t;
      if (found.some((p) => Math.hypot(p.pos.x - x, p.pos.z - z) < 4 && Math.abs(p.pos.y - top) < 1)) continue;
      const h = PERCH_HALF;
      if (![[0, 0], [h, 0], [-h, 0], [0, h], [0, -h]].every(([dx, dz]) => standable(boxes, x + dx, z + dz, top))) continue;
      found.push({ pos: v3(x, top, z), half: h });
    }
  }
  cache.set(boxes, found);
  return found;
}

/** How many of 8 chest-high directions hit a wall within CORNER_REACH from (x, y, z). */
function walledSides(sim: YeetSim, x: number, y: number, z: number): number {
  let sides = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    if (rayArena(sim.arena, v3(x, y + 1.2, z), v3(Math.sin(a), 0, Math.cos(a)), CORNER_REACH) < CORNER_REACH) sides++;
  }
  return sides;
}

/** The nearest corner within `radius` of `near` on the floor it stands on, or null. */
export function corner(sim: YeetSim, near: Vec3, radius: number): Vec3 | null {
  const water = sim.level.water?.y ?? -Infinity;
  let best: Vec3 | null = null, bestD = Infinity;
  for (let dx = -radius; dx <= radius; dx += CORNER_STEP) {
    for (let dz = -radius; dz <= radius; dz += CORNER_STEP) {
      const d = Math.hypot(dx, dz);
      if (d > radius || d >= bestD) continue;
      const x = near.x + dx, z = near.z + dz;
      if (near.y < water + 0.2 || !standable(sim.arena.boxes, x, z, near.y)) continue;
      if (walledSides(sim, x, near.y, z) < CORNER_SIDES) continue;
      best = v3(x, near.y, z); bestD = d;
    }
  }
  return best;
}
