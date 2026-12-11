// Shared, validated room settings. Quick Play's eight combatants are a rule, not a UI default.
import { levelById, type LevelId } from "../core/yeet/levels";
import { PARTY_LEVELS } from "../core/yeet/levelsParty";

export type MatchMode = "kills" | "lives" | "timed" | "ringout";
export type Dummies = "none" | "still" | "fight";
export interface RoomOptions {
  waitForHost?: boolean;
  botSkill?: "mixed" | "easy" | "medium" | "hard";
  /** With botSkill "mixed": the skills the bots take turns in. Unset: easy and medium. */
  botMix?: ("easy" | "medium" | "hard")[];
  level: LevelId;
  practice?: "sandbox" | "tutorial";
  invincible?: boolean;
  /** Target dummies on the map: standing ones, or ones that shoot back (Fight Back's). Unset: Sandbox has standing ones. */
  dummies?: Dummies;
  capacity: number;
  visibility: "public" | "private";
  botFill: boolean;
  mode: MatchMode;
  scoreLimit: number;
  lives: number;
  minutes: number;
  /**
   * How many bots play, whoever joins (TV couch, ADR 0010); unset = bots fill every seat no human holds (botFill).
   * Bots sit in the highest seats, so joining humans take empty seats first and the bot count stays.
   */
  botCount?: number;
}
export const DEFAULT_ROOM: RoomOptions = { level: "industrial-party", capacity: 8, visibility: "private",
  botFill: true, mode: "kills", scoreLimit: 10, lives: 5, minutes: 5 };
const LEVELS: LevelId[] = ["duel", "island", "industrial", "junkyard", "coliseum", ...PARTY_LEVELS];
const integer = (v: unknown, fallback: number, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback;

export function roomOptions(raw: Partial<RoomOptions> = {}): RoomOptions {
  const p = raw && typeof raw === "object" ? raw : {};
  const practice = p.practice === "sandbox" || p.practice === "tutorial" ? p.practice : undefined;
  const dummies = p.dummies === "still" || p.dummies === "fight" || p.dummies === "none" ? p.dummies : undefined;
  const targets = dummies === "still" || dummies === "fight";
  if (practice) return {
    ...(dummies ? { dummies } : {}), ...(p.waitForHost === true ? { waitForHost: true } : {}),
    ...DEFAULT_ROOM, visibility: "private", capacity: integer(p.capacity, 4, 2, 8), level: "sandbox", botFill: false,
    practice, invincible: practice === "tutorial" || p.invincible === true,
  };
  const capacity = integer(p.capacity, DEFAULT_ROOM.capacity, 2, 8);
  let level = LEVELS.includes(p.level as LevelId) ? p.level! : DEFAULT_ROOM.level;
  if (capacity > 2 && level !== "coliseum" && !PARTY_LEVELS.includes(level as typeof PARTY_LEVELS[number])) {
    level = level === "island" ? "island-party" : level === "junkyard" ? "junkyard-party" : "industrial-party";
  }
  const mode: MatchMode = ["kills", "lives", "timed", "ringout"].includes(p.mode ?? "") ? p.mode! : "kills";
  const botCount = typeof p.botCount === "number" && Number.isFinite(p.botCount) ? integer(p.botCount, 0, 0, capacity - 1) : undefined;
  const botFill = botCount !== undefined ? botCount > 0 : typeof p.botFill === "boolean" ? p.botFill : true;
  if (mode === "ringout" && !levelById(level).water) level = capacity > 2 ? "island-party" : "island";
  const botMix = (["easy", "medium", "hard"] as const).filter((skill) => Array.isArray(p.botMix) && p.botMix.includes(skill));
  const mixes = botMix.length > 0 && p.visibility !== "public" && !["easy", "medium", "hard"].includes(p.botSkill ?? "");
  return { ...(mixes ? { botMix } : {}), level, capacity, mode, visibility: p.visibility === "public" && capacity === 8 && botFill && mode !== "lives" && !targets ? "public" : "private",
    ...(targets ? { dummies } : {}),
    botSkill: p.visibility === "public" ? "mixed" : ["easy", "medium", "hard"].includes(p.botSkill ?? "") ? p.botSkill : "mixed",
    botFill,
    ...(p.waitForHost === true && p.visibility !== "public" ? { waitForHost: true } : {}),
    scoreLimit: integer(p.scoreLimit, 10, 1, 100), lives: integer(p.lives, 5, 1, 20), minutes: integer(p.minutes, 5, 1, 30),
    ...(botCount !== undefined ? { botCount } : {}) };
}

export function quickOptions(level: LevelId = "industrial-party"): RoomOptions {
  return roomOptions({ ...DEFAULT_ROOM, level, capacity: 8, visibility: "public", botFill: true, mode: "kills" });
}

/** How many dummies an arena gets: the same five as Fight Back and the Sandbox. */
const DUMMY_COUNT = 5;

/** Dummies stand where pickups lie (reachable ground on every map), spread across the list; spawns if there are none. */
function dummySpots<T extends { x: number; y: number; z: number }>(pickups: readonly T[], spawns: readonly T[]): T[] {
  const spots = pickups.length ? pickups : spawns;
  const n = Math.min(DUMMY_COUNT, spots.length);
  return Array.from({ length: n }, (_, i) => ({ ...spots[Math.floor((i + 0.5) * spots.length / n)] }));
}

export function roomLevel(options: RoomOptions) {
  const level = levelById(options.level);
  if (options.practice) {
    level.name = options.practice === "tutorial" ? "Tutorial" : "Sandbox";
    level.invincible = !!options.invincible;
    level.spawns = Array.from({ length: options.capacity }, (_, i) => ({ x: (i % 4 - 1.5) * 2, y: 0, z: 14 + Math.floor(i / 4) * 2 }));
    if (options.dummies === "none") level.arena.dummySpawns = [];
    level.dummiesFight = options.dummies === "fight";
    return level;
  }
  const targets = options.dummies === "still" || options.dummies === "fight";
  level.arena.dummySpawns = targets ? dummySpots(level.pickups.map((p) => p.pos), level.spawns ?? []) : [];
  level.dummiesFight = options.dummies === "fight";
  level.infiniteHp = options.mode === "ringout";
  return level;
}

export interface MatchStatus {
  nextRoundIn?: number;
  launching?: boolean;
  phase: "waiting" | "playing" | "finished";
  elapsed: number;
  remaining: number;
  lives: number[];
  winners: number[];
}
