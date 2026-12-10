// ---------------------------------------------------------------------------
// sakuraView.ts
// Purpose : Six-Shot Sakura's cuts in first person: each ends with the blade pointing the way it does in third
//           person (sakuraArm.ts ENDS), with the hand placed to stay in frame. The hand keeps the player's grip on the
//           handle (first-person grip editor) throughout; only the arm moves. Swings are flat and edge first.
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
/** The part of a swing over which the edge rolls round to lead. */
const ROLL_IN = 0.22;
/** The way the arm reaches at guard, view space: in from the bottom of the screen. */
export const SAKURA_FOREARM = new THREE.Vector3(-0.2, 0.3, -0.93).normalize();

export interface SwordPose { hand: THREE.Vector3; sword: THREE.Quaternion }

const dir = ([r, u, f]: V3) => new THREE.Vector3(r, u, -f).normalize();

/** A sword turn with the blade along `blade` and the edge as near `edge` as it can be. */
function aim(blade: THREE.Vector3, edge: THREE.Vector3): THREE.Quaternion {
  const z = blade.clone().negate();
  const y = edge.clone().addScaledVector(blade, -edge.dot(blade)).normalize().negate();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
}

/**
 * The moment `e` (0..1) of the way along cut n, which starts at `from`: the hand goes in a straight line and the blade
 * turns one way in one plane, edge first (as in third person). The edge rolls over from how the last cut left it.
 */
function along(n: number, e: number, from: SwordPose): SwordPose {
  const to = ENDS[n - 1];
  const start = new THREE.Vector3(0, 0, -1).applyQuaternion(from.sword);
  const turn = new THREE.Quaternion().setFromUnitVectors(start, dir(to.blade));
  const axis = new THREE.Vector3(turn.x, turn.y, turn.z).normalize();
  const part = new THREE.Quaternion().slerp(turn, e);
  const blade = start.clone().applyQuaternion(part);
  const carried = part.clone().multiply(from.sword); // the same blade, still rolled as it was
  const leading = aim(blade, axis.cross(blade));
  const sword = carried.slerp(leading, Math.min(1, e / ROLL_IN));
  const hand = from.hand.clone().lerp(new THREE.Vector3(...to.hand), e);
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

