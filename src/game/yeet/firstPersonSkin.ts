// ---------------------------------------------------------------------------
// firstPersonSkin.ts
// Purpose : The chosen operator's own arms and legs in first person. The viewmodel (viewmodel.ts) keeps computing
//           every pose with its code-built sleeves, gloves and legs (recoil, aim, slashes, the grip editor's fits);
//           this module hides those meshes and poses the operator model's limbs onto them each frame, so a Ninja
//           sees ninja sleeves and hands and a Robot sees robot arms.
// Usage   : const skin = new FirstPersonSkin(gltfScene, operatorId); vmRoot.add(skin.root);
//           each frame after the viewmodel's pose: skin.update(targets)
// Notes   : Three clones of the model share its skeleton layout: one shows only the right arm, one the left arm,
//           one the legs (triangles kept by skin weight, cut where a limb meets the torso). Each clone faces -Z (the
//           view direction) and is slid so its shoulder (or hips) sits on the viewmodel's; a two-bone IK puts the
//           wrist just behind the code glove's fist and turns the hand to the glove's frame (glove.ts: +Z along the
//           forearm toward the knuckles, +Y the back of the hand). When a pose reaches further than the model's arm,
//           the clone's shoulder slides toward the hand instead of the hand falling short (the shoulder is off
//           screen). Every model is sized to BODY_HEIGHT (playtest: sizing by arm length made short-armed rigs 1.5x too thick).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { Log } from "../../core/log";
import { curlFingers } from "./fingerCurl";
import { applyKit } from "./kitColor";
import type { OperatorId } from "../../net/profile";

/** Every model is sized to this height (m), so a stylised short-armed rig keeps its proportions and hand size. */
const BODY_HEIGHT = 1.75;
/** The wrist sits this far behind the glove's centre, in glove space (the glove is centred on the fist). */
const WRIST_IN_GLOVE = new THREE.Vector3(0, 0, -0.075);
/**
 * A curled flat hand is slimmer than the code fist, so its wrist also moves this far in glove space (-Y is the palm
 * side, where the gun is) to bring the palm onto it.
 */
const FLAT_HAND_SHIFT = new THREE.Vector3(0.03, -0.03, 0.02);
/** The share of a sword grip's roll the upper arm takes (off screen), so the elbow's skin does not wring. */
const UPPER_ROLL = 0.6;
/** How far the upper arm lines up behind the forearm in a sword grip (1: dead straight). */
const UPPER_IN_LINE = 0.75;
/** Elbow hints in the viewmodel's space: out to the side and down. */
/**
 * A pose that reaches past the model's arm stretches the upper arm and forearm (joint offsets lengthened, so the skin
 * stretches across the blended elbow) up to this factor before the shoulder slides. Sliding alone showed where a
 * short arm (Ninja, Black Widow) is cut off on far forward grips such as the Gatling's (BAMF69, 2026-12-06).
 */
const MAX_ARM_STRETCH = 1.45;
const POLE = { right: new THREE.Vector3(1, -1, 0.25), left: new THREE.Vector3(-1, -1, 0.25) };

type PartKind = "right" | "left" | "legs";
const ROOTS: Record<PartKind, string[]> = { right: ["rightarm"], left: ["leftarm"], legs: ["leftupleg", "rightupleg"] };

export interface ArmTarget {
  visible: boolean;
  /** The shoulder pivot (its world position is the shoulder). */
  shoulder: THREE.Object3D;
  /** The code glove: its frame is the hand's frame, its centre the fist. */
  glove: THREE.Object3D;
  /** Which way the forearm should run (view space) while a held sword leads the arm; null: from the shoulder. */
  reach?: THREE.Vector3 | null;
  /** How far (m) the hand sits back from the glove, off its palm: a handle then lies on the palm, not through it. */
  lift?: number;
}
export interface FirstPersonTargets {
  right: ArmTarget;
  left: ArmTarget;
  legs: { visible: boolean; hips: THREE.Object3D; /** [left, right] code legs; their rotation.x swings them */ legs: THREE.Object3D[] };
}

