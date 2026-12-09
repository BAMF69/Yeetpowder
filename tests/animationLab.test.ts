// ---------------------------------------------------------------------------
// animationLab.test.ts
// Purpose : The Animation Lab's engine-free logic: bone-name mapping between the Mixamo and Meshy rigs, the
//           retargeter (a bone points where its source points, whatever each rig's rest pose), the procedural
//           moves' shot timing, and the clip/file labels.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { canonicalBones, readRest, Retargeter } from "../src/lab/rig";
import { shotsBetween } from "../src/lab/proceduralActors";
import { prettyClipName, shortFileLabel } from "../src/lab/library";
import { searchText, viewsOf, weaponFor } from "../src/lab/catalog";
import { ANIMATION_GAPS, GAP_CANDIDATES } from "../src/lab/gaps";
import { PROCEDURAL } from "../src/lab/procedural";
import { fitTurn } from "../src/lab/weaponFit";

/** A minimal rig: hips > spine chain > right arm > forearm > hand; names from `names`. */
function rig(names: Record<string, string>, armDown: number, armatureScale = 1): { root: THREE.Group; bone: (k: string) => THREE.Bone } {
  const root = new THREE.Group();
  const armature = new THREE.Group();
  armature.scale.setScalar(armatureScale);
  root.add(armature);
  const make = (k: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const b = new THREE.Bone();
    b.name = names[k];
    b.position.set(x, y, z).divideScalar(armatureScale);
    parent.add(b);
    return b;
  };
  const hips = make("hips", armature, 0, 1, 0);
  const s1 = make("spine_a", hips, 0, 0.1, 0);
  const s2 = make("spine_b", s1, 0, 0.1, 0);
  const s3 = make("spine_c", s2, 0, 0.1, 0);
  const neck = make("neck", s3, 0, 0.15, 0);
  make("head", neck, 0, 0.1, 0);
  const sh = make("rightshoulder", s3, -0.1, 0.1, 0);
  // the arm points out to -X, tilted down by armDown rad (0 = T-pose)
  const arm = make("rightarm", sh, -0.1, 0, 0);
  const dir = new THREE.Vector3(-Math.cos(armDown), -Math.sin(armDown), 0).multiplyScalar(0.3);
  const fore = make("rightforearm", arm, dir.x, dir.y, 0);
  make("righthand", fore, dir.x, dir.y, 0);
  root.updateMatrixWorld(true);
  const find = (k: string) => { let f: THREE.Bone | undefined; root.traverse((o) => { if (o.name === names[k]) f = o as THREE.Bone; }); return f!; };
  return { root, bone: find };
}

const MIXAMO: Record<string, string> = {
  hips: "mixamorigHips", spine_a: "mixamorigSpine", spine_b: "mixamorigSpine1", spine_c: "mixamorigSpine2", neck: "mixamorigNeck",
  head: "mixamorigHead", rightshoulder: "mixamorigRightShoulder", rightarm: "mixamorigRightArm", rightforearm: "mixamorigRightForeArm", righthand: "mixamorigRightHand",
};
const MESHY: Record<string, string> = {
  hips: "Hips", spine_a: "Spine02", spine_b: "Spine01", spine_c: "Spine", neck: "neck",
  head: "Head", rightshoulder: "RightShoulder", rightarm: "RightArm", rightforearm: "RightForeArm", righthand: "RightHand",
};

describe("canonicalBones", () => {
  it("maps Mixamo's Spine/Spine1/Spine2 and Meshy's Spine02/Spine01/Spine to the same chain", () => {
    const a = canonicalBones(rig(MIXAMO, 0).root);
    const b = canonicalBones(rig(MESHY, 0).root);
    expect(a.get("spine_a")!.name).toBe("mixamorigSpine");
    expect(b.get("spine_a")!.name).toBe("Spine02");
    expect(b.get("spine_c")!.name).toBe("Spine");
    expect(a.get("neck")!.name).toBe("mixamorigNeck");
    expect(b.get("neck")!.name).toBe("neck");
    expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
  });

  it("maps Quaternius wrist and spine names with or without the glTF loader's punctuation", () => {
    // The SWAT rig is detected from both sides, including UpperArm.L.
    const source = rig({ ...MESHY, spine_a: "Abdomen", spine_b: "Torso", spine_c: "Chest",
      rightarm: "UpperArm.R", rightforearm: "LowerArmR", righthand: "Wrist.R", rightshoulder: "ShoulderR" }, 0).root;
    const left = new THREE.Bone(); left.name = "UpperArmL"; source.add(left);
    const swat = canonicalBones(source);
    expect(swat.get("spine_a")?.name).toBe("Abdomen");
    expect(swat.get("rightforearm")?.name).toBe("LowerArmR");
    expect(swat.get("righthand")?.name).toBe("Wrist.R");
  });
});

