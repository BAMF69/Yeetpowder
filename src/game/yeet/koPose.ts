// ---------------------------------------------------------------------------
// koPose.ts
// Purpose : A knocked out operative's limbs, by what did it: a blast throws everything wide, a bullet folds the body
//           round the hit, a bonk leaves it stiff as a board, a slash spins it with the arms wrapped. On the floor
//           they all go limp, each body a little differently.
// Usage   : koPose({ cause, age, down, back, seed }, t) -> PoseTargets (operativePose.ts applies it when dead)
// Notes   : Pure maths, angles as in operativePose.ts (limbs hang along -Y; hip or shoulder x < 0 is forward, z > 0 is
//           to the figure's left). The spin and the height are the root's (core/yeet/bodyMotion.ts); the ragdoll
//           springs swing on top. Numbers are in KO_POSE.
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import type { KoCause } from "../../core/yeet/bodyMotion";
import type { PoseTargets, V3 } from "./operativePose";

export interface KoPoseInput {
  cause: KoCause;
  /** Seconds since the knockout. */
  age: number;
  /** 0 in the air .. 1 on the floor. */
  down: number;
  /** Thrown backwards (hit from the front); false when hit from behind. */
  back: boolean;
  /** Any whole number: bodies do not all lie alike. */
  seed: number;
}

interface Limbs { lean: number; twist: number; head: number; armL: V3; elbowL: number; armR: V3; elbowR: number; legL: V3; kneeL: number; legR: V3; kneeR: number }

export const KO_POSE = {
  /** The blast's flailing: rate (rad/s), size (rad), and how fast it dies (1/s). */
  flail: { rate: 13, arm: 0.6, leg: 0.5, fade: 0.9 },
  /** A bonked body holds its board pose this long, then lets go over `melt` (s). */
  board: { hold: 0.55, melt: 0.35 },
  blast: { lean: -0.4, twist: 0.1, head: 0.45, armL: [-0.4, 0, 2.2], elbowL: -0.3, armR: [-0.2, 0, -1.9], elbowR: -0.5, legL: [-0.6, 0, 0.6], kneeL: 0.5, legR: [0.4, 0, -0.5], kneeR: 0.8 } as Limbs,
  bullet: { lean: 0.6, twist: -0.15, head: -0.5, armL: [-1.45, 0, 0.35], elbowL: -0.25, armR: [-1.25, 0, -0.45], elbowR: -0.4, legL: [-1.0, 0, 0.15], kneeL: 0.3, legR: [-0.65, 0, -0.2], kneeR: 0.6 } as Limbs,
  bulletBehind: { lean: -0.45, twist: 0.15, head: 0.5, armL: [0.8, 0, 0.6], elbowL: -0.2, armR: [0.6, 0, -0.8], elbowR: -0.35, legL: [0.45, 0, 0.12], kneeL: 0.9, legR: [0.15, 0, -0.2], kneeR: 0.5 } as Limbs,
  bonk: { lean: 0, twist: 0, head: 0.05, armL: [0, 0, 0.1], elbowL: -0.02, armR: [0, 0, -0.1], elbowR: -0.02, legL: [0, 0, 0.02], kneeL: 0, legR: [0, 0, -0.02], kneeR: 0 } as Limbs,
  slash: { lean: 0.15, twist: 0.65, head: 0.1, armL: [0.2, 0, 1.6], elbowL: -0.3, armR: [-1.2, 0, 0.45], elbowR: -0.9, legL: [-0.3, 0, 0.75], kneeL: 0.25, legR: [0.2, 0, -0.1], kneeR: 1.2 } as Limbs,
  /** On the floor. Limbs stay near the body's own plane so nothing goes through the ground. */
  limp: [
    { lean: 0, twist: 0.05, head: 0.05, armL: [0, 0, 1.75], elbowL: -0.1, armR: [0, 0, -0.75], elbowR: -0.1, legL: [-0.4, 0, 0.3], kneeL: 0.7, legR: [0, 0, -0.18], kneeR: 0.05 },
    { lean: 0, twist: -0.05, head: 0, armL: [0, 0, 0.6], elbowL: -0.1, armR: [0, 0, -2.2], elbowR: -0.1, legL: [0, 0, 0.25], kneeL: 0.05, legR: [-0.35, 0, -0.4], kneeR: 0.6 },
    { lean: 0.04, twist: 0, head: 0.1, armL: [0, 0, 1.35], elbowL: -0.08, armR: [0, 0, -1.5], elbowR: -0.08, legL: [0, 0, 0.5], kneeL: 0.08, legR: [0, 0, -0.45], kneeR: 0.05 },
  ] as Limbs[],
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerp3 = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const mix = (a: Limbs, b: Limbs, k: number): Limbs => Object.fromEntries((Object.keys(a) as (keyof Limbs)[]).map((key) => {
  const x = a[key], y = b[key];
  return [key, typeof x === "number" ? lerp(x, y as number, k) : lerp3(x, y as V3, k)];
})) as unknown as Limbs;

/** The joint targets for a knocked out body at time t (s: drives the flailing). */
export function koPose(p: KoPoseInput, t: number): PoseTargets {
  const K = KO_POSE;
  const limp = K.limp[Math.abs(Math.floor(p.seed)) % K.limp.length];
  let air = p.cause === "bullet" ? (p.back ? K.bullet : K.bulletBehind) : K[p.cause];
  let down = p.down;
  if (p.cause === "bonk") {
    // the board outlasts the first touch of the floor, so it topples flat and only then goes limp
    const melt = Math.max(0, Math.min(1, (p.age - K.board.hold) / K.board.melt));
    air = mix(K.bonk, K.limp[2], melt);
    down *= melt;
  }
  const m = mix(air, limp, down);
  if (p.cause === "blast") {
    const f = K.flail, size = Math.exp(-f.fade * p.age) * (1 - down);
    const wave = (rate: number, phase: number) => Math.sin(t * f.rate * rate + phase) * size;
    m.armL = [m.armL[0] + wave(1, 0) * f.arm, 0, m.armL[2] + wave(0.8, 1) * f.arm];
    m.armR = [m.armR[0] + wave(1.1, 2) * f.arm, 0, m.armR[2] + wave(0.9, 3) * f.arm];
    m.legL = [m.legL[0] + wave(0.9, 0.5) * f.leg, 0, m.legL[2]];
    m.legR = [m.legR[0] - wave(0.9, 0.5) * f.leg, 0, m.legR[2]];
  }
  return {
    lean: m.lean, twist: m.twist, head: m.head,
    legs: [{ hip: m.legL, knee: m.kneeL }, { hip: m.legR, knee: m.kneeR }],
    gun: null,
    leftArm: { shoulder: m.armL, elbow: m.elbowL },
    rightArm: { shoulder: m.armR, elbow: m.elbowR },
  };
}

// ---------------------------------------------------------------------------
// End of koPose.ts
// ---------------------------------------------------------------------------
