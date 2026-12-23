// ---------------------------------------------------------------------------
// dressing.ts
// Purpose : Set dressing as data for the arenas that have it (Dusk Compound, Industrial Yard): lamps and the pools of
//           light they throw, floor markings, wall trim, chain-link and satellite dishes. Key art: warm lamps over
//           roller doors, an orange band and hazard stripes indoors, grates and worn paint on the floor.
// Usage   : const d = dressingFor(level.id); if (d) drawn by game/yeet/dressing.ts (surroundings.ts adds it)
// Notes   : No three import. Drawn only: nothing here collides, so a trim stands flush with a box that does. Metres.
//           `real` marks the few lamps that also get a real light on strong GPUs; every other pool is painted light.
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import { COMPOUND } from "./levelCompound";

/** Which way a wall lamp faces: 0 +z, 1 +x, 2 -z, 3 -x (the same quarter turns as scenery). */
export type Facing = 0 | 1 | 2 | 3;
export interface Lamp {
  /** "wall": a shaded lamp on a wall; "panel": light from a ceiling panel room.ts already draws; "beacon": a red warning light. */
  kind: "wall" | "panel" | "beacon";
  x: number; y: number; z: number;
  facing: Facing;
  colour: string;
  /** Radius of its pool on the floor (m). */
  reach: number;
  /** The floor its pool lies on (0 unless it hangs over a roof). */
  floor?: number;
  real?: boolean;
}
export interface FloorMark { kind: "hazard" | "line" | "grate" | "stain"; x0: number; z0: number; x1: number; z1: number }
/** A plain coloured box; `glow` ones are unlit (windows, screens). */
export interface Trim { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; colour: string; glow?: boolean }
export interface Mesh { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number }
export interface Dish { x: number; y: number; z: number; yaw: number; r: number }
export interface Dressing { lamps: Lamp[]; marks: FloorMark[]; trims: Trim[]; fences: Mesh[]; dishes: Dish[] }

const WARM = "#ffb45e", COOL = "#cfe3ea", RED = "#ff3b2a", ORANGE = "#c4622a", TEAL = "#3f6d64", STEEL = "#3b4446";
/** Real lights are paid for by every pixel of every lit surface: a hard cap per arena. */
export const MAX_REAL_LIGHTS = 5;

const mark = (kind: FloorMark["kind"], x0: number, z0: number, x1: number, z1: number): FloorMark => ({ kind, x0, z0, x1, z1 });
const wallLamp = (x: number, y: number, z: number, facing: Facing, reach = 4.5, real = false): Lamp => ({ kind: "wall", x, y, z, facing, colour: WARM, reach, ...(real ? { real } : {}) });

/** The ceiling panels room.ts hangs every 8 m (LIGHT_EVERY) under a ceiling with this footprint. */
function panels(x0: number, z0: number, x1: number, z1: number, y: number, reach: number, colour: string): Lamp[] {
  const out: Lamp[] = [];
  for (let x = Math.ceil(x0 / 8) * 8; x < x1 - 1; x += 8) for (let z = Math.ceil(z0 / 8) * 8; z < z1 - 1; z += 8)
    out.push({ kind: "panel", x, y, z, facing: 0, colour, reach });
  return out;
}

/** The orange band and its dark base line along a wall face, at chest height; `out` is the way the face looks. */
function band(axis: "x" | "z", at: number, out: 1 | -1, from: number, to: number): Trim[] {
  const strip = (y0: number, y1: number, colour: string): Trim => axis === "x"
    ? { x0: Math.min(at, at + out * 0.02), x1: Math.max(at, at + out * 0.02), y0, y1, z0: from, z1: to, colour }
    : { z0: Math.min(at, at + out * 0.02), z1: Math.max(at, at + out * 0.02), y0, y1, x0: from, x1: to, colour };
  return [strip(1.15, 1.6, ORANGE), strip(0, 0.18, STEEL)];
}

