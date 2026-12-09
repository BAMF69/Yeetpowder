// ---------------------------------------------------------------------------
// sakuraArm.ts
// Purpose : Third person: the Sakura's cuts as right-arm joint samples, so the shoulder and elbow do the swinging, the
//           wrist stays within human limits, and the sword simply follows the hand.
// Usage   : const j = sakuraArmJoints(cut, since, swing)   // offsets from the guard hold; null when no cut is posing
// Notes   : Each sample is [shoulder x, y, z (turned in the torso's frame), elbow bend, forearm twist, wrist flex,
//           wrist side bend], degrees from guard; all zeros is guard. The table (sakuraArmTable.ts) is solved from
//           flat sword swings: edit them in tests/sakuraSolve.test.ts and rerun it with SOLVE=1.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { sakuraCutWeights } from "../../core/yeet/sakuraCombo";
import { SAKURA_ARM } from "./sakuraArmTable";

export interface ArmJoints {
  /** The shoulder's turn from guard, in the torso's frame. */
  shoulder: THREE.Quaternion;
  /** [elbow bend, forearm twist, wrist flex, wrist side bend] from guard (rad). */
  rest: number[];
}

const euler = new THREE.Euler(), to = new THREE.Quaternion();
const turn = (row: readonly number[], out: THREE.Quaternion) =>
  out.setFromEuler(euler.set(row[0] * THREE.MathUtils.DEG2RAD, row[1] * THREE.MathUtils.DEG2RAD, row[2] * THREE.MathUtils.DEG2RAD));

export function sakuraArmJoints(cut: number, since: number, swing: number): ArmJoints | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const rows = SAKURA_ARM[cut - 1];
  const e = Math.min(1, since / swing), at = e * e * (3 - 2 * e) * (rows.length - 1);
  const i = Math.min(rows.length - 2, Math.floor(at)), k = at - i;
  const shoulder = turn(rows[i], new THREE.Quaternion()).slerp(turn(rows[i + 1], to), k);
  const rest = [3, 4, 5, 6].map((j) => THREE.MathUtils.degToRad(rows[i][j] + (rows[i + 1][j] - rows[i][j]) * k));
  if (since < swing) return { shoulder, rest };
  // held, then easing back to guard
  return { shoulder: new THREE.Quaternion().slerp(shoulder, w.to), rest: rest.map((v) => v * w.to) };
}
