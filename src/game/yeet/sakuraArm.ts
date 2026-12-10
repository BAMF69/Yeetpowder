// ---------------------------------------------------------------------------
// sakuraArm.ts
// Purpose : Third person: the Sakura's cuts as right-arm joint turns, so the shoulder and elbow do the swinging, the
//           wrist stays within human limits, and the sword simply follows the hand. Each cut is a flat sword swing
//           (hand in a straight line, blade in one plane, edge first) that the arm is solved onto.
// Usage   : const j = sakuraArmJoints(guard, cut, since, swing)   // offsets from guard; null when no cut is posing
// Notes   : `guard` is the figure's own guard hold: operators differ in arm length and in how the hilt sits in the
//           hand, so one table of angles can't serve them all. Solved once per figure shape and cached (a few tens
//           of ms the first time a cut plays). Edit ENDS to change where a cut finishes.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { sakuraCutPose, sakuraCutWeights, sakuraSwingEase } from "../../core/yeet/sakuraCombo";
import { POSE } from "./operativePose";
import { sakuraStance } from "./sakuraStance";

/** The right arm at guard, in the torso's space. */
export interface GuardArm {
  shoulder: THREE.Quaternion;
  /** Elbow bend (rad). */
  bend: number;
  wrist: THREE.Quaternion;
  /** The hand's turn on the sword: wrist relative to the weapon mount. */
  hilt: THREE.Quaternion;
  /** Where the shoulder joint sits, and the two arm segments' lengths (m). */
  at: THREE.Vector3;
  upper: number;
  lower: number;
}

export interface ArmJoints {
  /** The shoulder's turn from guard, in the torso's frame. */
  shoulder: THREE.Quaternion;
  /** From guard (rad). */
  bend: number;
  twist: number;
  flex: number;
  side: number;
}

/** Where each cut ends, as the figure sees it: [right, up, forward] of the hand (torso space, m) and of the blade. */
const ENDS: readonly { hand: [number, number, number]; blade: [number, number, number]; elbow?: number; elbowAt?: [number, number, number] }[] = [
  // elbow: the bend (degrees) the cut should finish with, where the sword's place alone doesn't settle it
  // elbowAt: where the elbow should finish, [right, up, forward] of the shoulder (m)
  { hand: [-0.08, 0.3, 0.42], blade: [-0.9, 0.0, 0.4] }, // 1: level, to the left
  { hand: [0.42, 0.45, 0.25], blade: [0.9, 0.3, 0.25] }, // 2: arm out to the right
  { hand: [-0.02, 0.38, 0.42], blade: [-0.25, -0.84, 0.48] }, // 3: tip toward the ground, just clear of it
  { hand: [0.42, 0.92, 0.22], blade: [0.25, 0.55, 0.8], elbow: 22, elbowAt: [0.17, 0.2, 0.14] }, // 4: arm reaching up overhead
  { hand: [0.08, 0.24, 0.46], blade: [0.0, -0.3, 0.95] }, // 5: chopped down, pointing ahead
  { hand: [0.4, 0.68, 0.22], blade: [0.55, 0.8, 0.25] }, // 6: spinning rise, high right
];

const SAMPLES = 9;
/** The blade from the grip to its tip (m), and the floor under the torso's origin when standing. */
const BLADE = 1.0, FLOOR = -0.95;
/** Degrees from guard: shoulder x, y, z, elbow bend (set per guard), forearm twist, wrist flex, wrist side. */
const LIMITS: [number, number][] = [[-120, 90], [-110, 110], [-90, 90], [0, 0], [-85, 85], [-35, 35], [-20, 20]];
const R = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

const quat = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * R, y * R, z * R));
const clamp = THREE.MathUtils.clamp;

/** The arm and sword a set of joint offsets gives. */
function arm(g: GuardArm, p: readonly number[]) {
  const bend = g.bend + p[3] * R;
  const upper = quat(p[0], p[1], p[2]).multiply(g.shoulder);
  const hand = upper.clone().multiply(quat(0, 0, 0).setFromEuler(new THREE.Euler(-bend, p[4] * R, 0)))
    .multiply(g.wrist).multiply(quat(p[5], 0, p[6]));
  const fold = new THREE.Vector3(0, 0, 1).applyQuaternion(upper); // the way the forearm closes on the upper arm
  const elbow = new THREE.Vector3(0, -g.upper, 0).applyQuaternion(upper).add(g.at);
  const wrist = new THREE.Vector3(0, -g.lower, 0)
    .applyQuaternion(upper.multiply(quat(-bend / R, 0, 0))).add(elbow);
  const mount = hand.multiply(g.hilt.clone().invert());
  return { fold, elbow, wrist, axis: new THREE.Vector3(0, 0, -1).applyQuaternion(mount), edge: new THREE.Vector3(0, -1, 0).applyQuaternion(mount) };
}

