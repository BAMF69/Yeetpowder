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
  it("swings from the shoulder and elbow: the wrist stays human and the hilt stays in the hand", () => {
    const op = makeOperative("#6286d9", new PlainBank());
    const camera = new THREE.PerspectiveCamera();
    const base = { weapon: "sakura" as const, speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };
    const at = (n: number, since: number) => {
      op.setPose({ ...base, cut: { n, since, swing: SAKURA_TIMING.swing } });
      op.update(1, camera, true);
      op.root.updateMatrixWorld(true);
      return op.gripFrames()!;
    };
    op.setPose(base); op.update(1, camera, true);
    const guard = op.gripFrames()!.right.quaternion.clone();
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      for (const since of [0, 0.05, 0.1, 0.15, 0.2]) {
        const f = at(n, since);
        expect(THREE.MathUtils.radToDeg(f.right.quaternion.angleTo(guard)), `cut ${n} at ${since}`).toBeLessThan(42);
        expect(f.right.getWorldPosition(new THREE.Vector3()).distanceTo(f.mount.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.01);
      }
    }
  });

  it("leads every cut with the edge", () => {
    const op = makeOperative("#6286d9", new PlainBank());
    const camera = new THREE.PerspectiveCamera();
    const at = (n: number, since: number) => {
      op.setPose({ weapon: "sakura", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0, cut: { n, since, swing: SAKURA_TIMING.swing } });
      op.update(1, camera, true);
      op.root.updateMatrixWorld(true);
      const mount = op.gripFrames()!.mount;
      return { tip: mount.localToWorld(new THREE.Vector3(0, 0, -0.8)), turn: mount.getWorldQuaternion(new THREE.Quaternion()) };
    };
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      for (const since of [0.03, 0.06, 0.09, 0.12, 0.15, 0.17]) {
        const moving = at(n, since + 0.004).tip.sub(at(n, since - 0.004).tip);
        const { turn } = at(n, since);
        const axis = new THREE.Vector3(0, 0, -1).applyQuaternion(turn);
        moving.addScaledVector(axis, -moving.dot(axis)).normalize();
        expect(new THREE.Vector3(0, -1, 0).applyQuaternion(turn).dot(moving), `cut ${n} at ${since}`).toBeGreaterThan(0.9);
      }
    }
  });
});
