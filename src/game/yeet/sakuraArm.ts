// ---------------------------------------------------------------------------
// sakuraArm.ts
// Purpose : Third person: the Sakura's cuts as right-arm joint keys, so the shoulder and elbow do the swinging, the
//           wrist stays within human limits, and the sword simply follows the hand.
// Usage   : const j = sakuraArmJoints(cut, since, swing)   // offsets from the guard hold; null when no cut is posing
// Notes   : Each key is [shoulder x, y, z (turned in the torso's frame), elbow bend, forearm twist, wrist flex,
//           wrist side bend], degrees from guard; all zeros is guard. The numbers were solved offline to aim the blade
//           along core/yeet/sakuraCombo.ts's path inside LIMITS. Edit a row to change a cut in third person.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import { sakuraCutWeights } from "../../core/yeet/sakuraCombo";

export type ArmJoints = readonly [number, number, number, number, number, number, number];

/** How far from the guard hold the forearm and wrist may go (degrees, either way). */
export const ARM_LIMITS = { twist: 85, flex: 35, side: 20 };

const GUARD: ArmJoints = [0, 0, 0, 0, 0, 0, 0];
const MIDS: readonly ArmJoints[] = [
  [-38, -27, 46, -56, -35, -2, 4], // 1
  [-54, 100, 14, -68, -9, 20, -19], // 2
  [-51, -17, 36, -65, -37, 6, 4], // 3
  [-59, 100, 20, -70, 0, 23, -16], // 4
  [-65, 33, 60, -36, -60, 31, 8], // 5
  [-65, -100, 8, -66, -37, 25, 7], // 6
];
const ENDS: readonly ArmJoints[] = [
  GUARD,
  [-49, 23, 63, -47, -69, 25, 5], // 1
  [-47, 71, -7, -110, 3, 25, -20], // 2
  [-44, 22, 60, -62, -57, 26, 6], // 3
  [-48, 66, -5, -110, 3, 25, -20], // 4
  [-38, -78, -4, -27, 22, -35, -7], // 5
  [-56, -35, 63, -10, -81, 18, 8], // 6
];

const within = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v));

export function sakuraArmJoints(cut: number, since: number, swing: number): ArmJoints | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const j = GUARD.map((g, i) => w.from * ENDS[cut - 1][i] + w.mid * MIDS[cut - 1][i] + w.to * ENDS[cut][i] + w.guard * g);
  // the curve through the middle key can overshoot it a little
  return [j[0], j[1], j[2], j[3], within(j[4], ARM_LIMITS.twist), within(j[5], ARM_LIMITS.flex), within(j[6], ARM_LIMITS.side)];
}
