import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MaterialBank } from "../src/game/yeet/materials";
import { makeOperative } from "../src/game/yeet/operative";
import { ENDS, GUARD, SAKURA_CUTS, SAKURA_TIMING, sakuraCutPose } from "../src/core/yeet/sakuraCombo";
import { TUNING } from "../src/core/yeet/tuning";

/** Materials without painted textures (Node has no canvas). */
class PlainBank extends MaterialBank {
  override paint(): THREE.MeshStandardMaterial { return new THREE.MeshStandardMaterial(); }
}

const near = (a: object, b: object) => {
  for (const [k, v] of Object.entries(b)) if (k !== "spin") expect((a as Record<string, number>)[k]).toBeCloseTo(v as number, 1);
};

describe("Six-Shot Sakura cuts", () => {
  it("has a keyframed cut for every step of the combo", () => expect(SAKURA_CUTS).toBe(TUNING.sakura.comboMax));

  it("starts each cut where the one before ended, at hand and ULTRASLASH speed", () => {
    for (const swing of [SAKURA_TIMING.swing, TUNING.sakura.ultra.interval]) {
      for (let n = 1; n <= SAKURA_CUTS; n++) {
        near(sakuraCutPose(n, 0, swing)!, ENDS[n - 1]);
        near(sakuraCutPose(n, swing, swing)!, ENDS[n]);
      }
    }
  });

  it("eases back to guard when the chain stops", () => {
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      near(sakuraCutPose(n, SAKURA_TIMING.hold + SAKURA_TIMING.back - 0.001)  ?? GUARD, GUARD);
      expect(sakuraCutPose(n, 2)).toBeNull();
    }
  });
});

describe("Six-Shot Sakura third-person cuts", () => {
  it("leads every cut with the edge and keeps the hand on the hilt", () => {
    const op = makeOperative("#6286d9", new PlainBank());
    const camera = new THREE.PerspectiveCamera();
    const at = (n: number, since: number) => {
      op.setPose({ weapon: "sakura", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0, cut: { n, since, swing: SAKURA_TIMING.swing } });
      op.update(1, camera, true);
      op.root.updateMatrixWorld(true);
      const f = op.gripFrames()!;
      const q = f.mount.getWorldQuaternion(new THREE.Quaternion());
      return { tip: f.mount.localToWorld(new THREE.Vector3(0, 0, -0.8)), edge: new THREE.Vector3(0, -1, 0).applyQuaternion(q),
        axis: new THREE.Vector3(0, 0, -1).applyQuaternion(q), hand: f.right.getWorldPosition(new THREE.Vector3()).distanceTo(f.mount.getWorldPosition(new THREE.Vector3())) };
    };
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      for (const since of [0.04, 0.07, 0.1, 0.13, 0.16]) {
        const moving = at(n, since + 0.004).tip.sub(at(n, since - 0.004).tip);
        const now = at(n, since);
        moving.addScaledVector(now.axis, -moving.dot(now.axis)).normalize();
        expect(now.edge.dot(moving), `cut ${n} at ${since}`).toBeGreaterThan(0.9);
        expect(now.hand, `cut ${n} at ${since}`).toBeLessThan(0.01);
      }
    }
  });
});