const bare = (name: string) => name.replace(/^mixamorig:?/i, "").toLowerCase();
const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tv3 = new THREE.Vector3();
const tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion();
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** Subset geometries per source geometry and part (shared by every viewmodel wearing that model). */
const subsets = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry | null>>();

/** The triangles of `mesh` mostly weighted to bones in `keep` (indices into its skeleton), or null for none. */
function subsetGeometry(mesh: THREE.SkinnedMesh, kind: PartKind, keep: Set<number>): THREE.BufferGeometry | null {
  const src = mesh.geometry;
  let byKind = subsets.get(src);
  if (!byKind) subsets.set(src, byKind = new Map());
  if (byKind.has(kind)) return byKind.get(kind)!;
  const skinIndex = src.getAttribute("skinIndex"), skinWeight = src.getAttribute("skinWeight");
  const count = src.getAttribute("position").count;
  const weight = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < skinIndex.itemSize; k++) if (keep.has(skinIndex.getComponent(v, k))) weight[v] += skinWeight.getComponent(v, k);
  }
  const index = src.getIndex();
  const tris = index ? index.count : count;
  const kept: number[] = [];
  for (let i = 0; i < tris; i += 3) {
    const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
    if (weight[a] + weight[b] + weight[c] >= 1.5) kept.push(a, b, c);
  }
  let out: THREE.BufferGeometry | null = null;
  if (kept.length) {
    out = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(src.attributes)) out.setAttribute(name, attr);
    out.setIndex(kept);
    for (const g of src.groups) out.addGroup(0, kept.length, g.materialIndex); // single-material models in practice
    out.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); // posed far from bind: never cull
  }
  byKind.set(kind, out);
  return out;
}

/** Curled copies of the left-arm subsets, shared like the subsets themselves. */
const curled = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** One clone of the model showing only one part's triangles. */
class Part {
  readonly root: THREE.Object3D;
  readonly bones = new Map<string, THREE.Bone>();
  private readonly bind = new Map<THREE.Bone, THREE.Quaternion>();

  constructor(source: THREE.Object3D, readonly kind: PartKind, materials: Map<THREE.Material, THREE.Material>) {
    this.root = cloneSkinned(source);
    this.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) { this.bones.set(bare(o.name), o as THREE.Bone); this.bind.set(o as THREE.Bone, o.quaternion.clone()); }
    });
    const keepNames = new Set<THREE.Bone>();
    for (const r of ROOTS[kind]) this.bones.get(r)?.traverse((o) => { if ((o as THREE.Bone).isBone) keepNames.add(o as THREE.Bone); });
    const drop: THREE.Object3D[] = [];
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const skinned = o as THREE.SkinnedMesh;
      const keep = new Set<number>();
      skinned.skeleton?.bones.forEach((b, i) => { if (keepNames.has(b)) keep.add(i); });
      const geo = skinned.isSkinnedMesh ? subsetGeometry(skinned, kind, keep) : null;
      if (!geo) { drop.push(o); return; }
      o.geometry = geo;
      o.frustumCulled = false;
      o.castShadow = false;
      const swap = (m: THREE.Material) => materials.get(m) ?? m;
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
    for (const o of drop) o.visible = false;
  }

  bone(name: string): THREE.Bone | undefined { return this.bones.get(name); }

  /** Closes this arm's flat hand (fingerCurl.ts). Call in the bind pose, after the root is turned and scaled. */
  curlHand(side: "right" | "left"): void {
    const hand = this.bone(`${side}hand`), fore = this.bone(`${side}forearm`);
    if (!hand || !fore) return;
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh) || !o.visible) return;
      let geo = curled.get(o.geometry);
      if (!geo) curled.set(o.geometry, geo = curlFingers(o, o.geometry, hand, fore, this.root));
      o.geometry = geo;
    });
  }

  /** Back to the bind pose (the IK starts from it every frame, so nothing drifts). */
  /** Bind positions too: Arm.update lengthens joint offsets when it stretches an arm. */
  private readonly bindPos = new Map<THREE.Bone, THREE.Vector3>();
  reset(): void {
    for (const [b, q] of this.bind) b.quaternion.copy(q);
    for (const [b, p] of this.bindPos) b.position.copy(p);
  }
  /** Scales a bone's offset from its parent (its bind offset times k), remembering the bind for reset(). */
  stretch(b: THREE.Bone, k: number): void {
    let p = this.bindPos.get(b);
    if (!p) { p = b.position.clone(); this.bindPos.set(b, p); }
    b.position.copy(p).multiplyScalar(k);
  }
}

