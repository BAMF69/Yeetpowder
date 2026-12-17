// ---------------------------------------------------------------------------
// botPersonas.ts
// Purpose : Bot personas (BAMF69, 2026-12-16): bots that play like a certain kind of real player. Each has a silly
//           name it gives itself (a hint at how it plays), a kit of favourite weapons it goes and gets from the map,
//           the range it likes each one at, and when it goes looking for a health pack. Skill (easy, medium, hard)
//           still decides the hands (TUNING.bot.skills); the persona decides the taste.
//             sniper  Sniper King: Spin Doctor from far away, Reaper's Kick when someone gets close
//             boom    King Explosion (the noob tube): Rocket Launcher, Grenades, Kaboomerax up close
//             sword   Sword to a Gunfight: Yeet Shield raised while closing in, then the Six-Shot Sakura
// Usage   : new BotBrain(TUNING, slot, "medium", seed, "boom") ; botName("boom", seed, takenNames)
// Notes   : No three import. Data only: the brain (bot.ts) reads it. Names stay within the 20-character profile
//           limit (src/net/profile.ts). A kit weapon the map does not have is skipped (Industrial has no Kaboomerax).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import type { BotSkill } from "./bot";
import type { WeaponId } from "./tuning";

export type PersonaId = "sniper" | "boom" | "sword";
export const PERSONAS: readonly PersonaId[] = ["sniper", "boom", "sword"];

/** One favourite weapon: used while the target is between `min` and `max` m away, kept `hold` m from it. */
export interface KitEntry {
  weapon: WeaponId;
  min: number;
  max: number;
  hold: number;
}

/** Per skill: how much of the persona's craft it shows (0 = never, 1 = every time it can). */
export interface PersonaCraft {
  /** Sword: raise the shield while closing in. Sniper: scope in with the Spin Doctor. */
  guard: number;
  /** Sakura lunge (a shot in the swing's recovery), the Kaboomerax grenade slash. */
  tricks: number;
  /** Goes for a health pack when hp is below this fraction and it carries none. */
  healthSeek: number;
  /** m: how far it walks for a kit weapon or a health pack. */
  gearRange: number;
  /** Chance per decision (0.1 s) to Boomstick-launch toward a far kit weapon or health pack, like a player would. */
  gearLaunch: number;
}

export interface Persona {
  id: PersonaId;
  /** For menus and the ?debug view. */
  label: string;
  /** Gamer tags it picks from: a hint at how it plays. */
  names: readonly string[];
  /** Favourite weapons, first match wins for a range. Starter guns fill in until it has them. */
  kit: readonly KitEntry[];
  craft: Record<BotSkill, PersonaCraft>;
}

/** Shared craft scale: easy bots barely know their own playstyle, hard ones live it. */
const CRAFT = (guard: [number, number, number], tricks: [number, number, number]): Record<BotSkill, PersonaCraft> => ({
  easy: { guard: guard[0], tricks: tricks[0], healthSeek: 0.25, gearRange: 25, gearLaunch: 0.1 },
  medium: { guard: guard[1], tricks: tricks[1], healthSeek: 0.4, gearRange: 45, gearLaunch: 0.4 },
  hard: { guard: guard[2], tricks: tricks[2], healthSeek: 0.5, gearRange: 70, gearLaunch: 0.8 },
});

export const PERSONA_DATA: Record<PersonaId, Persona> = {
  sniper: {
    id: "sniper", label: "Sniper King",
    names: ["xX_NoScope_Xx", "CampingIsAStrategy", "SpinDoctorWho", "ScopeDogg", "OneShotWonder",
      "GrimReaperOfRoofs", "HeadshotHarold", "TopOfTheMapTim"],
    kit: [
      { weapon: "reaper", min: 0, max: 9, hold: 1.8 }, // someone got close: the scythe
      { weapon: "sniper", min: 9, max: 200, hold: 30 },
    ],
    craft: CRAFT([0.2, 0.7, 1], [0, 0.5, 1]),
  },
  boom: {
    id: "boom", label: "King Explosion",
    names: ["NoobTubeSupreme", "KaboomBoomer", "SplashDamageDad", "SelfDestructSally", "AxeMeLater",
      "ItWasTheSplash", "RocketJumpRick", "BOOM_HEADSHOT_jk"],
    kit: [
      { weapon: "axe", min: 0, max: 4, hold: 1.8 },
      { weapon: "grenade", min: 7, max: 22, hold: 14 },
      { weapon: "rocket", min: 7, max: 45, hold: 15 },
      { weapon: "axe", min: 7, max: 30, hold: 12 }, // aimed: the over-the-shoulder rocket
    ],
    craft: CRAFT([0, 0, 0], [0, 0.4, 0.9]),
  },
  sword: {
    id: "sword", label: "Sword to a Gunfight",
    names: ["BroughtASword", "SwordToAGunfight", "ShieldBro420", "SakuraSenpai", "ParryPotter", "NotEvenAGun",
      "MeleeOrDie", "BringItOnBlade"],
    kit: [
      { weapon: "sakura", min: 0, max: 5, hold: 1.5 },
      { weapon: "shield", min: 5, max: 200, hold: 1.5 }, // walks straight at you behind it
    ],
    craft: CRAFT([0.3, 0.75, 1], [0, 0.5, 1]),
  },
};

/** Park-Miller step, so a room's names replay with its seed. */
const roll = (seed: number) => ((Math.abs(Math.floor(seed)) % 2147483646) + 1) * 16807 % 2147483647;

/** The name a persona bot gives itself: seeded, and not one already `taken` in the room (falls back to a number). */
export function botName(persona: PersonaId, seed: number, taken: readonly string[] = []): string {
  const names = PERSONA_DATA[persona].names;
  const start = roll(seed) % names.length;
  for (let i = 0; i < names.length; i++) {
    const name = names[(start + i) % names.length];
    if (!taken.includes(name)) return name;
  }
  const base = names[start].slice(0, 17);
  for (let n = 2; ; n++) if (!taken.includes(`${base}${n}`)) return `${base}${n}`;
}

/**
 * Which persona fills a bot seat, or null for a plain bot: one of each persona per room (BAMF69, 2026-12-17), the
 * first free one from this seat's turn (offset by the room's seed, so maps vary who sits where).
 */
export function personaForSeat(slot: number, seed: number, inUse: readonly (PersonaId | null)[] = []): PersonaId | null {
  for (let k = 0; k < PERSONAS.length; k++) {
    const p = PERSONAS[(slot + k + Math.abs(Math.floor(seed))) % PERSONAS.length];
    if (!inUse.includes(p)) return p;
  }
  return null;
}

export const isPersona = (s: string | null | undefined): s is PersonaId => PERSONAS.includes(s as PersonaId);
