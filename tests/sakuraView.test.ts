import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SAKURA_CUTS, SAKURA_TIMING } from "../src/core/yeet/sakuraCombo";
import { sakuraView, seatFist } from "../src/game/yeet/sakuraView";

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

  it("keeps the fist's knuckle row on the handle", () => {
    const glove = new THREE.Object3D();
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      const { sword } = at(n, SAKURA_TIMING.swing);
      seatFist(glove, sword, new THREE.Vector3(-0.1, 0.2, -0.5));
      const across = new THREE.Vector3(1, 0, 0).applyQuaternion(glove.quaternion);
      expect(across.dot(new THREE.Vector3(0, 0, -1).applyQuaternion(sword))).toBeCloseTo(1, 5);
    }
  });
});
