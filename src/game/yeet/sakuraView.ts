// ---------------------------------------------------------------------------
// sakuraView.ts
// Purpose : Six-Shot Sakura's cuts in first person: each ends with the blade pointing the way it does in third
//           person (sakuraArm.ts ENDS), with the hand placed to stay in frame, and swings there edge first.
//           Also seats the fist on the handle.
// Usage   : const v = sakuraView(cut, since, swing, restHand, restSword)  // null: at guard
//           seatFist(glove, sword, armToHand)
// Notes   : View space: +x right, +y up, -z forward. "sword" is the gun-space turn: blade -Z, edge -Y.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { SAKURA_CUTS, SAKURA_TIMING, sakuraCutWeights, sakuraSwingEase } from "../../core/yeet/sakuraCombo";

type V3 = [number, number, number];
/** Where the hand finishes on screen, and the blade's direction: [right, up, forward]. 4 and 5 lean further across
 *  than third person's so the angle reads from behind the hilt. */
const ENDS: readonly { hand: V3; blade: V3 }[] = [
  { hand: [-0.1, -0.2, -0.52], blade: [-0.9, 0, 0.4] }, // 1: level, to the left
  { hand: [0.15, -0.15, -0.56], blade: [0.9, 0.3, 0.25] }, // 2: out to the right
  { hand: [0.02, -0.12, -0.5], blade: [-0.25, -0.84, 0.48] }, // 3: tip to the ground
  { hand: [0.17, -0.12, -0.66], blade: [-0.6, 0.78, -0.15] }, // 4: up and back over to the left
  { hand: [0.14, -0.15, -0.52], blade: [-0.7, -0.5, 0.5] }, // 5: chopped down across
  { hand: [0.15, -0.09, -0.6], blade: [0.55, 0.8, 0.25] }, // 6: high right
];
/** How far forward (m) the hand bows out on the way. */
const BOW = 0.08;
/** The part of a swing over which the edge rolls over from how the last cut left it. */
const ROLL_IN = 0.3;

export interface SwordPose { hand: THREE.Vector3; sword: THREE.Quaternion }

const dir = ([r, u, f]: V3) => new THREE.Vector3(r, u, -f).normalize();

/** A sword turn with the blade along `blade` and the edge as near `edge` as it can be. */
function aim(blade: THREE.Vector3, edge: THREE.Vector3): THREE.Quaternion {
  const z = blade.clone().negate();
  const y = edge.clone().addScaledVector(blade, -edge.dot(blade)).normalize().negate();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
}

/** The moment `e` (0..1) of the way along cut n, which starts at `from`. */
function along(n: number, e: number, from: SwordPose): SwordPose {
  const to = ENDS[n - 1];
  const start = new THREE.Vector3(0, 0, -1).applyQuaternion(from.sword), end = dir(to.blade);
  const turn = new THREE.Quaternion().setFromUnitVectors(start, end);
  const bladeAt = (k: number) => start.clone().applyQuaternion(new THREE.Quaternion().slerp(turn, k));
  const blade = bladeAt(e);
  // the edge leads: it faces the way the tip is moving
  const moving = bladeAt(Math.min(1, e + 0.02)).sub(bladeAt(Math.max(0, e - 0.02)));
  const sword = from.sword.clone().slerp(aim(blade, moving), Math.min(1, e / ROLL_IN));
  const hand = from.hand.clone().lerp(new THREE.Vector3(...to.hand), e);
  hand.z -= BOW * Math.sin(Math.PI * e);
  return { hand, sword };
}

export function sakuraView(cut: number, since: number, swing: number, restHand: THREE.Vector3,
  restSword: THREE.Quaternion): SwordPose | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w || cut > SAKURA_CUTS) return null;
  const rest: SwordPose = { hand: restHand.clone(), sword: restSword.clone() };
  let from = rest;
  for (let n = 1; n < cut; n++) from = along(n, 1, from);
  const pose = along(cut, sakuraSwingEase(since / (swing || SAKURA_TIMING.swing)), from);
  // easing home after the hold
  pose.hand.lerp(rest.hand, w.guard);
  pose.sword.slerp(rest.sword, w.guard);
  return pose;
}

/**
 * Wraps the right fist round the handle: its knuckle row lies along the handle (thumb toward the blade) and its
 * knuckles carry on the way the arm is reaching. `sword` and `arm` are in the glove's parent space.
 */
export function seatFist(glove: THREE.Object3D, sword: THREE.Quaternion, arm: THREE.Vector3): void {
  const x = new THREE.Vector3(0, 0, -1).applyQuaternion(sword);
  const z = arm.clone().addScaledVector(x, -arm.dot(x));
  if (z.lengthSq() < 1e-6) z.set(0, -1, 0).applyQuaternion(sword);
  z.normalize();
  glove.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
}
