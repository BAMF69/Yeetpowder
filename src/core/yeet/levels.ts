// ---------------------------------------------------------------------------
// levels.ts
// Purpose : The toy's levels as data: the room (collision boxes), where you start, which guns you start with, gun
//           pickups lying in the level, and whether the dummies fight back.
//             sandbox -> the original test room: every gun, dummies just stand there (Sandbox on the menu)
//             fight   -> "Fight Back": dummies shoot at you; you start with the Pea Pistol and Boomstick, the Spin
//                        Doctor lies on the ground, the Gatling Copter waits on an 11 m tower only a Boomstick launch
//                        reaches (Play on the menu)
//             island, industrial, junkyard -> the new levels (levelsOutdoor.ts)
// Usage   : const sim = new YeetSim(TUNING, fightLevel());   levelById("sandbox")
// Notes   : No three import. The tower height is checked by tests/yeetSim.test.ts: a Boomstick floor launch must
//           clear it and the Pea Pistol must not (from the floor or from the highest crate).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { box, room, testRoom, type Arena } from "./arena";
import type { WeaponId } from "./tuning";
import type { Vec3 } from "./vec";
import { sceneryBoxes, type SceneryPlacement } from "./scenery";
import { industrialScenery } from "./sceneryIndustrial";
import { junkyardScenery } from "./sceneryJunkyard";
import { islandScenery } from "./sceneryIsland";
import { coliseumScenery, roomScenery } from "./sceneryLandmarks";
import { industrialLevel, islandLevel, junkyardLevel } from "./levelsOutdoor";
import { industrialPartyLevel, islandPartyLevel, junkyardPartyLevel, PARTY_LEVELS } from "./levelsParty";
import { coliseumLevel } from "./levelColiseum";
import { compoundLevel } from "./levelCompound";
import { compoundScenery } from "./sceneryCompound";

export type LevelId = "sandbox" | "fight" | "duel" | "island" | "industrial" | "junkyard" | "coliseum" | "compound" | (typeof PARTY_LEVELS)[number];

/** Arenas with one layout for every room size (the others have a duel map and a "-party" map). */
export const ONE_LAYOUT_LEVELS = ["coliseum", "compound"] as const satisfies readonly LevelId[];
/** Every arena with eight spawns, in the order Quick Play rotates through them. */
export const EIGHT_SPAWN_LEVELS = [...PARTY_LEVELS, ...ONE_LAYOUT_LEVELS] as const;

/** The new levels a bot match can be played on (?bot=easy&level=island): no dummies then, just the two of you. */
export const BOT_LEVELS: LevelId[] = ["island", "industrial", "junkyard", ...ONE_LAYOUT_LEVELS, ...PARTY_LEVELS];

export interface Pickup {
  weapon: WeaponId | "health";
  /** A second health pack the designer placed on purpose: kept alongside the one every level has. */
  extra?: boolean;
  pos: Vec3;
}

