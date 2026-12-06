// ---------------------------------------------------------------------------
// ragdoll.ts
// Purpose : "Ragdoll-lite" for the third-person operative: every limb joint is a damped spring that lags behind the
//           body, so a launched, spinning or knocked-out operative's arms and legs trail, whip, fling out and flop
//           instead of holding a stiff pose. Purely cosmetic: it never feeds back into the sim.
// Usage   : const rd = new Ragdoll(TUNING.ragdoll);
//           each frame: rd.step(dt, { weight, force, spin, spinAccel }); then add rd.offset(name) to that joint's
//           rotation (x = swing forward/back, z = swing sideways), after the pose and before drawing.
// Notes   : Why springs and not a physics engine: the sim is deterministic, networked and replayed, so bodies must
//           stay where the sim puts them. This only bends limbs around that path, costs a few dozen flops per
//           operative, and needs no dependency (option 1 of the ragdoll plan). Every input is in the operative's
//           own (root) frame. `kick` is this frame's felt velocity change, gravity*dt minus the body's velocity
//           change (zero in free fall, "down" when standing, backwards on a launch). Velocity changes rather than
//           accelerations because the sim's launches are instant kicks: a one-frame acceleration spike depends on
//           the frame rate, a velocity change does not. Each joint feels that plus the spin's centrifugal and
//           tangential pull at its limb's middle, turned into a swing by d x dv (d: the limb's hanging direction). No three import: unit tested in tests/ragdoll.test.ts.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

export type V3 = [number, number, number];

export type RagdollJoint = "head" | "shoulderL" | "elbowL" | "shoulderR" | "elbowR" | "hipL" | "kneeL" | "hipR" | "kneeR";

export interface RagdollTuning {
  enabled: boolean;
  /** Spring stiffness (1/s^2): lower is floppier. */
  stiffness: number;
  /** Fraction of critical damping: below 1 overshoots and wobbles. */
  damping: number;
  /** How strongly a felt velocity change swings a limb (rad/s of swing per m/s). */
  gain: number;
  /** Forearms and shins whip this much more than the joint above them. */
  whip: number;
  /** Largest swing per joint (rad) so nothing folds through the body. */
  limit: number;
  /** A felt velocity change is clamped to this (m/s): a respawn teleport is not a launch. */
  maxKick: number;
  /** How fast the ragdoll fades out (1/s); it fades in at once, so the launch itself is never hidden. */
  blendRate: number;
  /** Weight while tumbling or knocked out, and while simply airborne. */
  tumbleWeight: number;
  airWeight: number;
}

interface JointDef {
  /** Where the limb's middle sits relative to the body's pivot (m), for the spin's pull. */
  at: V3;
  /** The limb's hanging direction (unit) in the body frame. */
  dir: V3;
  /** A hinge (elbow, knee) only swings about x. */
  hinge: boolean;
  /** Multiplier on gain (the whip for forearms and shins, less for the head). */
  gain: number;
}

const JOINTS: Record<RagdollJoint, JointDef> = {
  head: { at: [0, 0.62, 0], dir: [0, 1, 0], hinge: false, gain: 0.35 },
  shoulderL: { at: [0.24, 0.25, 0], dir: [0, -1, 0], hinge: false, gain: 1 },
  elbowL: { at: [0.26, 0.0, 0], dir: [0, -1, 0], hinge: true, gain: 1 },
  shoulderR: { at: [-0.24, 0.25, 0], dir: [0, -1, 0], hinge: false, gain: 1 },
  elbowR: { at: [-0.26, 0.0, 0], dir: [0, -1, 0], hinge: true, gain: 1 },
  hipL: { at: [0.1, -0.3, 0], dir: [0, -1, 0], hinge: false, gain: 0.8 },
  kneeL: { at: [0.1, -0.7, 0], dir: [0, -1, 0], hinge: true, gain: 0.8 },
  hipR: { at: [-0.1, -0.3, 0], dir: [0, -1, 0], hinge: false, gain: 0.8 },
  kneeR: { at: [-0.1, -0.7, 0], dir: [0, -1, 0], hinge: true, gain: 0.8 },
};
export const RAGDOLL_JOINTS = Object.keys(JOINTS) as RagdollJoint[];

export interface RagdollInput {
  /** 0..1 target: how much ragdoll to show (rises at once, falls by blendRate). */
  weight: number;
  /** This frame's felt velocity change, body frame (m/s): gravity*dt minus the body's velocity change. */
  kick: V3;
  /** Body angular velocity, body frame (rad/s). */
  spin: V3;
  /** This frame's change of angular velocity, body frame (rad/s). */
  spinKick: V3;
}

interface JointState { x: number; z: number; vx: number; vz: number }

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clampLen = (v: V3, max: number): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > max ? [v[0] * max / l, v[1] * max / l, v[2] * max / l] : v;
};
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

export class Ragdoll {
  private state = new Map<RagdollJoint, JointState>();
  /** Current blend, 0..1 (exposed for debugging and tests). */
  weight = 0;

  constructor(private tuning: RagdollTuning) {
    this.reset();
  }

  reset(): void {
    for (const j of RAGDOLL_JOINTS) this.state.set(j, { x: 0, z: 0, vx: 0, vz: 0 });
    this.weight = 0;
  }

  /** Advances the springs. Substeps keep stiff springs stable at low frame rates. */
  step(dt: number, input: RagdollInput): void {
    const t = this.tuning;
    if (!t.enabled || dt <= 0) { this.reset(); return; }
    this.weight = input.weight >= this.weight ? input.weight
      : input.weight + (this.weight - input.weight) * Math.exp(-t.blendRate * dt);
    if (this.weight < 0.002) { this.reset(); return; }
    const kick = clampLen(input.kick, t.maxKick);
    const k = t.stiffness;
    const c = 2 * Math.sqrt(k) * t.damping;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (const [name, def] of Object.entries(JOINTS) as [RagdollJoint, JointDef][]) {
      // felt velocity change at the limb's middle: body kick, centrifugal -w x (w x r) dt, tangential -dw x r
      const wr = cross(input.spin, def.at);
      const cf = cross(input.spin, wr);
      const tg = cross(input.spinKick, def.at);
      const felt: V3 = clampLen([kick[0] - cf[0] * dt - tg[0], kick[1] - cf[1] * dt - tg[1], kick[2] - cf[2] * dt - tg[2]], t.maxKick);
      const swing = cross(def.dir, felt);
      const g = t.gain * def.gain * (def.hinge ? t.whip : 1);
      const s = this.state.get(name)!;
      s.vx += g * swing[0];
      if (!def.hinge) s.vz += g * swing[2];
      for (let i = 0; i < steps; i++) {
        s.vx += (-k * s.x - c * s.vx) * h;
        s.x = clamp(s.x + s.vx * h, t.limit);
        if (!def.hinge) {
          s.vz += (-k * s.z - c * s.vz) * h;
          s.z = clamp(s.z + s.vz * h, t.limit);
        }
      }
    }
  }

  /** The swing to add to a joint's rotation (rad), already scaled by the blend. */
  offset(name: RagdollJoint): { x: number; z: number } {
    const s = this.state.get(name)!;
    return { x: s.x * this.weight, z: s.z * this.weight };
  }
}

// ---------------------------------------------------------------------------
// End of ragdoll.ts
// ---------------------------------------------------------------------------
