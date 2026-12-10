import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SAKURA_CUTS, SAKURA_TIMING } from "../src/core/yeet/sakuraCombo";
import { SAKURA_FOREARM, sakuraView, WRIST_BEND } from "../src/game/yeet/sakuraView";

const rest = new THREE.Vector3(0.2, -0.21, -0.38), guard = new THREE.Quaternion();
const at = (n: number, since: number) => sakuraView(n, since, SAKURA_TIMING.swing, rest, guard)!;

describe("Sakura cuts in first person", () => {
  it("starts each cut where the last one ended, and never jumps on the way", () => {
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      let was = n === 1 ? { hand: rest, sword: guard } : at(n - 1, SAKURA_TIMING.swing);
      for (let since = 0; since <= SAKURA_TIMING.swing; since += 0.002) {
        const now = at(n, since);
        expect(now.hand.distanceTo(was.hand), `cut ${n} at ${since.toFixed(3)}`).toBeLessThan(0.05);
        expect(now.sword.angleTo(was.sword), `cut ${n} at ${since.toFixed(3)}`).toBeLessThan(0.6);
        was = now;
      }
    }
  });


  it("keeps the wrist near its guard angle: the forearm goes with the blade", () => {
    const forward = new THREE.Vector3(0, 0, -1);
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      for (let since = 0; since <= SAKURA_TIMING.swing; since += 0.01) {
        const { sword, reach, bend } = at(n, since);
        expect(bend).toBeLessThanOrEqual(WRIST_BEND);
        const wrist = forward.clone().applyQuaternion(sword).angleTo(reach) - forward.angleTo(SAKURA_FOREARM);
        expect(Math.abs(wrist), `cut ${n} at ${since}`).toBeLessThanOrEqual(WRIST_BEND + 1e-3);
      }
    }
  });

  it("cuts in one flat arc with the edge leading", () => {
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      const blade = (since: number) => new THREE.Vector3(0, 0, -1).applyQuaternion(at(n, since).sword);
      const normal = blade(0).cross(blade(SAKURA_TIMING.swing)).normalize();
      for (const since of [0.02, 0.04, 0.06, 0.09, 0.12]) {
        expect(Math.abs(blade(since).dot(normal)), `cut ${n} leaves its plane at ${since}`).toBeLessThan(0.01);
        const moving = blade(since + 0.002).sub(blade(since - 0.002)).normalize();
        const edge = new THREE.Vector3(0, -1, 0).applyQuaternion(at(n, since).sword);
        expect(edge.dot(moving), `cut ${n} at ${since}`).toBeGreaterThan(0.95);
      }
    }
  });
});
