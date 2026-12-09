// ---------------------------------------------------------------------------
// bladeEdge.ts
// Purpose : Third person: roll the Sakura so its EDGE leads every cut. The roll comes from the way the blade is
//           actually moving (position, turn, the grip's offsets, the shoulders and the spin), not from hand-keyed
//           numbers, so retuning a cut can't leave it leading with the flat.
// Usage   : const roll = edgeRoll(input, gripRotationDegrees)   // holder z turn (rad); null when no cut is posing
// Notes   : The holder turns XYZ, so z is innermost: a turn about the blade itself. Pure in the cut's time, so a
//           scrubbed or replayed figure matches live play.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { sakuraCutPose } from "../../core/yeet/sakuraCombo";
import { targetPose, type PoseInput, type V3 } from "./operativePose";

/** Where along the blade the motion is measured (m from the grip). */
const REACH = 0.7;
/** Share of a swing over which the roll is read: the blade barely moves at either end. */
const FROM = 0.2, TO = 0.8;

const euler = new THREE.Euler(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);

function tip(input: PoseInput, n: number, since: number, grip: V3, out: THREE.Vector3): THREE.Vector3 {
  const t = targetPose({ ...input, cut: { ...input.cut!, n, since } }, 0, 0);
  const [pitch, yaw] = t.gun!.rot;
  euler.set(-pitch + THREE.MathUtils.degToRad(grip[0]), yaw + THREE.MathUtils.degToRad(grip[1]), 0);
  out.set(0, 0, REACH).applyEuler(euler);
  out.x += t.gun!.pos[0]; out.y += t.gun!.pos[1]; out.z += t.gun!.pos[2];
  return out.applyAxisAngle(up, t.twist + (t.spin ?? 0));
}

/** The roll that puts the edge (the holder's -Y) in front at u (0..1) of cut n. */
function leading(input: PoseInput, n: number, u: number, grip: V3): number {
  const swing = input.cut!.swing, at = u * swing, h = swing * 0.01;
  const v = tip(input, n, at + h, grip, new THREE.Vector3()).sub(tip(input, n, at - h, grip, new THREE.Vector3()));
  const t = targetPose({ ...input, cut: { ...input.cut!, n, since: at } }, 0, 0);
  const [pitch, yaw] = t.gun!.rot;
  euler.set(-pitch + THREE.MathUtils.degToRad(grip[0]), yaw + THREE.MathUtils.degToRad(grip[1]), 0);
  v.applyAxisAngle(up, -(t.twist + (t.spin ?? 0))).applyQuaternion(turn.setFromEuler(euler).invert());
  return Math.atan2(v.x, -v.y) - THREE.MathUtils.degToRad(grip[2]);
}

/** From a to b the short way round. */
const mix = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const smooth = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };

export function edgeRoll(input: PoseInput, grip: V3): number | null {
  const cut = input.cut;
  if (!cut || input.weapon !== "sakura" || !sakuraCutPose(cut.n, cut.since, cut.swing)) return null;
  const u = cut.since / cut.swing;
  const now = leading(input, cut.n, Math.min(TO, Math.max(FROM, u)), grip);
  // the wrist rolls over from how the last cut finished (guard, for the first) as this one starts
  if (u < FROM) return mix(cut.n > 1 ? leading(input, cut.n - 1, TO, grip) : 0, now, smooth(u / FROM));
  if (u <= 1) return now;
  // held, then back to guard: let go of the roll as the pose does
  const held = sakuraCutPose(cut.n, cut.swing, cut.swing)!, pose = sakuraCutPose(cut.n, cut.since, cut.swing)!;
  const away = (p: typeof held) => Math.hypot(p.x, p.y, p.yaw / 90);
  return mix(0, now, Math.min(1, away(pose) / (away(held) || 1)));
}