export interface Level {
  scenery?: SceneryPlacement[];
  id: LevelId;
  name: string;
  /** Layout capacity; the online lobby's player limit is configured separately. */
  recommendedPlayers?: number;
  /** Ring Out: hits and blasts still push players, but only leaving the arena knocks them out. */
  infiniteHp?: boolean;
  healthRespawn?: number;
  /** Practice rooms can turn off HP damage without changing knockback scaling. */
  invincible?: boolean;
  arena: Arena;
  spawn: Vec3;
  spawnYaw: number;
  /** Multiplayer: one spawn (and facing) per player slot; player 1 falls back to spawn/spawnYaw. */
  spawns?: Vec3[];
  spawnYaws?: number[];
  startWeapons: WeaponId[];
  /** Training revives at the current position with the player's current loadout. */
  reviveInPlace?: boolean;
  /** The player can respawn immediately on request and stays down until they do. */
  manualRespawn?: boolean;
  pickups: Pickup[];
  dummiesFight: boolean;
  /** Seconds a knocked-out dummy stays down. */
  dummyRespawn: number;
  /** Seed for the run's chance rolls (run-and-gun tumbles): same seed + same inputs = same run. */
  seed: number;
  /** Open sky above (no ceiling over at least part of it): the renderer draws a sky and sunlight. */
  outdoor?: boolean;
  /** Radial player collision above an open arena wall. */
  playerBoundaryRadius?: number;
  /** Water at this height: falling below it is a knockout (Shark Island; hazards.ts, the sim's eaten rule). */
  water?: { y: number };
  /** Procedural set dressing drawn by props.ts (the crusher's machinery); reviewed models live in `scenery`. */
  decor?: Decor[];
  /**
   * The map declares its own grenade, health pack and shield (a level designer placed them for this layout):
   * levelById validates them instead of searching for spots, and fails loudly if they break the supply rules.
   */
  designedSupplies?: boolean;
  /** Ground points bots route through when walls block the straight walk (doorways, lane mouths): botNav.ts. */
  nav?: Vec3[];
}

export interface Decor {
  kind: "palm" | "rock" | "crane" | "crusher";
  pos: Vec3;
  yaw?: number;
  scale?: number;
}

export function sandboxLevel(): Level {
  return {
    id: "sandbox", name: "Sandbox", arena: testRoom(), spawn: { x: 0, y: 0, z: 14 }, spawnYaw: 0,
    startWeapons: ["pistol", "shotgun", "sniper", "copter", "reaper", "sakura", "rocket", "axe", "grenade", "shield"], // every weapon, for testing
    pickups: [], dummiesFight: false, dummyRespawn: 2.5,
    seed: 1,
  };
}

/** The Gatling tower's top (m). Pea Pistol max reach from the highest crate stays well below (tests). */
export const TOWER_TOP = 11;

export function fightLevel(): Level {
  const half = 25; // a 50 x 50 m room
  return {
    id: "fight", name: "Fight Back",
    arena: {
      boxes: [
        ...room(half),
        box(-4, 0, -4, 4, TOWER_TOP, 4), // the Gatling tower: only a Boomstick floor launch gets you up
        box(-14, 0, 8, -6, 1.4, 9), // low cover walls (crouch-high: you can hop them)
        box(6, 0, 8, 14, 1.4, 9),
        box(-21, 0, -12, -19, 2, -4),
        box(19, 0, -14, 21, 2, -6),
        box(14, 0, -22, 22, 1.2, -21), // the wall in front of the Spin Doctor
        box(-16, 0, -22, -11, 2.5, -17), // crate stack (the highest crate: 2.5 m)
        box(9, 0, 14, 12, 1.6, 17), // crates near the start
        box(-12, 0, 15, -9, 1.6, 18),
      ],
      dummySpawns: [
        { x: -14, y: 2.5, z: -20 }, // on the crate stack
        { x: 14, y: 0, z: -12 },
        { x: -18, y: 0, z: 2 },
        { x: 17, y: 0, z: 2 },
        { x: 0, y: 0, z: -18 },
        { x: 2, y: TOWER_TOP, z: 2 }, // guarding the Gatling on the tower
      ],
    },
    spawn: { x: 0, y: 0, z: 21 },
    spawnYaw: 0,
    startWeapons: ["pistol", "shotgun"],
    pickups: [
      { weapon: "sniper", pos: { x: 18, y: 0, z: -23 } }, // on the ground, behind the far wall
      { weapon: "copter", pos: { x: -1.5, y: TOWER_TOP, z: -1.5 } }, // on the tower
      { weapon: "reaper", pos: { x: -22.5, y: 0, z: -1 } }, // rare gunblades on the flanks, near dummies
      { weapon: "sakura", pos: { x: 22.5, y: 0, z: -1 } },
    ],
    dummiesFight: true,
    dummyRespawn: 6,
    seed: 7,
  };
}

