// ---------------------------------------------------------------------------
// sakuraArm.ts
// Purpose : Third person: the Sakura's cuts as right-arm joint keys, so the shoulder and elbow do the swinging, the
//           wrist stays within human limits, and the sword simply follows the hand.
// Usage   : const j = sakuraArmJoints(cut, since, swing)   // offsets from the guard hold; null when no cut is posing
// Notes   : Each key is [shoulder x, y, z (turned in the torso's frame), elbow bend, forearm twist, wrist flex,
//           wrist side bend], degrees from guard; all zeros is guard. The numbers were solved offline so the blade follows
//           roughly core/yeet/sakuraCombo.ts's path, edge first (tests/sakuraCombo.test.ts holds both). Edit a row to change a cut in third person.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import { sakuraCutWeights } from "../../core/yeet/sakuraCombo";

export type ArmJoints = readonly [number, number, number, number, number, number, number];

/** How far from the guard hold the forearm and wrist may go (degrees, either way). */
export const ARM_LIMITS = { twist: 85, flex: 35, side: 20 };

const GUARD: ArmJoints = [0, 0, 0, 0, 0, 0, 0];
const MIDS: readonly ArmJoints[] = [
  [3, 2, 62, -23, -25, -14, 20], // 1
  [-72, 110, 18, -76, -4, 7, 0], // 2
  [-45, -41, 45, -58, -58, 4, 10], // 3
  [-80, 86, 38, -81, 35, 21, -6], // 4
  [-25, 38, -61, -1, 13, 7, 20], // 5
  [-83, -100, -9, -59, -75, 5, 12], // 6
];
const ENDS: readonly ArmJoints[] = [
  GUARD,
  [-47, 24, 64, -34, -59, -19, -20], // 1
  [-60, 18, 2, -60, 67, 27, 2], // 2
  [-73, 71, 58, -52, -71, -11, -3], // 3
  [-80, 6, -9, -106, 75, -33, 10], // 4
  [-110, -54, -88, -67, 61, -33, -2], // 5
  [-64, -50, 90, -49, -62, -5, 0], // 6
];

const within = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v));

export function sakuraArmJoints(cut: number, since: number, swing: number): ArmJoints | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const j = GUARD.map((g, i) => w.from * ENDS[cut - 1][i] + w.mid * MIDS[cut - 1][i] + w.to * ENDS[cut][i] + w.guard * g);
  // the curve through the middle key can overshoot it a little
  return [j[0], j[1], j[2], j[3], within(j[4], ARM_LIMITS.twist), within(j[5], ARM_LIMITS.flex), within(j[6], ARM_LIMITS.side)];
}
