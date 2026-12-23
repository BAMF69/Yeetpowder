// ---------------------------------------------------------------------------
// levelCompound.ts
// Purpose : The Dusk Compound: a walled base at sunset for eight players (key art "dusk compound" and "bunker
//           corridor"). A roofed bunker fills the west side, three breakable double doors open onto a lit yard, a
//           watchtower stands in the north-east corner and a garage with a walkable roof along the south wall.
// Usage   : levelById("compound") (levels.ts); its models: sceneryCompound.ts; lamps and floor paint: dressing.ts
// Notes   : No three import. x runs west to east, z north to south (metres).
//             x -34..-19.5  two store rooms with a hall between them, each open to the corridor and to the hall
//             x -19..-10.5  the corridor: 5.5 m high and narrow, so a Boomstick shot bounces you off the ceiling
//             x -10..34     the yard; tower on x 24..32, z -23..-15; garage on x 10..34, z 14..25
//           Ways up: concrete stair to the garage roof (5 m), crate steps to 3 m and to the containers; the tower
//           deck (6 m) and the bunker roof (6.2 m) are recoil perches.
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import { box, type Box } from "./arena";
import type { Level } from "./levels";
import { fence, stair } from "./levelsOutdoor";
import { CONTAINER_TOP } from "./sceneryIndustrial";
import { PYRAMID } from "./sceneryCompound";
import type { Vec3 } from "./vec";

/** The numbers the drawing (dressing.ts) and the tests share with the layout (m). */
export const COMPOUND = {
  x0: -34, x1: 34, z0: -25, z1: 25,
  /** The bunker's yard face, its ceiling, and the top of its roof. */
  bunkerX: -10, ceiling: 5.5, roof: 6.2,
  /** Doorway centres in the bunker's yard wall, half their width, and their height. */
  doors: [-15, 0, 15], doorHalf: 2.5, doorH: 4,
  tower: { x0: 24, x1: 32, z0: -23, z1: -15, deck: 6, cabinTop: 9 },
  garage: { x0: 10, x1: 34, z0: 14, z1: 25, ceiling: 4.5, roof: 5 },
  yardWall: 3,
} as const;

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const paint = (b: Box, p: Box["paint"]): Box => ({ ...b, paint: p });
const wall = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => paint(box(x0, y0, z0, x1, y1, z1), "bunker");
const leaf = (x0: number, z0: number, x1: number, z1: number, h: number): Box => ({ ...box(x0, 0, z0, x1, h, z1), prop: "door" });

function bunker(): Box[] {
  const { x0, z0, z1, bunkerX, ceiling, roof, doors, doorHalf, doorH } = COMPOUND;
  const out: Box[] = [
    box(x0, ceiling, z0, bunkerX, ceiling + 0.2, z1, "ceiling"), // the lit ceiling; the slab above it throws the shadow
    wall(x0, ceiling + 0.2, z0, bunkerX, roof, z1),
  ];
  // the yard wall between the doorways, a lintel over each, and two leaves in each
  const edges = [z0, ...doors.flatMap((z) => [z - doorHalf, z + doorHalf]), z1];
  for (let i = 0; i < edges.length; i += 2) out.push(wall(bunkerX - 0.5, 0, edges[i], bunkerX, ceiling, edges[i + 1]));
  for (const z of doors) {
    out.push(wall(bunkerX - 0.5, doorH, z - doorHalf, bunkerX, ceiling, z + doorHalf));
    for (const from of [z - doorHalf, z]) out.push(leaf(bunkerX - 0.4, from, bunkerX - 0.1, from + doorHalf, doorH));
  }
  // corridor's west wall: an opening into each store room and a wide one into the hall
  for (const [a, b] of [[z0, -18], [-14, -3.5], [3.5, 14], [18, z1]]) out.push(wall(-19.5, 0, a, -19, ceiling, b));
  // the hall's side walls, each with a gap into its store room
  for (const s of [-1, 1]) for (const [a, b] of [[x0, -29], [-25, -19.5]]) out.push(wall(a, 0, s * 6 - 0.25, b, ceiling, s * 6 + 0.25));
  // corridor pillars, flush with the walls and hazard-striped at the foot (room.ts, unpainted tall blocks)
  for (const z of [-21, -9, 9, 21]) out.push(box(-19, 0, z - 0.4, -18.4, ceiling, z + 0.4));
  for (const z of [-7.5, 7.5]) out.push(box(-11.1, 0, z - 0.4, -10.5, ceiling, z + 0.4));
  return out;
}

function tower(): Box[] {
  const { x0, x1, z0, z1, deck, cabinTop } = COMPOUND.tower;
  const steel = (b: Box) => paint(b, "darkSteel");
  const out: Box[] = [steel(box(x0, deck - 0.4, z0, x1, deck, z1))];
  for (const x of [x0, x1 - 0.6]) for (const z of [z0, z1 - 0.6]) out.push(steel(box(x, 0, z, x + 0.6, deck - 0.4, z + 0.6)));
  // the lit cabin takes the back corner; the rest of the deck is open, so a launch can land on it
  out.push(steel(box(28, deck, z0, x1, cabinTop, -19)));
  // a 1 m parapet along the two sides that face the yard, with a gap at their corner to drop from
  out.push(steel(box(x0, deck, z0, x0 + 0.15, deck + 1, -17)), steel(box(26, deck, z1 - 0.15, x1, deck + 1, z1)));
  return out;
}