describe("Retargeter", () => {
  const forearmDir = (r: ReturnType<typeof rig>) => {
    const a = r.bone("rightforearm").getWorldPosition(new THREE.Vector3());
    const b = r.bone("righthand").getWorldPosition(new THREE.Vector3());
    return b.sub(a).normalize();
  };

  it("points the target's bones where the source's point, across T-pose vs A-pose and an armature scale", () => {
    const src = rig(MIXAMO, 0, 0.01); // Mixamo export: T-pose under a 0.01 armature
    const dst = rig(MESHY, 0.7); // an operator resting in an A-pose
    const rt = new Retargeter(src.root, dst.root, readRest(src.root), readRest(dst.root));
    // the clip raises the arm forward and bends the elbow
    src.bone("rightarm").rotation.set(0, -1.1, 0.3);
    src.bone("rightforearm").rotation.set(0, 0, 0.9);
    rt.apply({ inPlace: false });
    src.root.updateMatrixWorld(true);
    dst.root.updateMatrixWorld(true);
    expect(forearmDir(dst).distanceTo(forearmDir(src))).toBeLessThan(1e-4);
  });

  it("keeps the hips on the spot when in place, and scales their travel by hip height", () => {
    const src = rig(MIXAMO, 0, 0.01);
    const dst = rig(MESHY, 0);
    const rt = new Retargeter(src.root, dst.root, readRest(src.root), readRest(dst.root));
    src.bone("hips").position.set(0.5, 0.9, 2).divideScalar(0.01);
    rt.apply({ inPlace: true });
    const p = dst.bone("hips").getWorldPosition(new THREE.Vector3());
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.z).toBeCloseTo(0, 5);
    expect(p.y).toBeCloseTo(0.9, 5);
    rt.apply({ inPlace: false });
    expect(dst.bone("hips").getWorldPosition(new THREE.Vector3()).z).toBeCloseTo(2, 5);
  });
});

describe("shotsBetween", () => {
  it("fires a single shot once, when its time is crossed", () => {
    expect(shotsBetween({ at: 0.5 }, 0, 0.4)).toBe(0);
    expect(shotsBetween({ at: 0.5 }, 0.4, 0.6)).toBe(1);
    expect(shotsBetween({ at: 0.5 }, 0.6, 0.9)).toBe(0);
  });
  it("counts a stream's shots in a step", () => {
    expect(shotsBetween({ at: 0, every: 0.1 }, 0.05, 0.36)).toBe(3); // 0.1, 0.2, 0.3
    expect(shotsBetween(undefined, 0, 1)).toBe(0);
  });
});

describe("labels", () => {
  it("shortens Meshy export names and clip names", () => {
    expect(shortFileLabel("Meshy_AI_Tactical_Character_Rigged_20261122_animated_mixamo_All_animation (1).glb")).toBe("All animation (1)");
    expect(prettyClipName("_360_Power_Spin_Jump")).toBe("360 Power Spin Jump");
  });
});

describe("animation gaps", () => {
  it("keeps installed get-ups and flips playable while linking gaps to valid game fallbacks", () => {
    const playable = new Set(PROCEDURAL.map((move) => move.id));
    const gaps = new Set(ANIMATION_GAPS.map((gap) => gap.id));
    expect(gaps.size).toBe(ANIMATION_GAPS.length);
    expect(["gap:stand_back", "gap:stand_front", "gap:flip_front", "gap:flip_side"].filter((id) => gaps.has(id))).toEqual([]);
    for (const gap of ANIMATION_GAPS) {
      if (gap.fallback) expect(playable.has(`proc:${gap.fallback}`), gap.name).toBe(true);
    }
  });

  it("finds gaps by their scenario and equipment without treating their fallback as a dedicated animation", () => {
    const reload = ANIMATION_GAPS.find((gap) => gap.id === "gap:reload_shotgun")!;
    expect(searchText(reload)).toContain("break-action");
    expect(weaponFor(reload, "pistol")).toBe("shotgun");
    expect(viewsOf(reload)).toEqual({ tp: false, fp: false });
  });

  it("links only existing gaps to named Quaternius source clips", () => {
    const { animations } = JSON.parse(readFileSync("public/assets/models/quaternius/modular_men/Swat.gltf", "utf8")) as { animations: { name: string }[] };
    const names = new Set(animations.map(({ name }) => name));
    for (const [id, candidate] of Object.entries(GAP_CANDIDATES)) {
      expect(ANIMATION_GAPS.some((gap) => gap.id === id), id).toBe(true);
      expect(names.has(candidate.clip), id).toBe(true);
    }
  });
});

describe("weapon fit rotation", () => {
  it("keeps Rot X and Rot Z apart at the blades' starting Rot Y of 90", () => {
    const barrel = new THREE.Vector3(0.3, 0.5, 0.8).normalize();
    const turned = (r: [number, number, number]) => barrel.clone().applyQuaternion(fitTurn(r));
    expect(turned([30, 90, 0]).distanceTo(turned([0, 90, 30]))).toBeGreaterThan(0.1);
  });
});
