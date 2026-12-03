// ---------------------------------------------------------------------------
// catalog.ts
// Purpose : Animation Lab: one list of everything that can be played, imported clips and the game's code moves,
//           with the few questions the page asks of any of them (how long, which views, where to take the still).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import type { WeaponId } from "../core/yeet/tuning";
import type { AnimationGap } from "./gaps";
import type { ClipEntry } from "./library";
import type { ProceduralEntry } from "./procedural";

export type PlayableEntry = ClipEntry | ProceduralEntry;
export type LabEntry = PlayableEntry | AnimationGap;
export type LabView = "tp" | "fp";

export function durationOf(e: PlayableEntry, weapon: WeaponId): number {
  return e.kind === "clip" ? e.duration : e.duration(weapon);
}

/** Which views can show it: clips both (first person from the head), code moves as written. */
export function viewsOf(e: LabEntry): { tp: boolean; fp: boolean } {
  if (e.kind === "clip") return { tp: true, fp: true };
  if (e.kind === "gap") return { tp: false, fp: false };
  return { tp: !!e.tp, fp: !!e.fp };
}

/** The moment the card's still is taken. */
export function thumbTime(e: PlayableEntry, weapon: WeaponId): number {
  return durationOf(e, weapon) * (e.kind === "clip" ? 0.4 : e.thumbAt);
}

/** The card's section heading. */
export function sectionOf(e: LabEntry): string {
  if (e.kind === "clip") return `Imported: ${e.group}`;
  if (e.kind === "gap") return `Needs animation: ${e.group}`;
  return e.tp ? "Game: third person" : "Game: first person only";
}

/** Lower-case text the search box matches. */
export function searchText(e: LabEntry): string {
  const detail = e.kind === "clip" ? [e.file] : [e.blurb, ...(e.weapons ?? [])];
  return [e.name, sectionOf(e), ...detail].join(" ").toLowerCase();
}

export function weaponFor(e: LabEntry, weapon: WeaponId): WeaponId {
  if (e.kind === "clip" || !e.weapons || e.weapons.includes(weapon)) return weapon;
  return e.weapons[0] ?? weapon;
}
