// Offline solver for the third-person Sakura cuts (writes src/game/yeet/sakuraArmTable.ts). Skipped unless SOLVE=1.
// Each cut is a flat swing: the hand goes in a straight line and the blade turns in one plane, edge first.
import * as THREE from "three";
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { sakuraCutPose } from "../src/core/yeet/sakuraCombo";
import { MaterialBank } from "../src/game/yeet/materials";
import { makeOperative } from "../src/game/yeet/operative";
import { POSE } from "../src/game/yeet/operativePose";
import { sakuraStance } from "../src/game/yeet/sakuraStance";

class PlainBank extends MaterialBank { override paint(): THREE.MeshStandardMaterial { return new THREE.MeshStandardMaterial(); } }

/** Where each cut ends, as the figure sees it: [right, up, forward] of the hand (torso space, m) and of the blade. */
const ENDS: { hand: [number, number, number]; blade: [number, number, number] }[] = [
  { hand: [-0.08, 0.3, 0.42], blade: [-0.9, 0.0, 0.4] }, // 1: level, to the left
  { hand: [0.42, 0.45, 0.25], blade: [0.9, 0.3, 0.25] }, // 2: arm out to the right
  { hand: [-0.02, 0.3, 0.4], blade: [-0.25, -0.93, 0.25] }, // 3: tip at the ground
  { hand: [0.3, 0.7, 0.26], blade: [0.25, 0.9, 0.36] }, // 4: up overhead
  { hand: [0.08, 0.24, 0.46], blade: [0.0, -0.3, 0.95] }, // 5: chopped down, pointing ahead
  { hand: [0.4, 0.68, 0.22], blade: [0.55, 0.8, 0.25] }, // 6: spinning rise, high right
];
const SAMPLES = 11;
const R = Math.PI / 180;