function compound(): Dressing {
  const { x0, x1, z0, z1, bunkerX, ceiling, roof, doors, doorHalf, doorH, tower: t, garage: g, yardWall } = COMPOUND;
  const lamps: Lamp[] = [
    ...doors.map((z) => wallLamp(bunkerX, doorH + 0.75, z, 1, 5.5, z === 0)),
    ...[14.5, 21.5, 28.5].map((x) => wallLamp(x, 4.1, g.z0, 2, 5)),
    // round the yard wall
    ...[-2, 9].map((x) => wallLamp(x, 2.6, z0, 0, 4.5)), wallLamp(x1, 2.6, -8, 3), wallLamp(x1, 2.6, 9, 3), wallLamp(-3, 2.6, z1, 2),
    // the tower: a flood under the deck, a red beacon on its mast
    { kind: "panel", x: 28, y: t.deck - 0.4, z: -19, facing: 0, colour: WARM, reach: 5, real: true },
    { kind: "beacon", x: 31.4, y: t.cabinTop + 2.6, z: -22.4, facing: 0, colour: RED, reach: 0 },
    { kind: "beacon", x: -33, y: roof + 3.4, z: -24, facing: 0, colour: RED, reach: 0 },
    ...panels(x0, z0, bunkerX, z1, ceiling, 4.2, COOL), ...panels(g.x0, g.z0, g.x1, g.z1, g.ceiling, 4, WARM),
  ];
  // the bunker's real lights: one per third of the corridor, reaching into the rooms beside it
  for (const l of lamps) if (l.kind === "panel" && l.x === -16 && (l.z === -16 || l.z === 0 || l.z === 16)) l.real = true;
  const marks: FloorMark[] = [
    // a hazard apron on both sides of every door, and under the garage bays
    ...doors.flatMap((z) => [mark("hazard", bunkerX + 0.1, z - doorHalf, bunkerX + 0.7, z + doorHalf), mark("hazard", bunkerX - 1.2, z - doorHalf, bunkerX - 0.6, z + doorHalf)]),
    ...[12, 26].map((x) => mark("hazard", x, g.z0 - 0.7, x + 5, g.z0 - 0.1)),
    // corridor: a line of floor grates down the middle, yellow lines either side
    ...[-20, -12, -4, 4, 12, 20].map((z) => mark("grate", -15.6, z - 1.5, -14.4, z + 1.5)),
    mark("line", -17.6, z0, -17.48, z1), mark("line", -12.12, z0, -12, z1),
    mark("grate", -28.5, -1.5, -24.5, -0.3), mark("grate", -28.5, 0.3, -24.5, 1.5), mark("grate", 15, 18, 18, 19.2), mark("grate", 27, 18, 30, 19.2),
    // yard: a loading box round the containers, lane edges, a pad under the tower
    mark("line", 8, -0.2, 17.6, -0.05), mark("line", 8, 4.2, 17.6, 4.35), mark("line", -8.5, -10.1, -3, -9.95),
    mark("line", 24, -14.7, 32, -14.55), mark("line", 23.55, -23, 23.7, -14.55),
    // oil and tyre dirt
    ...([[14.5, -12.5, 4.5], [-4, 2, 3], [7, 12, 3.2], [20, -10, 3.4], [29, 11, 3], [21, 20, 3], [-15, -4, 1.6], [-28, 18, 2.4], [2, -3, 3.6], [-6, -16, 2.8]] as const)
      .map(([x, z, r]) => mark("stain", x - r, z - r * 0.7, x + r, z + r * 0.7)),
  ];
  const trims: Trim[] = [
    // corridor and hall bands
    ...([[z0, -17.5], [-12.5, -2.5], [2.5, 12.5], [17.5, z1]] as const).flatMap(([a, b]) => [...band("x", bunkerX - 0.5, -1, a, b), ...band("x", bunkerX, 1, a, b)]),
    ...([[z0, -18], [-14, -3.5], [3.5, 14], [18, z1]] as const).flatMap(([a, b]) => band("x", -19, 1, a, b)),
    ...band("x", x0, 1, z0, z1),
    ...([-1, 1] as const).flatMap((s) => [[x0, -29], [-25, -19.5]].flatMap(([a, b]) => band("z", s * 5.75, s === 1 ? -1 : 1, a, b))),
    // the store rooms: bands on their three plain walls
    ...band("z", z0, 1, x0, -19.5), ...band("z", z1, -1, x0, -19.5), ...([[z0, -18], [-14, -6], [6, 14], [18, z1]] as const).flatMap(([a, b]) => band("x", -19.5, -1, a, b)),
    ...([-1, 1] as const).flatMap((s) => [[x0, -29], [-25, -19.5]].flatMap(([a, b]) => band("z", s * 6.25, s, a, b))),
    // teal frames round the doorways, on the yard side
    ...doors.flatMap((z): Trim[] => [-1, 1].map((s) => ({ x0: bunkerX, x1: bunkerX + 0.12, y0: 0, y1: doorH + 0.25, z0: z + s * doorHalf - 0.14, z1: z + s * doorHalf + 0.14, colour: TEAL })))
    ,...doors.map((z): Trim => ({ x0: bunkerX, x1: bunkerX + 0.12, y0: doorH, y1: doorH + 0.25, z0: z - doorHalf, z1: z + doorHalf, colour: TEAL })),
    // wall monitors in the corridor's south half and the hall
    ...([[-4.8, 0], [10.8, 0]] as const).map(([z]): Trim => ({ x0: -19, x1: -18.9, y0: 1.8, y1: 2.6, z0: z - 0.65, z1: z + 0.65, colour: "#6fd0c4", glow: true })),
    { x0: x0, x1: x0 + 0.1, y0: 1.8, y1: 3, z0: 2.2, z1: 4.4, colour: "#6fd0c4", glow: true }, { x0: x0, x1: x0 + 0.1, y0: 1.8, y1: 3, z0: -4.4, z1: -2.2, colour: "#ffb45e", glow: true },
    // the tower cabin's lit windows (the two faces that look into the arena), its roof lip and mast
    ...[28.4, 30.1].map((x): Trim => ({ x0: x, x1: x + 1.4, y0: 7.2, y1: 8.4, z0: -19.02, z1: -18.96, colour: "#ffd08a", glow: true })),
    ...[-22.6, -20.9].map((z): Trim => ({ x0: 27.96, x1: 28.02, y0: 7.2, y1: 8.4, z0: z, z1: z + 1.4, colour: "#ffd08a", glow: true })),
    { x0: 27.7, x1: 32.3, y0: t.cabinTop - 0.12, y1: t.cabinTop + 0.02, z0: -23.3, z1: -18.7, colour: STEEL },
    { x0: 31.35, x1: 31.45, y0: t.cabinTop, y1: t.cabinTop + 2.5, z0: -22.45, z1: -22.35, colour: STEEL },
    { x0: -33.05, x1: -32.95, y0: roof, y1: roof + 3.3, z0: -24.05, z1: -23.95, colour: STEEL },
    // tower cross-braces, high enough to walk under
    ...[t.x0 + 0.3, t.x1 - 0.3].map((x): Trim => ({ x0: x - 0.08, x1: x + 0.08, y0: 3.4, y1: 3.6, z0: t.z0, z1: t.z1, colour: STEEL })),
    ...[t.z0 + 0.3, t.z1 - 0.3].map((z): Trim => ({ x0: t.x0, x1: t.x1, y0: 3.4, y1: 3.6, z0: z - 0.08, z1: z + 0.08, colour: STEEL })),
    // garage eave
    { x0: g.x0, x1: g.x1, y0: g.roof - 0.25, y1: g.roof + 0.02, z0: g.z0 - 0.12, z1: g.z0, colour: ORANGE },
  ];
  const fences: Mesh[] = [
    { x0: bunkerX, x1, z0: z0 - 0.5, z1: z0 - 0.5, y0: yardWall, y1: 5.4 }, { x0: x1 + 0.5, x1: x1 + 0.5, z0, z1, y0: yardWall, y1: 5.4 },
    { x0: bunkerX, x1: g.x0, z0: z1 + 0.5, z1: z1 + 0.5, y0: yardWall, y1: 5.4 }, { x0: g.x0, x1, z0: z1 + 0.5, z1: z1 + 0.5, y0: g.roof, y1: 7.2 },
  ];
  return { lamps, marks, trims, fences, dishes: [{ x: -31, y: roof, z: 22, yaw: 2.4, r: 2.2 }, { x: 47, y: 4, z: -30, yaw: -0.7, r: 5 }] };
}