/** Turns `bone` (world) so its child at `child` points at `point`. */
function aim(bone: THREE.Bone, child: THREE.Object3D, point: THREE.Vector3): void {
  const origin = bone.getWorldPosition(tv);
  const from = child.getWorldPosition(tv2).sub(origin).normalize();
  const to = tv3.copy(point).sub(origin).normalize();
  turnWorld(bone, tq.setFromUnitVectors(from, to));
}

/** Premultiplies `bone`'s world rotation by q. */
function turnWorld(bone: THREE.Bone, q: THREE.Quaternion): void {
  bone.getWorldQuaternion(tq2).premultiply(q);
  setWorldQuaternion(bone, tq2);
}

function setWorldQuaternion(bone: THREE.Bone, world: THREE.Quaternion): void {
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(parent.multiply(world));
  bone.updateMatrixWorld(true);
}

/** An arm clone: shoulder on the viewmodel's shoulder, hand on the glove. */
class Arm {
  private readonly upper: THREE.Bone;
  private readonly fore: THREE.Bone;
  private readonly hand: THREE.Bone;
  /** The glove frame's rotation^-1 * the hand's rest rotation, both in model space. */
  private readonly handOffset = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();
  /** Where the wrist goes in glove space. */
  readonly wristInGlove = WRIST_IN_GLOVE.clone();