function garage(): Box[] {
  const { x0, x1, z0, z1, ceiling, roof } = COMPOUND.garage;
  const front = z0 + 0.4;
  return [
    box(x0, ceiling, z0, x1, ceiling + 0.15, z1, "ceiling"),
    wall(x0, ceiling + 0.15, z0, x1, roof, z1),
    // front: two open bays (x 12..17 and 26..31) either side of a shut roller door
    wall(x0, 0, z0, 12, ceiling, front), wall(17, 0, z0, 19, ceiling, front), wall(24, 0, z0, 26, ceiling, front), wall(31, 0, z0, x1, ceiling, front),
    paint(box(19, 0, z0 + 0.1, 24, 3.8, front), "corrugated"), wall(19, 3.8, z0, 24, ceiling, front),
    wall(12, 3.8, z0, 17, ceiling, front), wall(26, 3.8, z0, 31, ceiling, front),
    // west side: one breakable leaf
    wall(x0, 0, front, x0 + 0.4, ceiling, 16.5), wall(x0, 0, 19, x0 + 0.4, ceiling, z1), wall(x0, 3, 16.5, x0 + 0.4, ceiling, 19),
    leaf(x0 + 0.05, 16.5, x0 + 0.35, 19, 3),
    ...stair(x0, 21, 24, roof, -1, 5, 1.6),
  ];
}

export function compoundLevel(): Level {
  const { x0, x1, z0, z1, bunkerX, roof, yardWall, tower: t, garage: g } = COMPOUND;
  // the yard's wall is 3 m (the chain-link above it is drawn only); round the bunker it rises to a 1 m roof parapet
  const outer = fence(x0, x1, z0, z1, yardWall, "bunker").flatMap((b): Box[] => {
    if (b.max.x <= x0) return [{ ...b, drawTop: roof + 1 }];
    if (b.min.x >= x1) return [b];
    return [{ ...b, max: { ...b.max, x: bunkerX }, drawTop: roof + 1 }, { ...b, min: { ...b.min, x: bunkerX } }];
  });
  const spawns = [v(-30, 0, -20), v(-30, 0, 20), v(-30.5, 0, 0), v(-6, 0, -21), v(-5, 0, 21), v(31.5, 0, 20), v(31, 0, -2), v(14, 0, -21.5)];
  const centre = v(4, 0, 0);
  const facing = (a: Vec3) => Math.atan2(-(centre.x - a.x), -(centre.z - a.z));
  return {
    id: "compound", name: "Dusk Compound", recommendedPlayers: 8,
    arena: { boxes: [
      box(x0 - 1, -1, z0 - 1, bunkerX, 0, z1 + 1, "floor"),
      paint(box(bunkerX, -1, z0 - 1, x1 + 1, 0, z1 + 1, "floor"), "asphalt"),
      ...outer, ...bunker(), ...tower(), ...garage(),
      // yard barriers: 1 m, hoppable
      paint(box(2, 0, 3, 2.8, 1, 9), "concrete"), paint(box(26, 0, 3, 26.8, 1, 9), "concrete"), paint(box(-5, 0, -8.4, -1.5, 1, -7.6), "concrete"),
    ], dummySpawns: [v(-15, 0, -20), v(-15, 0, 4), v(-26, 0, 12), v(6, 0, -14), v(18, g.roof, 20), v(25.5, t.deck, -21), v(20, 0, 9)] },
    spawn: spawns[0], spawnYaw: facing(spawns[0]), spawns, spawnYaws: spawns.map(facing),
    startWeapons: ["pistol", "shotgun"],
    pickups: [
      { weapon: "sniper", pos: v(26, t.deck, -17) }, { weapon: "copter", pos: v(22, g.roof, 19) },
      { weapon: "sakura", pos: v(-16, roof, 0) }, { weapon: "rocket", pos: v(13, CONTAINER_TOP, 2) },
      { weapon: "reaper", pos: v(PYRAMID.x, PYRAMID.top, PYRAMID.z) }, { weapon: "axe", pos: v(-15, 0, -9) },
      { weapon: "shield", pos: v(22, 0, 10.5) },
      // rare supplies: under the tower's legs, and mid-corridor between two doors
      { weapon: "grenade", pos: v(28, 0, -19) }, { weapon: "health", pos: v(-15, 0, 9) },
    ], dummiesFight: true, dummyRespawn: 6, seed: 131, outdoor: true, designedSupplies: true,
    // bots: both sides of every doorway, the store-room gaps, the yard lanes and the garage bays
    nav: [...COMPOUND.doors.flatMap((z) => [v(-14.5, 0, z), v(-7, 0, z)]), v(-22, 0, -16), v(-22, 0, 16), v(-22, 0, 0),
      v(-27, 0, -8), v(-27, 0, 8), v(-27, 0, -3.5), v(-27, 0, 3.5), v(-1, 0, -15), v(6, 0, -5), v(-1, 0, 0), v(6, 0, 11), v(8, 0, 17.7),
      v(12.5, 0, 17.7), v(14.5, 0, 11), v(28.5, 0, 11.5), v(28.5, 0, 17), v(29.5, 0, 0), v(22, 0, -13), v(21, 0, -20), v(8, 0, -21)],
  };
}
// ---------------------------------------------------------------------------
// End of levelCompound.ts
// ---------------------------------------------------------------------------
