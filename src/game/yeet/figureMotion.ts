// ---------------------------------------------------------------------------
// figureMotion.ts
// Purpose : Puts an operative's root where its body is: upright on its feet, spinning through a tumble or a knockout,
//           rolling to rest on the floor, lying before a get-up. One path for every world (your own body, the bot,
//           other players, split screen, spectators, replays), so they cannot drift apart again: before this, online
//           opponents never lay down and replays stood knocked out bodies upright.
// Usage   : const m = new FigureMotion();
//           m.place(root, pos, yaw, bodyFromPlayer(players, slot, simTime), dt); op.setPose(m.finish(pose))
// Notes   : The rules and numbers are core/yeet/bodyMotion.ts. `lower` is the hero landing's drop. A flip is the
//           caller's: multiply it onto root.quaternion after place().
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { bodyHeight, koAge, koCause, lying, newBody, stepBody, type BodyInput, type BodyState } from "../../core/yeet/bodyMotion";
import type { PlayerState } from "../../core/yeet/sim";
import type { PoseInput } from "./operativePose";

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const q = new THREE.Quaternion();

/** What a player's body is doing, from their state (any snapshot of it). `st` overrides the state used for that slot. */
export function bodyFromPlayer(players: readonly PlayerState[], slot: number, time: number, st: PlayerState = players[slot]): BodyInput {
  const dead = st.dead > 0;
  return {
    dead, lie: lying(st), tumbling: st.tumbling > 0, onGround: st.onGround, tumbleRoll: st.tumbleRoll, getUp: (st.getUp ?? 0) > 0,
    cause: dead ? koCause(st === players[slot] ? players : players.map((p, i) => i === slot ? st : p), slot, time) : undefined,
    koAge: koAge(st), forward: -Math.sin(st.yaw) * st.vel.x - Math.cos(st.yaw) * st.vel.z,
    speed: Math.hypot(st.vel.x, st.vel.z), vy: st.vel.y,
  };
}

export class FigureMotion {
  readonly body: BodyState = newBody();

  /** Forget everything (a cut, a respawn, a body that was not drawn for a while). */
  reset(): void { Object.assign(this.body, newBody()); }

  place(root: THREE.Object3D, pos: { x: number; y: number; z: number }, yaw: number, input: BodyInput, dt: number, lower = 0): void {
    const b = stepBody(this.body, input, dt);
    root.position.set(pos.x, pos.y + bodyHeight(b) - lower, pos.z);
    root.quaternion.setFromAxisAngle(Y, yaw + Math.PI) // figures face +Z, the sim's yaw 0 is -Z
      .multiply(q.setFromAxisAngle(X, b.pitch)).multiply(q.setFromAxisAngle(Z, b.side));
  }

  /** Tells the limbs how the body lies. */
  finish(pose: PoseInput): PoseInput {
    return pose.ko ? { ...pose, ko: { ...pose.ko, down: this.body.down, back: this.body.dir < 0 } } : pose;
  }
}

// ---------------------------------------------------------------------------
// End of figureMotion.ts
// ---------------------------------------------------------------------------
