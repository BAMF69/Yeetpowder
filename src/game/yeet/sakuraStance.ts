// ---------------------------------------------------------------------------
// sakuraStance.ts
// Purpose : Third person: the hips and feet under the Sakura's cuts - they turn into each swing, sink, and step, so
//           the arm isn't doing it alone.
// Usage   : const s = sakuraStance(cut, since, swing)   // null when no cut is posing
// Notes   : hips = yaw (rad, + toward the figure's left); crouch and stride are leg angles (rad); stride + puts the
//           left foot forward. drop keeps the longer leg's foot on the floor.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import { sakuraCutWeights } from "../../core/yeet/sakuraCombo";

/** [hips yaw, crouch, stride] in degrees: guard, then where each cut ends. */
const ENDS: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [28, 16, -18], // 1: turned left, right foot stepped in
  [-26, 8, 14], // 2: unwound to the right, rising
  [26, 24, -20], // 3: down with the cut
  [-26, 8, 16], // 4: up and open
  [30, 30, -22], // 5: deep, loading the spin
  [-24, 4, 18], // 6: risen out of the spin
];
/** Extra sink at the middle of each cut (degrees of leg angle). */
const DIP = [10, 6, 8, 6, 8, 18];

export interface Stance { hips: number; crouch: number; stride: number }

export function sakuraStance(cut: number, since: number, swing: number): Stance | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const at = (i: number) => w.from * ENDS[cut - 1][i] + w.mid * (ENDS[cut - 1][i] + ENDS[cut][i]) / 2 + w.to * ENDS[cut][i];
  const rad = Math.PI / 180;
  return { hips: at(0) * rad, crouch: Math.max(0, at(1) + w.mid * DIP[cut - 1]) * rad, stride: at(2) * rad };
}