it.skipIf(!process.env.SOLVE)("solves the Sakura arm table", () => {
  const op = makeOperative("#6286d9", new PlainBank());
  const base = { weapon: "sakura" as const, speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };
  op.setPose(base); op.update(1, new THREE.PerspectiveCamera(), true); op.root.updateMatrixWorld(true);
  const f = op.gripFrames()!;
  const wrist = f.right, elbow = wrist.parent!, shoulder = elbow.parent!;
  const g = { s: shoulder.quaternion.clone(), b: -elbow.rotation.x, w: wrist.quaternion.clone() };
  const hilt = f.mount.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wrist.getWorldQuaternion(new THREE.Quaternion()));
  const q4 = (q: THREE.Quaternion) => `[${q.toArray().join(", ")}] as [number, number, number, number]`;
  const UA = -elbow.position.y, LA = -wrist.position.y, S = shoulder.position.clone();
  const LIM = [[-120, 90], [-110, 110], [-90, 90], [8 - g.b / R, 145 - g.b / R], [-85, 85], [-35, 35], [-20, 20]];

  const shoulderTurn = (p: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(p[0] * R, p[1] * R, p[2] * R));
  const arm = (p: number[]) => {
    const sq = new THREE.Quaternion().setFromEuler(new THREE.Euler(p[0] * R, p[1] * R, p[2] * R)).multiply(g.s);
    const eq = sq.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-(g.b + p[3] * R), p[4] * R, 0)));
    const wq = eq.clone().multiply(g.w).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p[5] * R, 0, p[6] * R)));
    const ep = new THREE.Vector3(0, -UA, 0).applyQuaternion(sq).add(S);
    const wp = new THREE.Vector3(0, -LA, 0).applyQuaternion(sq.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-(g.b + p[3] * R), 0, 0)))).add(ep);
    const mq = wq.multiply(hilt.clone().invert());
    return { ep, wp, axis: new THREE.Vector3(0, 0, -1).applyQuaternion(mq), edge: new THREE.Vector3(0, -1, 0).applyQuaternion(mq) };
  };
  /** How deep a point is inside the trunk or head (torso space). */
  const inside = (q: THREE.Vector3, pad: number) => {
    const trunk = q.y < 0.55 && q.y > -0.3 ? Math.max(0, 0.17 + pad - Math.hypot(q.x, q.z * 1.25)) : 0;
    return trunk + Math.max(0, 0.15 + pad - q.distanceTo(new THREE.Vector3(0, 0.72, 0)));
  };

  const v = (a: [number, number, number]) => new THREE.Vector3(-a[0], a[1], a[2]); // the figure's right is -x
  const first = arm([0, 0, 0, 0, 0, 0, 0]);
  const keys = [{ hand: first.wp, blade: first.axis }, ...ENDS.map((k) => ({ hand: v(k.hand), blade: v(k.blade).normalize() }))];
  /** The flat swing at e (0..1) of cut n. */
  const swing = (n: number, e: number) => {
    const a = keys[n - 1], b = keys[n];
    const turn = new THREE.Quaternion().setFromUnitVectors(a.blade, b.blade);
    const blade = a.blade.clone().applyQuaternion(new THREE.Quaternion().slerp(turn, e));
    const hand = a.hand.clone().lerp(b.hand, e);
    hand.z += 0.09 * Math.sin(Math.PI * e); // out in front through the middle
    return { hand, blade };
  };
  /** The yaw the body adds at e (shoulders, hips, spin), so the edge follows how the tip moves in the world. */
  const yaw = (n: number, e: number) => {
    const since = Math.min(0.1999, 0.2 * (1 - Math.cbrt(1 - Math.min(1, Math.max(0, e)))));
    const cut = sakuraCutPose(n, since, 0.2)!, st = sakuraStance(n, since, 0.2)!;
    return -cut.twist * POSE.cut.twist + st.hips * 0.5 - cut.spin * Math.PI * 2;
  };
  const tipAt = (n: number, e: number) => {
    const s = swing(n, e);
    return s.hand.addScaledVector(s.blade, 0.75).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw(n, e));
  };

  let seed = 5; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const table: number[][][] = [];
  let prev = [0, 0, 0, 0, 0, 0, 0];
  for (let n = 1; n <= 6; n++) {
    const rows = [prev.map(Math.round)];
    for (let i = 1; i < SAMPLES; i++) {
      const e = i / (SAMPLES - 1), want = swing(n, e);
      const move = tipAt(n, Math.min(1, e + 0.02)).sub(tipAt(n, e - 0.02)).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw(n, e));
      const edge = move.addScaledVector(want.blade, -move.dot(want.blade)).normalize();
      const turnIn = Math.min(1, e / 0.2); // the wrist rolls over as the cut starts
      const cost = (p: number[]) => {
        const r = arm(p);
        let c = 4 * r.axis.angleTo(want.blade) ** 2 + 14 * r.wp.distanceToSquared(want.hand);
        const flat = edge.clone().addScaledVector(r.axis, -edge.dot(r.axis)).normalize();
        c += 3 * turnIn * r.edge.angleTo(flat) ** 2;
        c += 0.35 * ((p[5] * R) ** 2 + (p[6] * R) ** 2); // a quiet wrist
        // no jumps between samples
        c += 0.6 * p.reduce((s, x, j) => j < 3 ? s : s + ((x - prev[j]) * R) ** 2, 0) + 1.2 * shoulderTurn(p).angleTo(shoulderTurn(prev)) ** 2;
        const mid = r.ep.clone().lerp(r.wp, 0.5);
        let hit = inside(r.ep, 0.07) + inside(mid, 0.06) + inside(r.wp, 0.05);
        for (const d of [0.25, 0.5, 0.8]) hit += inside(r.wp.clone().addScaledVector(r.axis, d), 0.02);
        return c + 60 * hit + 300 * hit * hit;
      };
      const descend = (p: number[]) => {
        let c = cost(p);
        for (const step of [24, 12, 6, 3, 1.5, 0.7]) for (let again = true; again;) {
          again = false;
          for (let j = 0; j < 7; j++) for (const d of [step, -step]) {
            const q = p.slice(); q[j] = Math.min(LIM[j][1], Math.max(LIM[j][0], q[j] + d));
            const qc = cost(q); if (qc < c - 1e-5) { p = q; c = qc; again = true; }
          }
        }
        return { p, c };
      };
      let best = descend(prev.slice());
      for (let t = 0; t < 12; t++) {
        const next = descend(prev.map((x, j) => Math.min(LIM[j][1], Math.max(LIM[j][0], x + (rand() - 0.5) * 90))));
        if (next.c < best.c) best = next;
      }
      prev = best.p;
      rows.push(prev.map((x) => Math.round(x * 10) / 10));
      const r = arm(prev);
      if (i % 5 === 0) console.log(n, e, "aim", (r.axis.angleTo(want.blade) / R).toFixed(0), "edge", (r.edge.angleTo(edge) / R).toFixed(0), "hand", r.wp.distanceTo(want.hand).toFixed(2), "in", (inside(r.ep, 0.05) + inside(r.wp, 0.03)).toFixed(2));
    }
    table.push(rows);
  }
  writeFileSync("src/game/yeet/sakuraArmTable.ts", "// Generated by tests/sakuraSolve.test.ts (SOLVE=1). Do not edit by hand.\n"
    + `/** The guard hold the samples are turned from. */\nexport const SAKURA_REF = {\n  shoulder: ${q4(g.s)},\n  bend: ${g.b},\n  wrist: ${q4(g.w)},\n  hilt: ${q4(hilt)},\n};\nexport const SAKURA_ARM: number[][][] = [\n`
    + table.map((rows, i) => `  [ // cut ${i + 1}\n${rows.map((r) => `    [${r.join(", ")}],`).join("\n")}\n  ],`).join("\n") + "\n];\n");
}, 600000);