/** Which way an elbow may close (torso space): forward and in toward the chest. */
const FOLD = new THREE.Vector3(1, 0, 1).normalize();

/** How far an arm is from one a person could make: the elbow behind the shoulder, or folding out and back. */
function backwards(g: GuardArm, r: { elbow: THREE.Vector3; fold: THREE.Vector3 }): number {
  return 40 * Math.max(0, g.at.z + 0.03 - r.elbow.z) ** 2 + 12 * Math.max(0, 0.45 - r.fold.dot(FOLD)) ** 2;
}

/** How deep a point is inside the trunk or head (torso space). */
function inside(q: THREE.Vector3, pad: number): number {
  const trunk = q.y < 0.55 && q.y > -0.3 ? Math.max(0, 0.17 + pad - Math.hypot(q.x, q.z * 1.25)) : 0;
  return trunk + Math.max(0, 0.15 + pad - Math.hypot(q.x, q.y - 0.72, q.z));
}

/** The yaw the body adds at e (shoulders, hips, spin), so the edge follows how the tip moves in the world. */
function bodyYaw(n: number, e: number): number {
  const since = Math.min(0.1999, 0.2 * (1 - Math.cbrt(1 - clamp(e, 0, 1)))); // the time sakuraSwingEase reaches e
  const cut = sakuraCutPose(n, since, 0.2)!, stance = sakuraStance(n, since, 0.2)!;
  return -cut.twist * POSE.cut.twist + stance.hips * 0.5 - cut.spin * Math.PI * 2;
}

/** The flat swing of cut n at e (0..1): the hand and blade it should have. */
function swung(g: GuardArm, n: number, e: number) {
  const v = (a: readonly [number, number, number]) => new THREE.Vector3(-a[0], a[1], a[2]); // the figure's right is -x
  const key = (i: number) => {
    if (i === 0) { const rest = arm(g, [0, 0, 0, 0, 0, 0, 0]); return { hand: rest.wrist, blade: rest.axis }; }
    return { hand: v(ENDS[i - 1].hand), blade: v(ENDS[i - 1].blade).normalize() };
  };
  const a = key(n - 1), b = key(n);
  const turn = new THREE.Quaternion().setFromUnitVectors(a.blade, b.blade);
  const blade = a.blade.applyQuaternion(new THREE.Quaternion().slerp(turn, e));
  const hand = a.hand.lerp(b.hand, e);
  hand.z += 0.09 * Math.sin(Math.PI * e); // out in front through the middle
  return { hand, blade };
}

