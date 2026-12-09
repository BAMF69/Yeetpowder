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
import { sakuraCutWeights, sakuraSwingEase } from "../../core/yeet/sakuraCombo";
import { SAKURA_ARM, SAKURA_REF } from "./sakuraArmTable";

export interface ArmJoints {
  /** The arm's turns in the torso's frame, and the sword's seat in the hand. Fixed, so every operator swings alike. */
  shoulder: THREE.Quaternion;
  bend: number;
  twist: number;
  wrist: THREE.Quaternion;
  hilt: THREE.Quaternion;
  /** 0..1: how much of the operator's own guard hold to mix back in (leaving it, and returning to it). */
  guard: number;
}

const euler = new THREE.Euler(), to = new THREE.Quaternion();
const turn = (x: number, y: number, z: number, out: THREE.Quaternion) =>
  out.setFromEuler(euler.set(x * THREE.MathUtils.DEG2RAD, y * THREE.MathUtils.DEG2RAD, z * THREE.MathUtils.DEG2RAD));
const REF = {
  shoulder: new THREE.Quaternion(...SAKURA_REF.shoulder),
  wrist: new THREE.Quaternion(...SAKURA_REF.wrist),
  hilt: new THREE.Quaternion(...SAKURA_REF.hilt),
};

export function sakuraArmJoints(cut: number, since: number, swing: number): ArmJoints | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const rows = SAKURA_ARM[cut - 1];
  const gone = sakuraSwingEase(since / swing), at = gone * (rows.length - 1);
  const i = Math.min(rows.length - 2, Math.floor(at)), k = at - i;
  const mix = (j: number) => rows[i][j] + (rows[i + 1][j] - rows[i][j]) * k;
  const shoulder = turn(rows[i][0], rows[i][1], rows[i][2], new THREE.Quaternion())
    .slerp(turn(rows[i + 1][0], rows[i + 1][1], rows[i + 1][2], to), k).multiply(REF.shoulder);
  return {
    shoulder,
    bend: SAKURA_REF.bend + mix(3) * THREE.MathUtils.DEG2RAD,
    twist: mix(4) * THREE.MathUtils.DEG2RAD,
    wrist: REF.wrist.clone().multiply(turn(mix(5), 0, mix(6), to)),
    hilt: REF.hilt,
    guard: since >= swing ? w.guard : cut === 1 ? Math.max(0, 1 - gone * 2) : 0,
  };
}
