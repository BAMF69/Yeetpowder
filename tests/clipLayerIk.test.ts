// ---------------------------------------------------------------------------
// clipLayerIk.test.ts
// Purpose : The arm solve the clip layer's sway uses to put the hands back on the gun: two-bone IK reaches a target
//           in reach, bends toward the pole, keeps bone lengths and sets the hand's turn; a target out of reach is
//           reached after the shoulder rolls toward it.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { reachWithShoulder, solveTwoBone } from "../src/game/yeet/clipLayer";

/** root -> clavicle (at the origin) -> upper arm 0.15 m out -> forearm 0.3 m -> hand 0.3 m, along +X. */
function arm() {
  const root = new THREE.Group();
  const clav = new THREE.Object3D(), upper = new THREE.Object3D(), lower = new THREE.Object3D(), hand = new THREE.Object3D();
  root.add(clav); clav.add(upper); upper.add(lower); lower.add(hand);
  upper.position.set(0.15, 0, 0); lower.position.set(0.3, 0, 0); hand.position.set(0.3, 0, 0);
  root.updateMatrixWorld(true);
  return { root, clav, upper, lower, hand };
}
const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

describe("clip layer arm solve", () => {
  it("reaches a target in reach, bends toward the pole, keeps lengths, sets the hand turn", () => {
    const a = arm();
    const target = new THREE.Vector3(0.45, 0.2, 0.1);
    const pole = new THREE.Vector3(0.3, -1, 0);
    const handQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
    solveTwoBone(a.upper, a.lower, a.hand, target, pole, handQ);
    expect(wp(a.hand).distanceTo(target)).toBeLessThan(1e-4);
    expect(wp(a.upper).distanceTo(wp(a.lower))).toBeCloseTo(0.3, 5);
    expect(wp(a.lower).distanceTo(wp(a.hand))).toBeCloseTo(0.3, 5);
    expect(wp(a.lower).y).toBeLessThan(0.1); // the elbow bends down, toward the pole
    expect(a.hand.getWorldQuaternion(new THREE.Quaternion()).angleTo(handQ)).toBeLessThan(1e-4);
  });

  it("a target just out of the arm's reach is reached once the shoulder rolls toward it", () => {
    const a = arm();
    const target = new THREE.Vector3(0.7, 0.25, 0); // 0.604 m from the shoulder joint, the arm is 0.6 m
    expect(wp(a.upper).distanceTo(target)).toBeGreaterThan(0.6);
    reachWithShoulder(a.upper, a.lower, a.hand, target);
    expect(wp(a.upper).distanceTo(target)).toBeLessThanOrEqual(0.6);
    solveTwoBone(a.upper, a.lower, a.hand, target, new THREE.Vector3(0.3, -1, 0), new THREE.Quaternion());
    expect(wp(a.hand).distanceTo(target)).toBeLessThan(1e-3);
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