/**
 * The vertical slice's duel room (2 players, no dummies): 30 x 30 m, a low wall across the middle for cover, a 4 m
 * ledge in two corners to flip onto, crates to bonk. Start with the three standard guns; both gunblades lie on the
 * flanks and the Gatling Copter on a pedestal in the middle (slice decisions 4 and 7).
 */
export function duelLevel(): Level {
  return {
    id: "duel", name: "Duel",
    arena: {
      boxes: [
        ...room(15),
        box(-6, 0, -0.5, -1.5, 1.4, 0.5), // the low wall across the middle, with a gap at the centre
        box(1.5, 0, -0.5, 6, 1.4, 0.5),
        box(-0.8, 0, -0.8, 0.8, 1.2, 0.8), // the Gatling pedestal in the gap
        box(-15, 0, -15, -10, 4, -10), // corner ledges (4 m)
        box(10, 0, 10, 15, 4, 15),
        box(8, 0, -9, 10, 1.6, -7), // crates
        box(-10, 0, 7, -8, 1.6, 9),
      ],
      dummySpawns: [],
    },
    // both in the clear west lane (past the low wall's end): any line through the centre is blocked by the pedestal
    spawn: { x: -7.5, y: 0, z: 12 }, spawnYaw: 0,
    spawns: [{ x: -7.5, y: 0, z: 12 }, { x: -7.5, y: 0, z: -12 }],
    spawnYaws: [0, Math.PI], // facing each other down the lane
    startWeapons: ["pistol", "shotgun", "sniper"],
    pickups: [
      { weapon: "copter", pos: { x: 0, y: 1.2, z: 0 } },
      { weapon: "reaper", pos: { x: -13, y: 0, z: 2 } },
      { weapon: "sakura", pos: { x: 13, y: 0, z: -2 } },
    ],
    dummiesFight: false, dummyRespawn: 6, seed: 3,
  };
}

function baseLevelById(id: string | null | undefined): Level {
  switch (id) {
    case "sandbox": return sandboxLevel();
    case "duel": return duelLevel();
    case "island": return islandLevel();
    case "industrial": return industrialLevel();
    case "junkyard": return junkyardLevel();
    case "island-party": return islandPartyLevel();
    case "industrial-party": return industrialPartyLevel();
    case "junkyard-party": return junkyardPartyLevel();
    case "coliseum": return coliseumLevel();
    case "compound": return compoundLevel();
    default: return fightLevel();
  }
}

/** The reviewed scenery for a level (sceneryIndustrial/Junkyard/Island.ts; sceneryLandmarks.ts for the rooms and the Coliseum). */
export function sceneryFor(id: string): SceneryPlacement[] {
  const party = id.endsWith("-party");
  if (id.startsWith("industrial")) return industrialScenery(party);
  if (id.startsWith("junkyard")) return junkyardScenery(party);
  if (id.startsWith("island")) return islandScenery(party);
  if (id === "coliseum") return coliseumScenery();
  if (id === "compound") return compoundScenery();
  return roomScenery(id);
}

/** Rare supplies stay more than this far (m, on the ground plane) from every spawn. */
export const RARE_SPAWN_CLEARANCE = 6;

export function isClearSupplyGround(arena: Arena, p: Vec3): boolean {
  return arena.boxes.some((b) => b.max.y <= p.y + 0.05 && Math.abs(b.max.y - p.y) < 0.1 && p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z)
    && !arena.boxes.some((b) => b.max.y > p.y + 0.1 && b.min.y < p.y + 1.7 && b.min.x < p.x + 0.5 && b.max.x > p.x - 0.5 && b.min.z < p.z + 0.5 && b.max.z > p.z - 0.5);
}

