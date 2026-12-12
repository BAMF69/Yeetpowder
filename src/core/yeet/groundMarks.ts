// ---------------------------------------------------------------------------
// groundMarks.ts
// Purpose : Where the wear on an outdoor level's ground goes: tire tracks and drift arcs, scratched rings in the
//           Coliseum sand, pink Yeetpowder stains, and big soft light/dark patches that break up the texture's repeat
//           (mood boards 2026-12-12: "dirt with pink yeetpowder stains and tire tracks").
// Usage   : const marks = groundMarksFor(level); if (marks) drawn by game/yeet/groundDecals.ts
// Notes   : No three import and no DOM: pure data, seeded from the level id, so every launch and every player gets
//           the same yard (tests/groundMarks.test.ts). Metres, world x/z. Visual only: nothing here is collision.
//           Stains sit by the floor-level weapon pickups, because that is where the powder gets used.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-12
// ---------------------------------------------------------------------------
import type { Level } from "./levels";

export interface Pt { x: number; z: number }
/** One tyre's (or one scratch's) path: drawn as a worn line `width` m wide. */
export interface Track { pts: Pt[]; width: number; strength: number }
export interface Stain { x: number; z: number; r: number; seed: number }
/** A broad, soft blotch of lighter (+1) or darker (-1) ground. */
export interface Patch { x: number; z: number; r: number; tone: 1 | -1; strength: number }
export interface GroundMarks {
  /** The ground rectangle the decal covers (m). */
  x0: number; x1: number; z0: number; z1: number;
  tracks: Track[]; stains: Stain[]; patches: Patch[];
}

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

/** Points of an arc (centre, radius, start angle, sweep), one every ~0.6 m. */
function arc(cx: number, cz: number, radius: number, a0: number, sweep: number, wobble: () => number): Pt[] {
  const n = Math.max(4, Math.ceil(Math.abs(sweep) * radius / 0.6));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + sweep * i / n, rr = radius + (wobble() - 0.5) * 0.12;
    out.push({ x: cx + Math.cos(a) * rr, z: cz + Math.sin(a) * rr });
  }
  return out;
}

/** A path as two parallel tyre lines `gauge` m apart (offset along each point's normal). */
function tyres(path: Pt[], gauge: number, width: number, strength: number): Track[] {
  const left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len * gauge / 2, nz = dx / len * gauge / 2;
    left.push({ x: path[i].x + nx, z: path[i].z + nz });
    right.push({ x: path[i].x - nx, z: path[i].z - nz });
  }
  return [{ pts: left, width, strength }, { pts: right, width, strength }];
}

/** Splits a path wherever it leaves the allowed area (or `keep` says no), dropping pieces too short to show. */
function clip(tracks: Track[], inside: (p: Pt) => boolean): Track[] {
  const out: Track[] = [];
  for (const t of tracks) {
    let run: Pt[] = [];
    const flush = () => { if (run.length >= 3) out.push({ ...t, pts: run }); run = []; };
    for (const p of t.pts) { if (inside(p)) run.push(p); else flush(); }
    flush();
  }
  return out;
}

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
  const tracks: Track[] = [];

  if (junkyard) {
    // a donut round the crusher, the yard's one landmark, and its wide turning circle
    const centre = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    tracks.push(...tyres(arc(centre.x, centre.z, half * 0.34, rand() * 6, 4.4 + rand(), rand), 1.8, 0.3, 1));
    tracks.push(...tyres(arc(centre.x + 1.5, centre.z - 1, half * 0.4, rand() * 6, 3.2, rand), 1.8, 0.28, 0.8));
    // loops and drifts across the lanes; trucks (wider gauge) take the long straight passes
    const drifts = Math.round(area / 330);
    for (let i = 0; i < drifts; i++) {
      const radius = 5 + rand() * 13, a0 = rand() * Math.PI * 2, sweep = (rand() < 0.5 ? -1 : 1) * (1.1 + rand() * 2.2);
      const cx = x0 + MARGIN + rand() * (x1 - x0 - 2 * MARGIN), cz = z0 + MARGIN + rand() * (z1 - z0 - 2 * MARGIN);
      tracks.push(...tyres(arc(cx, cz, radius, a0, sweep, rand), 1.7 + rand() * 0.2, 0.24 + rand() * 0.08, 0.6 + rand() * 0.4));
    }
    const passes = Math.round(area / 900) + 2;
    for (let i = 0; i < passes; i++) {
      const alongX = rand() < 0.5, at = (alongX ? z0 : x0) + MARGIN + rand() * ((alongX ? z1 - z0 : x1 - x0) - 2 * MARGIN);
      const path: Pt[] = [];
      const bend = (rand() - 0.5) * 0.5;
      for (let s = 0; s <= 80; s++) {
        const t = s / 80, along = (alongX ? x0 : z0) + t * (alongX ? x1 - x0 : z1 - z0);
        const off = at + Math.sin(t * 5 + i) * 1.6 + bend * (t - 0.5) * 8;
        path.push(alongX ? { x: along, z: off } : { x: off, z: along });
      }
      tracks.push(...tyres(path, 2.2, 0.32, 0.55 + rand() * 0.3));
    }
  } else {
    // the arena's scratched rings: a fighters' circle and two outer laps, each broken where the sand was swept
    for (const radius of [8.5, 15, 22.5, 28]) {
      let a = rand() * 6.28;
      while (a < 6.28 * 2 - 1) {
        const sweep = 0.9 + rand() * 2.6;
        tracks.push(...tyres(arc(0, 0, radius, a, sweep, rand), 0.5 + rand() * 0.25, 0.13, 0.55 + rand() * 0.3));
        a += sweep + 0.3 + rand() * 0.9;
        if (a > 6.28 * 2 - 1) break;
      }
    }
  }

  // stains: by each floor-level weapon pickup, at the middle, and scattered
  const stains: Stain[] = [];
  const stain = (x: number, z: number, r: number) => {
    const p = { x, z };
    if (inside(p)) stains.push({ x, z, r, seed: Math.floor(rand() * 1e9) });
  };
  for (const p of level.pickups) {
    if (p.pos.y > 0.2 || p.weapon === "health") continue;
    stain(p.pos.x + (rand() - 0.5) * 2, p.pos.z + (rand() - 0.5) * 2, 1.1 + rand() * 1.2);
  }
  stain((x0 + x1) / 2 + 3.2, (z0 + z1) / 2 + 3.4, 1.8 + rand() * 0.6); // the foot of the crusher / the arena's centre
  for (let i = 0, n = Math.round(area / 260) + 3; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * (half - MARGIN);
    stain((x0 + x1) / 2 + Math.cos(a) * d, (z0 + z1) / 2 + Math.sin(a) * d, 0.7 + rand() * 1.5);
  }

  // patches: big, faint, alternating, so the repeating texture never reads as a grid from above
  const patches: Patch[] = [];
  for (let i = 0, n = Math.round(area / 55) + 6; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * half * 1.05;
    const p = { x: (x0 + x1) / 2 + Math.cos(a) * d, z: (z0 + z1) / 2 + Math.sin(a) * d };
    patches.push({ x: p.x, z: p.z, r: 3 + rand() * 7, tone: i % 2 ? 1 : -1, strength: 0.07 + rand() * 0.09 });
  }

  return { x0, x1, z0, z1, tracks: clip(tracks, inside), stains, patches };
}
