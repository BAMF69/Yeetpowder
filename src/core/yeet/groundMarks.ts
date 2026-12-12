// ---------------------------------------------------------------------------
// groundMarks.ts
// Purpose : Where the wear on an outdoor level's ground goes: tire-track decals (junkyard only: a donut round the
//           crusher, drift arcs, swerves, straight truck passes), pink Yeetpowder stains, and big soft light/dark
//           patches that break up the texture's repeat (mood boards 2026-12-12).
// Usage   : const marks = groundMarksFor(level); if (marks) drawn by game/yeet/groundDecals.ts
// Notes   : No three import and no DOM: pure data, seeded from the level id, so every launch and every player gets
//           the same yard (tests/groundMarks.test.ts). Metres, world x/z. Visual only: nothing here is collision.
//           A Skid is a place for one of BAMF69's four track images (assets_src/textures/level/decal_tire_tracks_*,
//           A-0058), a Stain a place for one cell of the stain sheet. Stains sit by the floor-level weapon pickups,
//           because that is where the powder gets used. The Coliseum has stains but never tracks (BAMF69, 2026-12-12).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-12
// ---------------------------------------------------------------------------
import type { Level } from "./levels";

export interface Pt { x: number; z: number }
/** Which track image: `loop` is a donut, `arc` a quarter turn, `swerve` an S, `straight` a twin-tyre run. */
export type SkidKind = "arc" | "loop" | "straight" | "swerve";
/**
 * One track image laid on the ground: centred at (x, z), turned `rot` radians, mirrored when `flip`, `across` m wide
 * (the image's x) and `along` m long (its y: the way a straight run goes), drawn at `strength` (0 to 1) opacity.
 */
export interface Skid { kind: SkidKind; x: number; z: number; rot: number; flip: boolean; across: number; along: number; strength: number }
/** A pink splat: stain-sheet cell `cell` (0 to 5, a 3x2 grid), turned `turn`, about `r` m radius (0.4 to 1.5), drawn at opacity `alpha`; `dusty` greys it toward sand (the Coliseum: old powder, dust settled on it). */
export interface Stain { x: number; z: number; r: number; cell: number; turn: number; alpha: number; dusty: boolean }
/** A broad, soft blotch of lighter (+1) or darker (-1) ground. */
export interface Patch { x: number; z: number; r: number; tone: 1 | -1; strength: number }
export interface GroundMarks {
  /** The ground rectangle the decal covers (m). */
  x0: number; x1: number; z0: number; z1: number;
  skids: Skid[]; stains: Stain[]; patches: Patch[];
}

/** Fraction of its image the donut's outer ring reaches from the middle (measured on decal_tire_tracks_loop: r about 465 of 512 px). */
const LOOP_RADIUS = 465 / 1024;
/** Metres the straight image's two tracks are apart per metre of its width (about 0.49 of the image, A-0058 handoff). */
const STRAIGHT_GAUGE = 0.49;