  constructor(readonly part: Part, side: "right" | "left") {
    const name = side === "right" ? "right" : "left";
    this.upper = part.bone(`${name}arm`)!;
    this.fore = part.bone(`${name}forearm`)!;
    this.hand = part.bone(`${name}hand`)!;
    const root = part.root;
    root.updateMatrixWorld(true);
    const inv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const toModel = (v: THREE.Vector3) => root.worldToLocal(v);
    const h = toModel(this.hand.getWorldPosition(new THREE.Vector3()));
    const child = this.hand.children.find((c) => (c as THREE.Bone).isBone);
    // the hand points along its first finger bone, or carries on from the forearm when the rig has no fingers
    const fwd = child
      ? toModel(child.getWorldPosition(new THREE.Vector3())).sub(h)
      : h.clone().sub(toModel(this.fore.getWorldPosition(new THREE.Vector3())));
    fwd.normalize();
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(fwd, -fwd.y).normalize(); // the back of the hand: up in a T- or A-pose
    const x = new THREE.Vector3().crossVectors(up, fwd);
    const glove = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, fwd));
    const handRest = inv.multiply(this.hand.getWorldQuaternion(new THREE.Quaternion()));
    this.handOffset.copy(glove.invert().multiply(handRest));
  }

  static valid(part: Part, side: "right" | "left"): boolean {
    return !!(part.bone(`${side}arm`) && part.bone(`${side}forearm`) && part.bone(`${side}hand`));
  }

  update(t: ArmTarget, poleView: THREE.Vector3, view: THREE.Object3D): void {
    const root = this.part.root;
    root.visible = t.visible;
    if (!t.visible) return;
    this.part.reset();
    // shoulder onto the viewmodel's shoulder (root is a child of `view`, unrotated but for the half turn)
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const shoulder = view.worldToLocal(t.shoulder.getWorldPosition(tv));
    const at = view.worldToLocal(this.upper.getWorldPosition(tv2));
    root.position.copy(shoulder).sub(at);
    root.updateMatrixWorld(true);

    const wrist = t.glove.localToWorld(this.w.copy(this.wristInGlove).setY(this.wristInGlove.y + (t.lift ?? 0)));
    this.upper.getWorldPosition(this.s);
    let a = this.upper.getWorldPosition(tv).distanceTo(this.fore.getWorldPosition(tv2));
    let b = this.fore.getWorldPosition(tv).distanceTo(this.hand.getWorldPosition(tv2));
    this.axis.copy(wrist).sub(this.s);
    const reach = this.axis.length();
    if (reach > (a + b) * 0.995) {
      // too far: lengthen the arm first (see MAX_ARM_STRETCH), keeping the cut shoulder where it was
      const k = Math.min(MAX_ARM_STRETCH, reach / ((a + b) * 0.995));
      this.part.stretch(this.fore, k);
      this.part.stretch(this.hand, k);
      this.part.root.updateMatrixWorld(true);
      a *= k; b *= k;
    }
    if (reach > (a + b) * 0.995) {
      // too far for this arm: slide the (off-screen) shoulder toward the hand
      const from = view.worldToLocal(tv.copy(this.s));
      const to = view.worldToLocal(tv3.copy(this.axis).setLength(reach - (a + b) * 0.995).add(this.s));
      root.position.add(to.sub(from));
      root.updateMatrixWorld(true);
      this.upper.getWorldPosition(this.s);
      this.axis.copy(wrist).sub(this.s);
    }
    if (t.reach) {
      this.holdSword(t, t.reach, wrist, a, b, view);
      return;
    }
    const d = Math.max(Math.abs(a - b) + 1e-4, Math.min(this.axis.length(), a + b - 1e-4));
    this.axis.normalize();
    this.pole.copy(poleView).transformDirection(view.matrixWorld);
    this.pole.addScaledVector(this.axis, -this.pole.dot(this.axis)).normalize();
    const along = (a * a + d * d - b * b) / (2 * d);
    this.goal.copy(this.s).addScaledVector(this.axis, along).addScaledVector(this.pole, Math.sqrt(Math.max(0, a * a - along * along)));
    aim(this.upper, this.fore, this.goal);
    this.goal.copy(this.s).addScaledVector(this.axis, d);
    aim(this.fore, this.hand, this.goal);
    setWorldQuaternion(this.hand, t.glove.getWorldQuaternion(tq).multiply(this.handOffset));
  }

  /**
   * A sword leads the arm: the forearm runs `reach` from the wrist, the hand keeps its grip, the arm takes the roll
   * (part at the shoulder, the rest down the forearm), and the shoulder (off screen) goes along.
   */
  private holdSword(t: ArmTarget, reach: THREE.Vector3, wrist: THREE.Vector3, a: number, b: number, view: THREE.Object3D): void {
    const shoulder = this.upper.getWorldPosition(new THREE.Vector3());
    const run = reach.clone().transformDirection(view.matrixWorld);
    const elbow = wrist.clone().addScaledVector(run, -b);
    // nearly straight behind the forearm, so no bent elbow comes into view
    const back = shoulder.clone().sub(elbow).normalize().lerp(run.clone().negate(), UPPER_IN_LINE).normalize();
    const moved = back.multiplyScalar(a).add(elbow);
    this.part.root.position.add(view.worldToLocal(moved.clone()).sub(view.worldToLocal(shoulder.clone())));
    this.part.root.updateMatrixWorld(true);
    aim(this.upper, this.fore, elbow);
    aim(this.fore, this.hand, wrist);
    const target = t.glove.getWorldQuaternion(new THREE.Quaternion()).multiply(this.handOffset);
    // the roll between the carried hand and the held one, about the forearm
    const roll = (): number => {
      const q = target.clone().multiply(this.hand.getWorldQuaternion(new THREE.Quaternion()).invert());
      const angle = 2 * Math.atan2(q.x * run.x + q.y * run.y + q.z * run.z, q.w);
      return angle > Math.PI ? angle - Math.PI * 2 : angle < -Math.PI ? angle + Math.PI * 2 : angle;
    };
    const along = elbow.clone().sub(moved).normalize();
    turnWorld(this.upper, new THREE.Quaternion().setFromAxisAngle(along, roll() * UPPER_ROLL));
    aim(this.fore, this.hand, wrist);
    turnWorld(this.fore, new THREE.Quaternion().setFromAxisAngle(run, roll()));
    setWorldQuaternion(this.hand, target);
  }
}