/** Industrial Yard: pools under the hall's panels, lamps over its doorways, marked lanes and worn concrete. */
function industrial(party: boolean): Dressing {
  const [w, d] = party ? [64, 40] : [32, 20];
  const doors = party ? [-22, 0, 22] : [0], half = party ? 5 : 4, aisle = party ? 34 : 15;
  const lamps: Lamp[] = [
    ...panels(-w, -aisle, 0, aisle, 12, 4.4, COOL),
    ...doors.flatMap((z) => [wallLamp(0.5, 6.9, z, 1, 6.5, z === 0), wallLamp(-0.5, 6.9, z, 3, 6.5, z === 0)]),
    ...(party ? [-22, 0, 22] : [-8, 8]).map((z) => wallLamp(w, 4.2, z, 3, 5.5)),
  ];
  const marks: FloorMark[] = [
    ...doors.flatMap((z) => [mark("hazard", -1.5, z - half, -0.6, z + half), mark("hazard", 0.6, z - half, 1.5, z + half)]),
    // walkways through each doorway, and cross lines that break the hall's floor into bays
    ...doors.flatMap((z) => [mark("line", -w + 6, z - half, -1.6, z - half + 0.14), mark("line", -w + 6, z + half - 0.14, -1.6, z + half)]),
    ...Array.from({ length: party ? 3 : 1 }, (_, i) => -w / 2 + (i - (party ? 1 : 0)) * 15).flatMap((x) => doors.map((z) => mark("grate", x - 2, z - 0.7, x + 2, z + 0.7))),
  ];
  // stains on a fixed scatter, hall and yard alike
  for (let i = 0, n = party ? 34 : 14; i < n; i++) {
    const a = (i * 0.618034) % 1, b = (i * 0.754878) % 1, r = 1.6 + (i % 5) * 0.55;
    const x = -w + 5 + a * (2 * w - 10), z = -d + 5 + b * (2 * d - 10);
    if (Math.abs(x) > r + 1) marks.push(mark("stain", x - r, z - r * 0.75, x + r, z + r * 0.75));
  }
  // the divider between hall and yard gets the hall's orange band too, on the wall between the doorways
  const walls = party ? [[-40, -27], [-17, -5], [5, 17], [27, 40]] : [[-20, -4], [4, 20]];
  const trims = walls.flatMap(([a, b]) => band("x", -0.5, -1, a, b));
  return { lamps, marks, trims, fences: [], dishes: [] };
}

/** The dressing for a level id, or null for the arenas that have none. */
export function dressingFor(id: string): Dressing | null {
  if (id === "compound") return compound();
  if (id === "industrial" || id === "industrial-party") return industrial(id === "industrial-party");
  return null;
}
// ---------------------------------------------------------------------------
// End of dressing.ts
// ---------------------------------------------------------------------------
