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
      for (const since of [0.02, 0.04, 0.06, 0.09, 0.12]) {
        const moving = at(n, since + 0.004).tip.sub(at(n, since - 0.004).tip);
        const { turn } = at(n, since);
        const axis = new THREE.Vector3(0, 0, -1).applyQuaternion(turn);
        moving.addScaledVector(axis, -moving.dot(axis)).normalize();
        expect(new THREE.Vector3(0, -1, 0).applyQuaternion(turn).dot(moving), `cut ${n} at ${since}`).toBeGreaterThan(since < 0.03 ? 0.8 : 0.9); // the wrist is still turning over as the shot fires
      }
    }
  });

  it("swings the same whatever hold the operator has at guard", () => {
    const blade = (turned: number) => {
      const op = makeOperative("#6286d9", new PlainBank());
      op.setGripAdjustment({ gun: { position: [0, 0, 0], rotation: [turned, turned, 0] }, right: { position: [0, 0, 0], rotation: [turned, 0, 0] } });
      const camera = new THREE.PerspectiveCamera();
      const base = { weapon: "sakura" as const, speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };
      op.setPose(base); op.update(1, camera, true);
      op.setPose({ ...base, cut: { n: 3, since: 0.2, swing: SAKURA_TIMING.swing } }); op.update(1, camera, true);
      op.root.updateMatrixWorld(true);
      return new THREE.Vector3(0, 0, -1).applyQuaternion(op.gripFrames()!.mount.getWorldQuaternion(new THREE.Quaternion()));
    };
    expect(blade(0).angleTo(blade(40))).toBeLessThan(0.01);
    expect(blade(0).y).toBeLessThan(-0.85); // cut 3 ends with the tip at the ground
  });

  it("keeps both soles flat on the floor through every cut", () => {
    const op = makeOperative("#6286d9", new PlainBank());
    const camera = new THREE.PerspectiveCamera();
    const pose = (since: number, n: number) => {
      op.setPose({ weapon: "sakura", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0, cut: { n, since, swing: SAKURA_TIMING.swing } });
      op.update(1, camera, true);
      op.root.updateMatrixWorld(true);
    };
    const feet: THREE.Object3D[] = [];
    pose(0, 1);
    // the ankles are the joints a shin's length (0.4 m) under a knee
    op.root.traverse((o) => { if (Math.abs(o.position.y + 0.4) < 1e-6 && !(o instanceof THREE.Mesh)) feet.push(o); });
    expect(feet).toHaveLength(2);
    const floor = feet[0].getWorldPosition(new THREE.Vector3()).y;
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      for (const since of [0.01, 0.05, 0.1, 0.2]) {
        pose(since, n);
        for (const foot of feet) {
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(foot.getWorldQuaternion(new THREE.Quaternion()));
          expect(up.y, `cut ${n} at ${since}`).toBeGreaterThan(0.999);
          expect(Math.abs(foot.getWorldPosition(new THREE.Vector3()).y - floor), `cut ${n} at ${since}`).toBeLessThan(0.04);
        }
      }
    }
  });

  it("keeps the elbow and forearm outside the body", () => {
    const op = makeOperative("#6286d9", new PlainBank());
    const camera = new THREE.PerspectiveCamera();
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      for (let since = 0; since <= 0.2; since += 0.01) {
        op.setPose({ weapon: "sakura", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0, cut: { n, since, swing: SAKURA_TIMING.swing } });
        op.update(1, camera, true);
        op.root.updateMatrixWorld(true);
        const wrist = op.gripFrames()!.right, elbow = wrist.parent!, torso = elbow.parent!.parent!;
        const e = torso.worldToLocal(elbow.getWorldPosition(new THREE.Vector3()));
        const w = torso.worldToLocal(wrist.getWorldPosition(new THREE.Vector3()));
        for (const q of [e, e.clone().lerp(w, 0.5), w]) {
          if (q.y < 0.55) expect(Math.hypot(q.x, q.z * 1.25), `cut ${n} at ${since.toFixed(2)}`).toBeGreaterThan(0.18);
        }
      }
    }
  });
});