/** Metres the marks stay clear of the rectangle's edge (fences, the Coliseum's first tier). */
const MARGIN = 1.2;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string): number => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** The ground a level's decal should cover, or null for a level with none (indoor rooms, the island). */
export function groundMarksFor(level: Pick<Level, "id" | "arena" | "pickups" | "outdoor" | "water">): GroundMarks | null {
  if (!level.outdoor || level.water) return null;
  const junkyard = level.id.startsWith("junkyard");
  const coliseum = level.id === "coliseum";
  if (!junkyard && !coliseum) return null;
  const rand = rng(hash(level.id) ^ 0x9e3779b9);

  let x0: number, x1: number, z0: number, z1: number, inside: (p: Pt) => boolean;
  if (coliseum) {
    // the sand floor is the disc inside the first stone tier (levelColiseum.ts: tiers start at r = 32)
    const R = 32 - MARGIN;
    [x0, x1, z0, z1] = [-32, 32, -32, 32];
    inside = (p) => Math.hypot(p.x, p.z) < R;
  } else {
    const floor = level.arena.boxes.find((b) => b.kind === "floor" && b.paint === "dirt");
    if (!floor) return null;
    x0 = floor.min.x; z0 = floor.min.z; x1 = floor.max.x; z1 = floor.max.z;
    inside = (p) => p.x > x0 + MARGIN && p.x < x1 - MARGIN && p.z > z0 + MARGIN && p.z < z1 - MARGIN;
  }
  const half = Math.min(x1 - x0, z1 - z0) / 2;
  const area = (x1 - x0) * (z1 - z0);
  const skids: Skid[] = [];
  /** True when all four corners of a `across` x `along` image turned `rot` about (x, z) stay on the ground (the corners pulled in 20 %: the tracks do not fill them). */
  const fits = (x: number, z: number, rot: number, across: number, along: number): boolean => {
    const c = Math.cos(rot), s = Math.sin(rot);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([u, v]) => {
      const lx = u * across * 0.4, lz = v * along * 0.4;
      return inside({ x: x + lx * c - lz * s, z: z + lx * s + lz * c });
    });
  };
  /** Tries up to 12 random spots for a skid of this shape; skips it when none fits (a strip that long may not fit a small yard). */
  const place = (kind: SkidKind, across: number, along: number, strength: number, rot?: () => number) => {
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = x0 + MARGIN + rand() * (x1 - x0 - 2 * MARGIN), z = z0 + MARGIN + rand() * (z1 - z0 - 2 * MARGIN);
      const turn = rot ? rot() : rand() * Math.PI * 2;
      if (fits(x, z, turn, across, along)) { skids.push({ kind, x, z, rot: turn, flip: rand() < 0.5, across, along, strength }); return; }
    }
  };

  if (junkyard) {
    // two donuts round the crusher, the yard's one landmark: the second off-centre, smaller in strength
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const donut = (dx: number, dz: number, radius: number, strength: number) => {
      const size = radius / LOOP_RADIUS;
      skids.push({ kind: "loop", x: cx + dx, z: cz + dz, rot: rand() * Math.PI * 2, flip: rand() < 0.5, across: size, along: size, strength });
    };
    donut(0, 0, half * 0.34, 1);
    donut(1.5, -1, half * 0.42, 0.7);
    // drifts and swerves across the lanes (one in four is an S)
    for (let i = 0, n = Math.round(area / 520); i < n; i++) {
      if (rand() < 0.25) place("swerve", 5 + rand() * 2, 12 + rand() * 6, 0.65 + rand() * 0.3);
      else { const size = 8 + rand() * 6; place("arc", size, size, 0.6 + rand() * 0.4); }
    }
    // straight truck passes, running along x or z: stretched along their length, across set by the wheel gauge
    for (let i = 0, n = Math.round(area / 900) + 2; i < n; i++) {
      const across = (2.1 + rand() * 0.2) / STRAIGHT_GAUGE;
      const alongX = rand() < 0.5;
      place("straight", across, 10 + rand() * 8, 0.55 + rand() * 0.35, () => (alongX ? Math.PI / 2 : 0) + (rand() - 0.5) * 0.35);
    }
  }
  // The Coliseum gets no tracks (BAMF69, 2026-12-12): no vehicles there. It keeps stains and patches.

  // stains: by each floor-level weapon pickup, at the middle, and scattered. `r` is radius: 0.4 to 1.5 m, so 0.8 to 3 m across
  const stains: Stain[] = [];
  // The Coliseum's splats are old and dusty (BAMF69, 2026-12-12: too bright and too many): half see-through, greyed, fewer.
  const dusty = level.id === "coliseum";
  const stain = (x: number, z: number, r: number) => {
    if (!inside({ x, z })) return;
    stains.push({ x, z, r, cell: Math.floor(rand() * 6), turn: rand() * Math.PI * 2,
      alpha: dusty ? 0.5 + rand() * 0.25 : 1, dusty });
  };
  for (const p of level.pickups) {
    if (p.pos.y > 0.2 || p.weapon === "health") continue;
    stain(p.pos.x + (rand() - 0.5) * 2, p.pos.z + (rand() - 0.5) * 2, 0.7 + rand() * 0.8);
  }
  stain((x0 + x1) / 2 + 3.2, (z0 + z1) / 2 + 3.4, 1.2 + rand() * 0.3); // the foot of the crusher / the arena's centre
  for (let i = 0, n = dusty ? Math.round(area / 380) + 3 : Math.round(area / 260) + 3; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * (half - MARGIN);
    stain((x0 + x1) / 2 + Math.cos(a) * d, (z0 + z1) / 2 + Math.sin(a) * d, dusty ? 0.8 + rand() * 0.7 : 0.4 + rand() * 0.8);
  }

  // patches: big, faint, alternating, so the repeating texture never reads as a grid from above
  const patches: Patch[] = [];
  for (let i = 0, n = Math.round(area / 55) + 6; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * half * 1.05;
    const p = { x: (x0 + x1) / 2 + Math.cos(a) * d, z: (z0 + z1) / 2 + Math.sin(a) * d };
    patches.push({ x: p.x, z: p.z, r: 3 + rand() * 7, tone: i % 2 ? 1 : -1, strength: 0.07 + rand() * 0.09 });
  }

  return { x0, x1, z0, z1, skids, stains, patches };
}