export function levelById(id: string | null | undefined): Level {
  const level = baseLevelById(id);
  const scenery = sceneryFor(level.id);
  if (scenery.length) {
    level.scenery = scenery;
    level.arena.boxes.push(...level.scenery.flatMap(sceneryBoxes));
  }
  if (level.id === "sandbox") return level;
  const spawns = level.spawns ?? [level.spawn];
  const clear = (p: Vec3) => isClearSupplyGround(level.arena, p);
  const farFromSpawns = (p: Vec3) => spawns.every((s) => Math.hypot(p.x - s.x, p.z - s.z) > RARE_SPAWN_CLEARANCE);
  // Shotguns remain starter gear. One grenade and one health pack (the first declared of each), plus any marked extra.
  const firstOf = (w: Pickup["weapon"]) => level.pickups.find((p) => p.weapon === w);
  const declared = { grenade: firstOf("grenade"), health: firstOf("health"), shield: firstOf("shield") };
  level.pickups = level.pickups.filter((p) => p.weapon !== "shotgun" && (!(p.weapon in declared) || declared[p.weapon as keyof typeof declared] === p || p.extra));
  if (level.designedSupplies) {
    // A designed layout: check the designer's spots rather than moving them (fail loudly, levels are data).
    for (const [w, p] of Object.entries(declared)) {
      if (!p) throw new Error(`${level.id}: designed supplies need a ${w} pickup`);
      if (!clear(p.pos)) throw new Error(`${level.id}: ${w} at ${JSON.stringify(p.pos)} is not on clear, solid ground`);
      if (w !== "shield" && !farFromSpawns(p.pos)) throw new Error(`${level.id}: ${w} must be > ${RARE_SPAWN_CLEARANCE} m from every spawn`);
    }
  } else {
    // Older maps: find spots near the layout's existing pickups, as before the 2026-11-26 level pass.
    level.pickups = level.pickups.filter((p) => p.weapon !== "health" && p.weapon !== "shield");
    const nearby = (p: Vec3) => Array.from({ length: 8 }, (_, i) => ({ x: p.x + Math.sin(i * Math.PI / 4) * 3, y: p.y, z: p.z + Math.cos(i * Math.PI / 4) * 3 })).find(clear);
    const shield = nearby(spawns[1] ?? level.spawn); if (shield) level.pickups.push({ weapon: "shield", pos: shield });
    const centre = { x: spawns.reduce((sum, p) => sum + p.x, 0) / spawns.length, z: spawns.reduce((sum, p) => sum + p.z, 0) / spawns.length };
    const anchors = [...level.pickups].sort((a, b) => Math.hypot(a.pos.x - centre.x, a.pos.z - centre.z) - Math.hypot(b.pos.x - centre.x, b.pos.z - centre.z));
    const rareSpot = () => anchors.flatMap(({ pos: p }) => Array.from({ length: 8 }, (_, i) => ({ x: p.x + Math.sin(i * Math.PI / 4) * 3, y: p.y, z: p.z + Math.cos(i * Math.PI / 4) * 3 })))
      .find((p) => clear(p) && farFromSpawns(p) && level.pickups.every((s) => Math.hypot(p.x - s.pos.x, p.z - s.pos.z) > 2.5));
    if (!declared.grenade) { const pos = rareSpot(); if (pos) level.pickups.push({ weapon: "grenade", pos }); }
    const health = rareSpot(); if (health) level.pickups.push({ weapon: "health", pos: health });
  }
  // Party maps: one ordinary weapon near each spawn (pickup starvation fix), found against the final colliders.
  if (level.recommendedPlayers === 8) {
    const nearby = (p: Vec3) => Array.from({ length: 8 }, (_, i) => ({ x: p.x + Math.sin(i * Math.PI / 4) * 3, y: p.y, z: p.z + Math.cos(i * Math.PI / 4) * 3 }))
      .find((q) => clear(q) && level.pickups.every((s) => Math.hypot(q.x - s.pos.x, q.z - s.pos.z) > 1.5));
    spawns.forEach((p, i) => { const pos = nearby(p); if (pos) level.pickups.push({ weapon: ["sniper", "rocket", "copter", "reaper"][i % 4] as WeaponId, pos }); });
  }
  return level;
}