/** Joint samples along cut n, starting where `from` (the cut before) ended. */
function solveCut(g: GuardArm, n: number, from: number[]): number[][] {
  const limits = LIMITS.map((l) => l.slice());
  limits[3] = [8 - g.bend / R, 145 - g.bend / R];
  let seed = 5 + n;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tip = (e: number) => { const s = swung(g, n, e); return s.hand.addScaledVector(s.blade, 0.75).applyAxisAngle(UP, bodyYaw(n, e)); };

  const rows = [from.slice()];
  let prev = from;
  for (let i = 1; i < SAMPLES; i++) {
    const e = i / (SAMPLES - 1), want = swung(g, n, e);
    const move = tip(Math.min(1, e + 0.02)).sub(tip(e - 0.02)).applyAxisAngle(UP, -bodyYaw(n, e));
    const edge = move.addScaledVector(want.blade, -move.dot(want.blade)).normalize();
    const turnIn = Math.min(1, e / 0.2); // the wrist rolls over as the cut starts
    const before = quat(prev[0], prev[1], prev[2]);
    const floor = FLOOR + sakuraStance(n, Math.min(0.1999, 0.2 * (1 - Math.cbrt(1 - e))), 0.2)!.sink + 0.08;
    const bent = ENDS[n - 1].elbow, at = ENDS[n - 1].elbowAt;
    const elbowAt = at && new THREE.Vector3(-at[0], at[1], at[2]).add(g.at);
    const flat = new THREE.Vector3(), mid = new THREE.Vector3();
    const cost = (p: number[]) => {
      const r = arm(g, p);
      let c = 4 * r.axis.angleTo(want.blade) ** 2 + 14 * r.wrist.distanceToSquared(want.hand);
      flat.copy(edge).addScaledVector(r.axis, -edge.dot(r.axis)).normalize();
      c += 3 * turnIn * r.edge.angleTo(flat) ** 2;
      c += 0.35 * ((p[5] * R) ** 2 + (p[6] * R) ** 2); // a quiet wrist
      for (let j = 3; j < 7; j++) c += 0.6 * ((p[j] - prev[j]) * R) ** 2; // no jumps between samples
      c += 1.2 * quat(p[0], p[1], p[2]).angleTo(before) ** 2;
      let hit = inside(r.elbow, 0.07) + inside(mid.copy(r.elbow).lerp(r.wrist, 0.5), 0.06) + inside(r.wrist, 0.05);
      for (const d of [0.25, 0.5, 0.8]) hit += inside(mid.copy(r.wrist).addScaledVector(r.axis, d), 0.02);
      if (bent !== undefined) c += 30 * e * e * e * (g.bend + p[3] * R - bent * R) ** 2;
      if (elbowAt) c += 90 * e * e * e * r.elbow.distanceToSquared(elbowAt);
      c += 80 * Math.max(0, floor - (r.wrist.y + r.axis.y * BLADE)) ** 2; // the tip stays out of the ground
      return c + 60 * hit + 300 * hit * hit + backwards(g, r);
    };
    const descend = (p: number[]) => {
      let c = cost(p);
      for (const step of [24, 12, 6, 3, 1.5]) {
        for (let again = true, pass = 0; again && pass < 6; pass++) {
          again = false;
          for (let j = 0; j < 7; j++) {
            for (const d of [step, -step]) {
              const q = p.slice();
              q[j] = clamp(q[j] + d, limits[j][0], limits[j][1]);
              const qc = cost(q);
              if (qc < c - 1e-4) { p = q; c = qc; again = true; break; }
            }
          }
        }
      }
      return { p, c };
    };
    let best = descend(prev.slice());
    for (let t = 0; t < (i === 1 ? 6 : elbowAt && e > 0.7 ? 14 : 2); t++) {
      const next = descend(prev.map((x, j) => clamp(x + (rand() - 0.5) * (elbowAt ? 220 : 90), limits[j][0], limits[j][1])));
      if (next.c < best.c) best = next;
    }
    prev = best.p;
    rows.push(prev);
  }
  return rows;
}

/**
 * The swing between two ending poses, both kept exactly: every sample between is fitted to a flat swing (hand in a
 * straight line, blade turning in one plane, edge first) while staying close to its neighbours, so nothing jerks.
 */
