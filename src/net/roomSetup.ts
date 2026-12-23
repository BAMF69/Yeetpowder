// ---------------------------------------------------------------------------
// roomSetup.ts
// Purpose : The rules behind the icon room-setup screens (Make a room, Bots, Couch): which map pictures and
//           modes can be picked together, what the "to win" stepper counts in each mode, and the RoomOptions a
//           finished pick turns into.
// Usage   : const d = { ...DEFAULT_DRAFT, family: "island", mode: "ringout" }; familyAllowed("coliseum", d.mode)
//           connectParty({ t: "create", options: draftOptions(d) }, ...)
// Notes   : No DOM (tested in tests/roomSetup.test.ts). roomOptions() still has the last word on every value;
//           these rules only grey out choices so the player never picks something that would be changed behind
//           their back. Replaces the old dropdown form's update() logic (partyScreen.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-26
// ---------------------------------------------------------------------------
import type { LevelId } from "../core/yeet/levels";
import { roomOptions, type Dummies, type MatchMode, type RoomOptions } from "./roomOptions";

export const MAP_FAMILIES = ["coliseum", "island", "industrial", "junkyard", "compound"] as const;
export type MapFamily = (typeof MAP_FAMILIES)[number];
/** Make a room also offers the two practice rooms among its map pictures. */
export const PRACTICE_MAPS = ["sandbox", "tutorial"] as const;
export type MapPick = MapFamily | (typeof PRACTICE_MAPS)[number];
export const MODES: readonly MatchMode[] = ["kills", "lives", "timed", "ringout"];
export type BotSkillPick = "easy" | "medium" | "hard" | "mixed";

/** The stepper under the mode: what it counts and its stops. */
export const GOAL: Record<MatchMode, { key: "scoreLimit" | "lives" | "minutes"; values: readonly number[]; icon: string }> = {
  kills: { key: "scoreLimit", values: [5, 10, 15, 20, 30, 50], icon: "trophy" },
  ringout: { key: "scoreLimit", values: [5, 10, 15, 20, 30, 50], icon: "trophy" },
  lives: { key: "lives", values: [1, 3, 5, 10], icon: "heart" },
  timed: { key: "minutes", values: [1, 3, 5, 10, 15], icon: "clock" },
};

export interface Draft {
  family: MapPick;
  dummies: Dummies;
  /** Sandbox only. */
  invincible: boolean;
  mode: MatchMode;
  /** Seats in the room, you included (2–8). */
  capacity: number;
  scoreLimit: number;
  lives: number;
  minutes: number;
  visibility: "private" | "public";
  botFill: boolean;
  botSkill: BotSkillPick;
  /** The skills in play while botSkill is "mixed". */
  botMix: BotLevel[];
}

export const BOT_LEVELS = ["easy", "medium", "hard"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];

/**
 * A tap on one of the four skill boxes: Easy/Medium/Hard pick that one; Mix lights Easy + Medium, and while it is on
 * those three boxes switch skills in and out of the mix. Down to one skill, Mix goes off.
 */
export function pickSkill(d: Pick<Draft, "botSkill" | "botMix">, tapped: BotSkillPick): Pick<Draft, "botSkill" | "botMix"> {
  if (tapped === "mixed") return { botSkill: "mixed", botMix: ["easy", "medium"] };
  if (d.botSkill !== "mixed") return { botSkill: tapped, botMix: d.botMix };
  const next = BOT_LEVELS.filter((k) => d.botMix.includes(k) !== (k === tapped));
  return { botSkill: next.length === 1 ? next[0] : "mixed", botMix: next };
}

/** Is this skill box lit? */
export function skillOn(d: Pick<Draft, "botSkill" | "botMix">, box: BotSkillPick): boolean {
  return d.botSkill === box || (d.botSkill === "mixed" && box !== "mixed" && d.botMix.includes(box));
}

export const DEFAULT_DRAFT: Draft = { family: "industrial", mode: "kills", capacity: 8, scoreLimit: 10, lives: 5, minutes: 5,
  visibility: "private", botFill: true, botSkill: "mixed", botMix: ["easy", "medium"], dummies: "none", invincible: false };

/** The level a picture stands for: rooms over two seats need an eight-spawn layout. */
export function levelFor(family: MapPick, capacity: number): LevelId {
  if (isPractice(family)) return "sandbox";
  if (family === "coliseum" || family === "compound") return family;
  return (capacity > 2 ? `${family}-party` : family) as LevelId;
}

/** Does this map have a small duel layout as well as an eight-spawn one? */
export const hasTwoSizes = (family: MapPick): boolean => levelFor(family, 2) !== levelFor(family, 8);

export function isPractice(family: MapPick): family is (typeof PRACTICE_MAPS)[number] {
  return family === "sandbox" || family === "tutorial";
}

/** Ring Out needs water to knock people into: only Shark Island has it. */
export function familyAllowed(family: MapPick, mode: MatchMode): boolean {
  return mode !== "ringout" || family === "island" || isPractice(family); // practice rooms have no match rules
}

/** Public rooms are Quick Play rooms: eight seats, bots filling gaps, no elimination. */
export function publicAllowed(d: Pick<Draft, "capacity" | "botFill" | "mode"> & Partial<Pick<Draft, "family" | "dummies">>): boolean {
  return d.capacity === 8 && d.botFill && d.mode !== "lives" && (!d.family || !isPractice(d.family)) && (!d.dummies || d.dummies === "none");
}

/** Brings a draft back inside the rules after one choice changed (the changed choice wins). */
export function settle(d: Draft): Draft {
  const out = { ...d };
  if (!familyAllowed(out.family, out.mode)) out.family = "island";
  if (!publicAllowed(out)) out.visibility = "private";
  return out;
}

export function draftOptions(d: Draft): RoomOptions {
  const s = settle(d);
  if (isPractice(s.family)) return roomOptions({ practice: s.family, capacity: s.capacity, invincible: s.invincible,
    dummies: s.family === "sandbox" ? s.dummies : undefined });
  return roomOptions({ level: levelFor(s.family, s.capacity), capacity: s.capacity, mode: s.mode, scoreLimit: s.scoreLimit,
    lives: s.lives, minutes: s.minutes, visibility: s.visibility, botFill: s.botFill, botSkill: s.botSkill, botMix: s.botMix, dummies: s.dummies });
}

// ---------------------------------------------------------------------------
// End of roomSetup.ts
// ---------------------------------------------------------------------------
