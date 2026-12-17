import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";
import { GET_UPS, LOCOMOTION, sourceOf } from "../src/core/yeet/operatorMoves";
import { ClipLayer, loadOperatorMoves } from "../src/game/yeet/clipLayer";
import type { PoseInput } from "../src/game/yeet/operativePose";

function rig() {
  const root = new THREE.Group();
  function bone(name: string, parent: THREE.Object3D, x: number, y: number) {
    const joint = new THREE.Bone();
    joint.name = name;
    joint.position.set(x, y, 0);
    parent.add(joint);
    return joint;
  }
  const hips = bone("Hips", root, 0, 1);
  const thigh = bone("RightUpLeg", hips, -0.1, 0);
  bone("RightLeg", thigh, 0, -0.45);
  const spine = bone("Spine", hips, 0, 0.2);
  const clavicle = bone("RightShoulder", spine, -0.12, 0.2);
  const shoulder = bone("RightArm", clavicle, -0.12, 0);
  const elbow = bone("RightForeArm", shoulder, -0.28, 0);
  const hand = bone("RightHand", elbow, -0.24, 0);
  return { root, hips, spine, thigh, clavicle, shoulder, elbow, hand };
}

describe("clip layer locomotion", () => {
  it("plays the legs through walk, run, reverse and strafe without changing the upper-body pose", async () => {
    const source = rig();
    const makeClip = (name: string) => new THREE.AnimationClip(name, 4, [
      new THREE.NumberKeyframeTrack("Spine.rotation[z]", [0, 0.5, 1], [0, 0.7, 0]),
      new THREE.NumberKeyframeTrack("RightShoulder.rotation[z]", [0, 0.5, 1], [0, 1.2, 0]),
      new THREE.NumberKeyframeTrack("RightUpLeg.rotation[x]", [0, 0.5, 1], [0, -0.9, 0]),
    ]);
    const animations = [...new Set([LOCOMOTION.walk.clip, LOCOMOTION.run.clip, ...GET_UPS.map(g => g.clip)])].map(makeClip);
    const loader = vi.spyOn(GLTFLoader.prototype, "loadAsync").mockResolvedValue({
      scene: source.root, scenes: [source.root], animations, cameras: [], asset: { version: "2.0" },
      parser: {} as Awaited<ReturnType<GLTFLoader["loadAsync"]>>["parser"], userData: {},
    });
    try {
      const target = rig();
      const layer = new ClipLayer(target.root);
      await Promise.all([sourceOf(LOCOMOTION.walk), ...GET_UPS.map(sourceOf)].map(loadOperatorMoves));

      target.spine.rotation.x = 0.12;
      target.shoulder.rotation.y = 0.68;
      target.elbow.rotation.z = -0.9;
      const protectedBones = [target.hips, target.spine, target.clavicle, target.shoulder, target.elbow, target.hand];
      const pose = protectedBones.map(b => ({ rotation: b.quaternion.clone(), position: b.getWorldPosition(new THREE.Vector3()) }));
      const input: PoseInput = {
        weapon: "reaper", aim: 1, onGround: true, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0, speed: 0,
      };

      for (const [speed, moveAngle] of [[2.5, 0], [7, 0], [2.5, Math.PI], [2.5, Math.PI / 2], [2.5, -Math.PI / 2]]) {
        let legTurn = 0;
        for (let frame = 0; frame < 120; frame++) {
          layer.update({ ...input, speed, moveAngle }, 1 / 60);
          legTurn = Math.max(legTurn, target.thigh.quaternion.angleTo(new THREE.Quaternion()));
          protectedBones.forEach((bone, i) => {
            expect(bone.quaternion.angleTo(pose[i].rotation), bone.name).toBeLessThan(1e-6);
            expect(bone.getWorldPosition(new THREE.Vector3()).distanceTo(pose[i].position), bone.name).toBeLessThan(1e-6);
          });
        }
        expect(legTurn).toBeGreaterThan(0.15);
      }

      // Whole-body get-ups still drive the upper body.
      const index = GET_UPS.findIndex(g => g.start < 1);
      const getUp = GET_UPS[index];
      layer.update({ ...input, getUp: { id: index, elapsed: (0.5 - getUp.start) / getUp.speed } }, 0);
      expect(layer.bodyWeight).toBe(1);
      expect(target.clavicle.quaternion.angleTo(pose[2].rotation)).toBeGreaterThan(0.5);
      layer.dispose();
    } finally {
      loader.mockRestore();
    }
  });
});

describe("clip rig fingers", () => {
  it("finds finger bones under Mixamo and plain names, and drives them when both rigs have them", async () => {
    const { canonicalBones, Retargeter } = await import("../src/game/yeet/clipRig");
    const rig = (prefix: string) => {
      const root = new THREE.Group();
      const hips = new THREE.Bone(); hips.name = `${prefix}Hips`; root.add(hips);
      const hand = new THREE.Bone(); hand.name = `${prefix}LeftHand`; hand.position.set(0.5, 1, 0); hips.add(hand);
      let parent: THREE.Bone = hand;
      const chain: THREE.Bone[] = [];
      for (const k of [1, 2, 3, 4]) { const b = new THREE.Bone(); b.name = `${prefix}LeftHandIndex${k}`; b.position.set(0.03, 0, 0); parent.add(b); chain.push(b); parent = b; }
      root.updateMatrixWorld(true);
      return { root, chain };
    };
    const src = rig("mixamorig"), dst = rig("");
    expect(canonicalBones(src.root).has("lefthandindex1")).toBe(true);
    expect(canonicalBones(dst.root).has("lefthandindex4")).toBe(true);
    const r = new Retargeter(src.root, dst.root);
    src.chain[0].rotation.z = 0.8; // curl the source index finger
    src.root.updateMatrixWorld(true);
    r.apply({ inPlace: true });
    expect(dst.chain[0].quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0.8, 3);
  });
});

describe("get-up weight", () => {
  it("holds full weight every frame while a get-up plays (no fall back once it reaches 1)", async () => {
    const { getUpWeight } = await import("../src/game/yeet/clipLayer");
    let w = 0;
    for (const dt of [1 / 60, 0.1, 0.1, 1 / 60, 0.05, 0.1]) {
      w = getUpWeight(w, true, dt);
      expect(w).toBe(1);
    }
  });
  it("fades out over getUpOut once it ends", async () => {
    const { getUpWeight, CLIP_LAYER } = await import("../src/game/yeet/clipLayer");
    expect(getUpWeight(1, false, CLIP_LAYER.getUpOut / 2)).toBeCloseTo(0.5);
    expect(getUpWeight(0.2, false, 1)).toBe(0);
    expect(getUpWeight(1, false, 0)).toBe(0);
  });
});
