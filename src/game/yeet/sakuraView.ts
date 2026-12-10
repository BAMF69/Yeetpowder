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

/** The most (rad) the wrist bends, and the forearm rolls, from how they sit at guard. The sword gives way. */
export const WRIST_BEND = 0.4, FOREARM_ROLL = 1.2;
/** The most (rad) the forearm swings from its guard direction: further and it comes across the view. */
const ARM_SWING = 0.5;

export interface SwordPose { hand: THREE.Vector3; sword: THREE.Quaternion; reach: THREE.Vector3; bend: number; roll: number }

/** a held within +-limit, softly. */
const held = (a: number, limit: number) => limit * Math.tanh(a / limit);

/** q's turn as an angle and axis, the short way round. */
function turnOf(q: THREE.Quaternion): { angle: number; axis: THREE.Vector3 } {
  const s = q.w < 0 ? -1 : 1;
  const axis = new THREE.Vector3(q.x, q.y, q.z).multiplyScalar(s);
  const len = axis.length();
  return { angle: 2 * Math.atan2(len, q.w * s), axis: len > 1e-9 ? axis.divideScalar(len) : axis.set(1, 0, 0) };
}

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

/** The body swung to this moment of a cut. */
function pose(cut: number, since: number, swing: number, bank?: MaterialBank): { now: Sample; guard: Sample } {
  const { op, camera, guard } = swinger(bank);
  op.setPose({ ...BASE, cut: { n: cut, since, swing } });
  op.update(1, camera, true);
  return { now: read(op, sakuraCutPose(cut, since, swing)!.spin), guard };
}

/** The view's forearm: swung from its guard direction as the body's is. */
function armTurn(now: Sample, guard: Sample, out: number): THREE.Quaternion {
  const was = guard.fore.clone().applyQuaternion(guard.sword), is = now.fore.clone().applyQuaternion(now.sword);
  const swung = turnOf(new THREE.Quaternion().setFromUnitVectors(was, is));
  return new THREE.Quaternion().setFromAxisAngle(swung.axis, held(swung.angle, ARM_SWING) * out);
}

/** How the wrist sits against the forearm: its bend (an axis-angle vector in the arm's frame) and the roll. */
interface Wrist { bend: THREE.Vector3; roll: number }
const ends = new Map<string, Wrist>();

/** The wrist a cut ends on: as near the body's sword as the limits allow. The cut turns it from the last one's. */
function wristAfter(cut: number, restSword: THREE.Quaternion, swing: number, bank?: MaterialBank): Wrist {
  if (cut < 1) return { bend: new THREE.Vector3(), roll: 0 };
  const key = `${cut} ${swing} ${restSword.toArray().map((v) => v.toFixed(4))}`;
  const known = ends.get(key);
  if (known) return known;
  const { now, guard } = pose(cut, swing, swing, bank);
  const arm = armTurn(now, guard, 1);
  const reach = SAKURA_FOREARM.clone().applyQuaternion(arm);
  const off = now.sword.clone().multiply(arm.clone().multiply(restSword).invert());
  const d = off.x * reach.x + off.y * reach.y + off.z * reach.z;
  const twist = new THREE.Quaternion(reach.x * d, reach.y * d, reach.z * d, off.w).normalize();
  const lean = turnOf(off.multiply(twist.clone().invert()));
  const rolled = turnOf(twist);
  const end = {
    bend: lean.axis.applyQuaternion(arm.invert()).multiplyScalar(held(lean.angle, WRIST_BEND)),
    roll: held(rolled.angle * Math.sign(rolled.axis.dot(reach) || 1), FOREARM_ROLL),
  };
  ends.set(key, end);
  return end;
}

export function sakuraView(cut: number, since: number, swing: number, restHand: THREE.Vector3,
  restSword: THREE.Quaternion, bank?: MaterialBank): SwordPose | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const { now, guard } = pose(cut, since, swing, bank);

  // how much of guard is still in the pose: the first cut leaves it, and every cut eases back to it
  const e = sakuraSwingEase(since / (swing || SAKURA_TIMING.swing));
  const home = cut === 1 && since < swing ? 1 - e : w.guard;
  const out = 1 - home;

  const goal = now.hand.clone().sub(guard.hand).multiply(KEEP).add(restHand).add(SHIFT);
  goal.set(within(goal.x, LOW.x, HIGH.x), within(goal.y, LOW.y, HIGH.y), within(goal.z, LOW.z, HIGH.z));
  const hand = restHand.clone().lerp(goal, out);
  // the arm leads: the forearm swings with the body's, and the wrist only turns from one cut's end to the next's
  const arm = armTurn(now, guard, out);
  const reach = SAKURA_FOREARM.clone().applyQuaternion(arm);
  const from = wristAfter(cut - 1, restSword, swing || SAKURA_TIMING.swing, bank);
  const to = wristAfter(cut, restSword, swing || SAKURA_TIMING.swing, bank);
  const keep = since < swing ? 1 : out;
  const turned = from.bend.clone().lerp(to.bend, Math.min(1, e)).multiplyScalar(keep);
  const bend = turned.length();
  const roll = (from.roll + (to.roll - from.roll) * Math.min(1, e)) * keep;
  const sword = new THREE.Quaternion().setFromAxisAngle(bend > 1e-9 ? turned.divideScalar(bend).applyQuaternion(arm) : reach, bend)
    .multiply(new THREE.Quaternion().setFromAxisAngle(reach, roll)).multiply(arm.multiply(restSword));
  return { hand, sword, reach, bend, roll };
}
