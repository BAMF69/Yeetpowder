// ---------------------------------------------------------------------------
// operatorMoves.ts
// Purpose : The operator body clips as rules the sim can use (no three.js): which get-ups a tumble can end in, how
//           long each takes, and the pick. Two kinds: "hit" (thrown by someone else, 1-1.5 s) and "self" (your own
//           run-and-gun tumble, about 0.5 s). The clips themselves are drawn by src/game/yeet/clipLayer.ts.
// Usage   : const i = pickGetUp(seed, "hit")       // index into GET_UPS, or -1 when that kind has no weight
//           getUpSeconds(i)                         // how long it keeps you down (s, at its speed)
//           getUpClipTime(i, elapsed)               // where in the source clip to be (s)
// Notes   : Data: data/operator_moves.json (tuned in the Animation Lab). The pick takes a seed instead of the sim's
//           random stream so adding get-ups does not shift every later tumble roll in a replay.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import moves from "../../../data/operator_moves.json";

export type LyingPose = "back" | "front" | "side" | "sit" | "kneel" | "crouch";
/** Why you went down: thrown by someone else, or your own fault (run-and-gun). */
export type TumbleCause = "hit" | "self";

export interface GetUp {
  id: string;
  for: TumbleCause;
  /** Which source file the clip is in (MOVE_SOURCES); "meshy" when missing. */
  src?: string;
  clip: string;
  from: LyingPose;
  start: number;
  end: number;
  speed: number;
  weight: number;
}

export interface LocoClip { clip: string; speed: number; src?: string }
export interface MoveSource {
  file: string;
  out: string;
  /** Its baked file is gitignored, never committed (Mixamo's license; the repo is public): lab only for now. */
  local?: boolean;
}

export const MOVE_SOURCES: Readonly<Record<string, MoveSource>> = moves.sources;
export const DEFAULT_SOURCE = "meshy";
export const LOCOMOTION: { walk: LocoClip; run: LocoClip } = moves.locomotion;
export const GET_UPS: readonly GetUp[] = moves.getUps as GetUp[];

/** The source a clip reference reads from. */
export const sourceOf = (x: { src?: string }): string => x.src ?? DEFAULT_SOURCE;

/** How long get-up i keeps you down (s). */
export function getUpSeconds(i: number, list: readonly GetUp[] = GET_UPS): number {
  const g = list[i];
  return g ? Math.max(0.1, (g.end - g.start) / Math.max(0.05, g.speed)) : 0;
}

/** Where in its source clip get-up i is after `elapsed` s (clamped to its trim). */
export function getUpClipTime(i: number, elapsed: number, list: readonly GetUp[] = GET_UPS): number {
  const g = list[i];
  if (!g) return 0;
  return Math.min(g.end, g.start + Math.max(0, elapsed) * g.speed);
}

/** A get-up of the given kind chosen by weight from a seed (any integer). -1 when that kind has nothing on. */
export function pickGetUp(seed: number, kind: TumbleCause = "self", list: readonly GetUp[] = GET_UPS): number {
  const w = (g: GetUp) => (g.for === kind ? Math.max(0, g.weight) : 0);
  const total = list.reduce((s, g) => s + w(g), 0);
  if (total <= 0) return -1;
  // integer hash -> [0, 1): the same seed always picks the same get-up
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  let r = ((h >>> 0) / 4294967296) * total;
  for (let i = 0; i < list.length; i++) {
    r -= w(list[i]);
    if (r < 0 && w(list[i]) > 0) return i;
  }
  for (let i = list.length - 1; i >= 0; i--) if (w(list[i]) > 0) return i; // float rounding at the very top
  return -1;
}

// ---------------------------------------------------------------------------
// End of operatorMoves.ts
// ---------------------------------------------------------------------------