function smoothCut(g: GuardArm, n: number, from: number[], to: number[]): number[][] {
  const a = arm(g, from), b = arm(g, to);
  const turn = new THREE.Quaternion().setFromUnitVectors(a.axis, b.axis), none = new THREE.Quaternion();
  const path = (e: number) => {
    const blade = a.axis.clone().applyQuaternion(none.identity().slerp(turn, clamp(e, 0, 1)));
    const hand = a.wrist.clone().lerp(b.wrist, e);
    hand.z += 0.07 * Math.sin(Math.PI * clamp(e, 0, 1));
    return { hand, blade };
  };
  const tip = (e: number) => { const s = path(e); return s.hand.addScaledVector(s.blade, 0.75).applyAxisAngle(UP, bodyYaw(n, e)); };
  const limits = LIMITS.map((l) => l.slice());
  limits[3] = [8 - g.bend / R, 145 - g.bend / R];
  const rows = Array.from({ length: SAMPLES }, (_, i) => from.map((v, j) => v + (to[j] - v) * (i / (SAMPLES - 1))));

  const wants = rows.map((_, i) => {
    const e = i / (SAMPLES - 1), want = path(e);
    const move = tip(Math.min(1, e + 0.02)).sub(tip(Math.max(0, e - 0.02))).applyAxisAngle(UP, -bodyYaw(n, e));
    const edge = move.addScaledVector(want.blade, -move.dot(want.blade)).normalize();
    const floor = FLOOR + sakuraStance(n, Math.min(0.1999, 0.2 * (1 - Math.cbrt(1 - Math.min(e, 0.999)))), 0.2)!.sink + 0.08;
    return { e, ...want, edge, floor };
  });
  const flat = new THREE.Vector3(), mid = new THREE.Vector3();
  const cost = (p: number[], i: number) => {
    const w = wants[i], r = arm(g, p);
    let c = 4 * r.axis.angleTo(w.blade) ** 2 + 10 * r.wrist.distanceToSquared(w.hand);
    flat.copy(w.edge).addScaledVector(r.axis, -w.edge.dot(r.axis)).normalize();
    c += 6 * Math.min(1, w.e / 0.4) * r.edge.angleTo(flat) ** 2;
    c += 0.35 * ((p[5] * R) ** 2 + (p[6] * R) ** 2);
    // close to the samples either side
    const before = rows[i - 1], after = rows[i + 1];
    // and the blend towards each of them must keep the blade on the swing, or it whips about between samples
    for (const [next, j] of [[before, i - 1], [after, i + 1]] as const) {
      for (const k of [0.33, 0.67]) {
        const between = arm(g, p.map((v, d) => v + (next[d] - v) * k));
        c += 15 * between.axis.angleTo(path(w.e + (wants[j].e - w.e) * k).blade) ** 2;
      }
    }
    for (let j = 3; j < 7; j++) c += 1.5 * ((p[j] - (before[j] + after[j]) / 2) * R) ** 2;
    const here = quat(p[0], p[1], p[2]);
    c += 1.5 * (here.angleTo(quat(before[0], before[1], before[2])) ** 2 + here.angleTo(quat(after[0], after[1], after[2])) ** 2);
    let hit = inside(r.elbow, 0.07) + inside(mid.copy(r.elbow).lerp(r.wrist, 0.5), 0.06) + inside(r.wrist, 0.05);
    for (const d of [0.25, 0.5, 0.8]) hit += inside(mid.copy(r.wrist).addScaledVector(r.axis, d), 0.02);
    c += 80 * Math.max(0, w.floor - (r.wrist.y + r.axis.y * BLADE)) ** 2;
    return c + 60 * hit + 300 * hit * hit + backwards(g, r);
  };
  let seed = 41 + n;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const descend = (start: number[], i: number) => {
    let p = start, c = cost(p, i);
    for (const step of [16, 8, 4, 2, 1]) {
      for (let j = 0; j < 7; j++) {
        for (const d of [step, -step]) {
          const q = p.slice();
          q[j] = clamp(q[j] + d, limits[j][0], limits[j][1]);
          const qc = cost(q, i);
          if (qc < c - 1e-5) { p = q; c = qc; break; }
        }
      }
    }
    return { p, c };
  };
  for (let sweep = 0; sweep < 14; sweep++) {
    for (let i = 1; i < SAMPLES - 1; i++) {
      let best = descend(rows[i], i);
      if (sweep < 3) {
        for (let t = 0; t < 5; t++) {
          const next = descend(rows[i].map((x, j) => clamp(x + (rand() - 0.5) * 80, limits[j][0], limits[j][1])), i);
          if (next.c < best.c) best = next;
        }
      }
      rows[i] = best.p;
    }
  }
  return rows;
}

const solved = new Map<string, { ends: number[][][]; cuts: number[][][] }>();

/** The samples for cut n on a figure shaped like g, solving it (and the cuts before it) the first time. */
function table(g: GuardArm, n: number): number[][] {
  const key = [...g.hilt.toArray(), ...g.wrist.toArray(), g.bend, g.upper, g.lower, g.at.x, g.at.y].map((v) => v.toFixed(1)).join();
  let done = solved.get(key);
  if (!done) solved.set(key, done = { ends: [], cuts: [] });
  while (done.cuts.length < n) {
    // `ends` places each ending pose (solveCut, as approved); the swing shown between them is smoothCut's
    const from = done.ends.length ? done.ends[done.ends.length - 1][SAMPLES - 1] : [0, 0, 0, 0, 0, 0, 0];
    const placed = solveCut(g, done.ends.length + 1, from);
    done.ends.push(placed);
    done.cuts.push(smoothCut(g, done.cuts.length + 1, from, placed[SAMPLES - 1]));
  }
  return done.cuts[n - 1];
}

export function sakuraArmJoints(g: GuardArm, cut: number, since: number, swing: number): ArmJoints | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const rows = table(g, cut);
  const at = sakuraSwingEase(since / swing) * (rows.length - 1);
  const i = Math.min(rows.length - 2, Math.floor(at)), k = at - i;
  const a = rows[i], b = rows[i + 1];
  const shoulder = quat(a[0], a[1], a[2]).slerp(quat(b[0], b[1], b[2]), k);
  const [bend, twist, flex, side] = [3, 4, 5, 6].map((j) => (a[j] + (b[j] - a[j]) * k) * R);
  if (since < swing) return { shoulder, bend, twist, flex, side };
  // held, then easing back to guard
  return { shoulder: new THREE.Quaternion().slerp(shoulder, w.to), bend: bend * w.to, twist: twist * w.to, flex: flex * w.to, side: side * w.to };
}
