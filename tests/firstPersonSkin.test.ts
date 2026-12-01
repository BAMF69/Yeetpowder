// ---------------------------------------------------------------------------
// firstPersonSkin.test.ts
// Purpose : The operator's first-person limbs (firstPersonSkin.ts): each clone keeps only its own limb's triangles,
//           and the arm IK puts the model's wrist where the code glove's wrist is, even past the arm's reach.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FirstPersonSkin, type FirstPersonTargets } from "../src/game/yeet/firstPersonSkin";

/** A T-posed 1.8 m rig (facing +Z, its left at +X) with one triangle weighted to each of a few bones. */
function model(): THREE.Object3D {
  const root = new THREE.Group();
  const bones: THREE.Bone[] = [];
  const bone = (name: string, parent: THREE.Object3D | null, x: number, y: number, z = 0) => {
    const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); (parent ?? root).add(b); bones.push(b); return b;
  };
  const hips = bone("Hips", null, 0, 1);
  const spine = bone("Spine", hips, 0, 0.4);
  bone("Head", spine, 0, 0.4);
  const ra = bone("RightArm", spine, -0.2, 0.05), rf = bone("RightForeArm", ra, -0.28, 0); bone("RightHand", rf, -0.26, 0);
  const la = bone("LeftArm", spine, 0.2, 0.05), lf = bone("LeftForeArm", la, 0.28, 0); bone("LeftHand", lf, 0.26, 0);
  for (const [side, x] of [["Left", 0.1], ["Right", -0.1]] as const) {
    const u = bone(`${side}UpLeg`, hips, x, -0.05), l = bone(`${side}Leg`, u, 0, -0.45); bone(`${side}Foot`, l, 0, -0.45);
  }
  root.updateMatrixWorld(true);
  const tri = (b: number) => {
    const p = bones[b].getWorldPosition(new THREE.Vector3());
    return [p.x, p.y, p.z, p.x + 0.02, p.y, p.z, p.x, p.y + 0.02, p.z];
  };
  const owners = [1, 4, 11]; // Spine, RightForeArm, LeftUpLeg
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(owners.flatMap(tri), 3));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(owners.flatMap((b) => Array(3).fill([b, 0, 0, 0]).flat()), 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(owners.flatMap(() => Array(3).fill([1, 0, 0, 0]).flat()), 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  mesh.add(hips);
  mesh.bind(new THREE.Skeleton(bones));
  root.add(mesh);
  return root;
}

function targets(view: THREE.Object3D, glovePos: THREE.Vector3): FirstPersonTargets {
  const at = (x: number, y: number, z: number) => { const o = new THREE.Group(); o.position.set(x, y, z); view.add(o); return o; };
  const glove = at(glovePos.x, glovePos.y, glovePos.z);
  glove.lookAt(view.localToWorld(glovePos.clone().add(new THREE.Vector3(0, 0, -1)))); // fingers forward
  return {
    right: { visible: true, shoulder: at(0.3, -0.4, 0.1), glove },
    left: { visible: false, shoulder: at(-0.3, -0.4, 0.1), glove: at(-0.2, -0.2, -0.4) },
    legs: { visible: false, hips: at(0, -1, 0.15), legs: [at(-0.14, 0, 0), at(0.14, 0, 0)] },
  };
}

const visibleTriangles = (o: THREE.Object3D) => {
  let n = 0;
  o.traverse((m) => { if (m instanceof THREE.Mesh && m.visible) n += (m.geometry.index?.count ?? 0) / 3; });
  return n;
};

describe("FirstPersonSkin", () => {
  it("keeps only each limb's triangles in its clone", () => {
    const skin = new FirstPersonSkin(model(), null);
    const parts = skin.root.children;
    expect(parts.length).toBe(3); // right arm, left arm, legs
    expect(visibleTriangles(parts[0])).toBe(1); // the right forearm's
    expect(visibleTriangles(parts[1])).toBe(0); // nothing weighted to the left arm
    expect(visibleTriangles(parts[2])).toBe(1); // the left thigh's
  });

  it("puts the wrist on the glove, sliding the shoulder when the glove is out of reach", () => {
    for (const glove of [new THREE.Vector3(0.2, -0.21, -0.38), new THREE.Vector3(0, -0.1, -0.9)]) {
      const view = new THREE.Group();
      view.position.set(3, 1.6, -2);
      view.rotation.y = 0.7;
      const skin = new FirstPersonSkin(model(), null);
      view.add(skin.root);
      const t = targets(view, glove);
      skin.update(t);
      const hand = skin.root.children[0].getObjectByName("RightHand")!;
      const wrist = t.right.glove.localToWorld(new THREE.Vector3(0, 0, -0.075));
      expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(wrist)).toBeLessThan(0.005);
    }
  });
});
