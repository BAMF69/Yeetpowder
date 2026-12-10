// ---------------------------------------------------------------------------
// sakuraView.ts
// Purpose : Six-Shot Sakura's cuts in first person: each ends with the blade pointing the way it does in third
//           person (sakuraArm.ts ENDS), with the hand placed to stay in frame. The hand keeps the player's grip on the
//           handle (first-person grip editor) throughout; only the arm moves.
// Usage   : const v = sakuraView(cut, since, swing, restHand, restSword)  // null: at guard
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
/** The way the arm reaches at guard, view space: in from the bottom of the screen. */
export const SAKURA_FOREARM = new THREE.Vector3(-0.2, 0.3, -0.93).normalize();

export interface SwordPose { hand: THREE.Vector3; sword: THREE.Quaternion }

const dir = ([r, u, f]: V3) => new THREE.Vector3(r, u, -f).normalize();

/**
 * The sword turned so its blade runs along `blade`, rolled so the arm that holds it (as gripped at guard) comes in as
 * nearly as it can from the bottom of the screen. The hand never moves on the handle.
 */
function aim(blade: THREE.Vector3, rest: THREE.Quaternion): THREE.Quaternion {
  const sword = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1).applyQuaternion(rest), blade).multiply(rest);
  const flat = (v: THREE.Vector3) => v.addScaledVector(blade, -v.dot(blade)).normalize();
  const arm = flat(SAKURA_FOREARM.clone().applyQuaternion(rest.clone().invert()).applyQuaternion(sword));
  const want = flat(SAKURA_FOREARM.clone());
  const roll = Math.atan2(arm.clone().cross(want).dot(blade), arm.dot(want));
  return new THREE.Quaternion().setFromAxisAngle(blade, roll).multiply(sword);
}

/** The moment `e` (0..1) of the way along cut n, which starts at `from`. */
function along(n: number, e: number, from: SwordPose, rest: THREE.Quaternion): SwordPose {
  const to = ENDS[n - 1];
  const sword = from.sword.clone().slerp(aim(dir(to.blade), rest), e);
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
  for (let n = 1; n < cut; n++) from = along(n, 1, from, rest.sword);
  const pose = along(cut, sakuraSwingEase(since / (swing || SAKURA_TIMING.swing)), from, rest.sword);
  // easing home after the hold
  pose.hand.lerp(rest.hand, w.guard);
  pose.sword.slerp(rest.sword, w.guard);
  return pose;
}