/** The legs clone: hips on the viewmodel's hips, each thigh swung as its code leg is. */
class Legs {
  private readonly hips: THREE.Bone | undefined;
  private readonly thighs: (THREE.Bone | undefined)[];
  private readonly q = new THREE.Quaternion();
  private readonly ax = new THREE.Vector3();

  constructor(readonly part: Part) {
    this.hips = part.bone("hips");
    this.thighs = [part.bone("leftupleg"), part.bone("rightupleg")];
  }

  update(t: FirstPersonTargets["legs"], view: THREE.Object3D): void {
    const root = this.part.root;
    root.visible = t.visible && !!this.hips;
    if (!root.visible) return;
    this.part.reset();
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const target = view.worldToLocal(t.hips.getWorldPosition(tv));
    const thighs = this.thighs.filter((b): b is THREE.Bone => !!b);
    // the thigh joints' midpoint (not the hips bone, which sits higher) goes where the code legs hang from
    const mid = thighs.length ? thighs.reduce((m, b) => m.add(view.worldToLocal(b.getWorldPosition(tv3))), new THREE.Vector3()).divideScalar(thighs.length)
      : view.worldToLocal(this.hips!.getWorldPosition(tv3));
    root.position.copy(target).sub(mid);
    root.updateMatrixWorld(true);
    this.ax.copy(X_AXIS).transformDirection(t.hips.matrixWorld);
    this.thighs.forEach((bone, i) => {
      if (bone) turnWorld(bone, this.q.setFromAxisAngle(this.ax, t.legs[i]?.rotation.x ?? 0));
    });
  }
}

export class FirstPersonSkin {
  readonly root = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly right: Arm | null;
  private readonly left: Arm | null;
  private readonly legs: Legs;

  /**
   * operator: whose kit colour to dye it with (kitColor.ts), as in third person; null keeps the model's own.
   * curlLeft: the model's hands are flat, so close the support hand round the gun (operatorArt.ts FLAT_HANDS).
   */
  constructor(source: THREE.Object3D, operator: OperatorId | null, curlLeft = false) {
    const swap = new Map<THREE.Material, THREE.Material>();
    source.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (swap.has(m)) continue;
        const c = (m as THREE.MeshStandardMaterial).clone();
        c.side = THREE.DoubleSide; // the cut at the shoulder and hips shows the inside, not a hole
        if ("emissiveMap" in c) { c.emissiveMap = null; c.emissive.setRGB(0, 0, 0); }
        if (operator) applyKit(c, operator);
        swap.set(m, c);
        this.materials.push(c);
      }
    });

    const box = new THREE.Box3().setFromObject(source);
    const scale = BODY_HEIGHT / Math.max(box.max.y - box.min.y, 1e-3);
    const make = (kind: PartKind) => {
      const p = new Part(source, kind, swap);
      p.root.quaternion.copy(TURN); // the model faces +Z; the view looks down -Z
      p.root.scale.multiplyScalar(scale);
      this.root.add(p.root);
      p.root.updateMatrixWorld(true);
      return p;
    };
    const r = make("right");
    const l = make("left");
    const g = make("legs");
    if (curlLeft) l.curlHand("left");
    this.right = Arm.valid(r, "right") ? new Arm(r, "right") : null;
    this.left = Arm.valid(l, "left") ? new Arm(l, "left") : null;
    if (curlLeft) this.left?.wristInGlove.add(FLAT_HAND_SHIFT);
    this.legs = new Legs(g);
    if (!this.right || !this.left) Log.warn("art", "first-person skin: the model has no arm bones; the code arms stay");
  }

  /** True when both arms could be rigged (otherwise the viewmodel keeps its code-built arms). */
  get ok(): boolean { return !!(this.right && this.left); }

  update(t: FirstPersonTargets): void {
    const view = this.root.parent;
    if (!view) return;
    view.updateMatrixWorld(true);
    this.right?.update(t.right, POLE.right, view);
    this.left?.update(t.left, POLE.left, view);
    this.legs.update(t.legs, view);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); });
    for (const m of this.materials) m.dispose(); // geometry subsets and textures stay shared with the loaded model
  }
}
