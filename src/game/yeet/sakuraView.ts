// ---------------------------------------------------------------------------
// sakuraView.ts
// Purpose : Six-Shot Sakura's cuts in first person, driven by the third-person motion: a hidden code-built operative
//           swings (shoulder, elbow, hips, the same solver) and the view takes its hand, blade and forearm, brought
//           forward and squeezed so each cut stays on screen. The player's grip on the handle never changes.
// Usage   : const v = sakuraView(cut, since, swing, restHand, restSword)  // null: at guard
// Notes   : View space: +x right, +y up, -z forward. "sword" is the gun-space turn: blade -Z, edge -Y.
//           The spin of the sixth cut is taken out (the camera does not turn).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { SAKURA_TIMING, sakuraCutPose, sakuraCutWeights, sakuraSwingEase } from "../../core/yeet/sakuraCombo";
import type { MaterialBank } from "./materials";
import { makeOperative, type Operative } from "./operative";
import { blendGrip, THIRD_PERSON_GRIPS } from "./thirdPersonGrips";

/** How much of the third-person hand's travel the view keeps (right, up, forward). */
const KEEP = new THREE.Vector3(0.75, 0.42, 0.35);
/** The cuts are held this much further out than guard, so the arm is in frame (view space, m). */
const SHIFT = new THREE.Vector3(-0.1, 0.03, -0.3);
/** The box the hand stays in, view space (m). */
const LOW = new THREE.Vector3(-0.24, -0.17, -0.92), HIGH = new THREE.Vector3(0.14, 0.03, -0.56);
/** The way the arm reaches at guard, view space: in from the bottom of the screen. */
export const SAKURA_FOREARM = new THREE.Vector3(-0.2, 0.3, -0.93).normalize();

export interface SwordPose { hand: THREE.Vector3; sword: THREE.Quaternion; reach: THREE.Vector3 }

/** What the view takes from the body, turned to face the camera's way. */
interface Sample { hand: THREE.Vector3; sword: THREE.Quaternion; fore: THREE.Vector3 }

const FACING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const BASE = { weapon: "sakura" as const, speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };

let body: { op: Operative; camera: THREE.Camera; guard: Sample } | null = null;

function read(op: Operative, spin: number): Sample {
  op.root.updateMatrixWorld(true);
  const f = op.gripFrames()!;
  const turn = FACING.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin * Math.PI * 2));
  const wrist = f.right.getWorldPosition(new THREE.Vector3()), elbow = f.right.parent!.getWorldPosition(new THREE.Vector3());
  const sword = turn.clone().multiply(f.mount.getWorldQuaternion(new THREE.Quaternion()));
  const fore = wrist.clone().sub(elbow).applyQuaternion(turn).normalize().applyQuaternion(sword.clone().invert());
  return { hand: wrist.applyQuaternion(turn), sword, fore };
}

function swinger(bank?: MaterialBank) {
  if (body) return body;
  const op = bank ? makeOperative("#6286d9", bank) : makeOperative("#6286d9");
  const camera = new THREE.PerspectiveCamera();
  op.setGripAdjustment(blendGrip(THIRD_PERSON_GRIPS, BASE)!);
  op.setPose(BASE);
  op.update(1, camera, true);
  return body = { op, camera, guard: read(op, 0) };
}

const within = (v: number, lo: number, hi: number) => {
  const mid = (lo + hi) / 2, half = (hi - lo) / 2;
  return mid + half * Math.tanh((v - mid) / half);
};

export function sakuraView(cut: number, since: number, swing: number, restHand: THREE.Vector3,
  restSword: THREE.Quaternion, bank?: MaterialBank): SwordPose | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const { op, camera, guard } = swinger(bank);
  op.setPose({ ...BASE, cut: { n: cut, since, swing } });
  op.update(1, camera, true);
  const now = read(op, sakuraCutPose(cut, since, swing)!.spin);

  // how much of guard is still in the pose: the first cut leaves it, and every cut eases back to it
  const e = sakuraSwingEase(since / (swing || SAKURA_TIMING.swing));
  const home = cut === 1 && since < swing ? 1 - e : w.guard;
  const out = 1 - home;

  const goal = now.hand.clone().sub(guard.hand).multiply(KEEP).add(restHand).add(SHIFT);
  goal.set(within(goal.x, LOW.x, HIGH.x), within(goal.y, LOW.y, HIGH.y), within(goal.z, LOW.z, HIGH.z));
  const hand = restHand.clone().lerp(goal, out);
  // at guard the view's own hold differs from the body's: that difference fades out with guard
  const differs = restSword.clone().multiply(guard.sword.clone().invert());
  const sword = new THREE.Quaternion().slerp(differs, home).multiply(now.sword);
  // the wrist moves as the body's does, from the view's own guard angle
  const bend = new THREE.Quaternion().setFromUnitVectors(guard.fore, now.fore);
  const reach = SAKURA_FOREARM.clone().applyQuaternion(restSword.clone().invert()).applyQuaternion(bend).applyQuaternion(sword);
  return { hand, sword, reach };
}
