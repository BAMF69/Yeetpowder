// ---------------------------------------------------------------------------
// clipActor.ts
// Purpose : Animation Lab: an operator model (any .glb in OPERATOR_MODELS, or the Tactical operative) playing an
//           imported clip, retargeted (rig.ts), with the chosen weapon in its right hand and, optionally, the left
//           hand pulled onto the foregrip. Also gives the eye for the first-person view of a clip.
// Usage   : const a = new ClipActor(); scene.add(a.root); await a.setOperator("ninja"); a.setClip(entry);
//           a.setWeapon("shotgun"); each frame: a.setTime(t)
// Notes   : The weapon is not parented to the hand bone (Mixamo bones carry the armature's 0.01 scale). Every frame
//           its holder copies the hand's position and rotation through the hand's "T-pose frame": the hand's
//           rotation with its rest turned so the arm points straight out to the character's right (-X), so a zero
//           fit holds every gun barrel-forward on every rig, whatever its bone axes (weaponFit.ts).
//           The left-hand IK is a plain two-bone solve with the clip's own elbow as the pole.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import type { WeaponId } from "../core/yeet/tuning";
import { OPERATORS, OPERATOR_MODELS, type OperatorId } from "../net/profile";
import { buildWeapon, type WeaponModel } from "../game/yeet/gunModels";
import { MaterialBank } from "../game/yeet/materials";
import { editorDetail, hasHdOperator, loadOperatorArt } from "../game/yeet/operatorArt";
import type { ClipEntry } from "./library";
import { charSpace, plainBoneName, readRest, Retargeter, type RigRest } from "./rig";
import { ZERO_FIT, type WeaponFit } from "./weaponFit";

/** Height every operator is drawn at (m): the game's operative is about 1.73 m. */
export const LAB_HEIGHT = 1.75;
/** Where the grip sits from the wrist bone, in the hand's T-pose frame (m): in the fist, a little below. */
const PALM = new THREE.Vector3(-0.075, -0.015, 0.01);
/**
 * The zero hold, from gun space (barrel -Z, top +Y) to the hand's T-pose frame: a Mixamo T-pose hand is palm down
 * with the thumb forward, and a hand holds a pistol barrel along the fingers (-X) with its top on the thumb side
 * (+Z), so gun +Z -> +X, +Y -> +Z, +X -> +Y. (Checked on Cowboy Quick Draw: the gun aims where the arm points.)
 */
const BARREL_FORWARD = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
const RIGHT_ARM_OUT = new THREE.Vector3(-1, 0, 0);

interface Source { clone: THREE.Object3D; mixer: THREE.AnimationMixer; rest: RigRest }

const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

export class ClipActor {
  readonly root = new THREE.Group();
  private readonly wrap = new THREE.Group();
  private readonly holder = new THREE.Group();
  private readonly bank = new MaterialBank();
  private model: THREE.Object3D | null = null;
  private rest: RigRest | null = null;
  private materials: THREE.MeshStandardMaterial[] = [];
  private handFrame = new THREE.Quaternion();
  private readonly sources = new Map<THREE.Object3D, Source>();
  private readonly retargets = new Map<THREE.Object3D, Retargeter>();
  private entry: ClipEntry | null = null;
  private gun: WeaponModel | null = null;
  private weapon: WeaponId | null = null;
  private skeleton: THREE.SkeletonHelper | null = null;
  private loadToken = 0;
  private headBone: THREE.Bone | null = null;
  private eyeBone: THREE.Bone | null = null;
  operator: OperatorId | null = null;
  /** Whether the worn model is the HD one (Model detail in the workspace). */
  hd = false;
  fit: WeaponFit = ZERO_FIT;
  inPlace = true;
  leftHandIk = false;
  firstPerson = false;
  showSkeleton = false;
  /** Filled by setTime when firstPerson: the eye (world) and the head's turn from rest (world). */
  readonly eye = new THREE.Vector3();
  readonly headTurn = new THREE.Quaternion();
  /** Bones the clip moves that this operator lacks. */
  missing: string[] = [];

  constructor() {
    this.root.add(this.wrap, this.holder);
  }

  get ready(): boolean { return this.model !== null; }
  get clip(): ClipEntry | null { return this.entry; }

  /** Loads (once, shared) and wears an operator. Resolves false if it failed or another call overtook it. */
  async setOperator(id: OperatorId): Promise<boolean> {
    // HD only when the workspace's Model detail says so (the lab has no game setting; standard by default)
    const hd = editorDetail() === "hd" && hasHdOperator(id);
    if (id === this.operator && hd === this.hd && this.model) return true;
    const token = ++this.loadToken;
    const source = (await loadOperatorArt(id, hd)) ?? (hd ? await loadOperatorArt(id) : null);
    if (token !== this.loadToken || !source) return false;
    this.dropModel();
    const model = cloneSkinned(source);
    const box = new THREE.Box3().setFromObject(source);
    const s = LAB_HEIGHT / Math.max(box.max.y - box.min.y, 1e-3);
    this.wrap.scale.setScalar(s);
    this.wrap.position.set(-(box.min.x + box.max.x) * s / 2, -box.min.y * s, -(box.min.z + box.max.z) * s / 2);
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      o.frustumCulled = false; // bounds are the bind pose: a flip or a fall would cull it wrongly
      const m = (o.material as THREE.MeshStandardMaterial).clone();
      // the four colour variants share the Tactical model, tinted (as operative.ts does)
      if (!OPERATOR_MODELS[id]) m.color.multiply(new THREE.Color(OPERATORS[id].color));
      o.material = m;
      this.materials.push(m);
    });
    this.wrap.add(model);
    this.wrap.updateMatrixWorld(true);
    this.model = model;
    this.operator = id;
    this.hd = hd;
    this.rest = readRest(model);
    this.headBone = this.rest.bones.get("head") ?? null;
    this.eyeBone = null;
    model.traverse((o) => { if ((o as THREE.Bone).isBone && plainBoneName(o.name) === "headfront") this.eyeBone = o as THREE.Bone; });
    this.handFrame = this.tPoseFrame();
    this.skeleton = new THREE.SkeletonHelper(model);
    this.skeleton.visible = this.showSkeleton;
    this.root.add(this.skeleton);
    if (this.entry) this.setClip(this.entry);
    return true;
  }

  /** Plays entry (from the start); null = bind pose. */
  setClip(entry: ClipEntry | null): void {
    this.entry = entry;
    for (const s of this.sources.values()) s.mixer.stopAllAction();
    if (!entry || !this.model || !this.rest) return;
    const src = this.sourceFor(entry.source);
    src.mixer.clipAction(entry.clip).play();
    let rt = this.retargets.get(entry.source);
    if (!rt) {
      rt = new Retargeter(src.clone, this.model, src.rest, this.rest);
      this.retargets.set(entry.source, rt);
    }
    this.missing = rt.missing;
  }

  setWeapon(id: WeaponId | null, force = false): void {
    if (!force && id === this.weapon) return;
    this.weapon = id;
    this.holder.clear();
    this.gun = null;
    if (!id) return;
    const m = buildWeapon(id === "shield" ? "pistol" : id, this.bank.gunKit(id));
    m.group.scale.setScalar(m.scale);
    m.group.position.copy(m.grip).multiplyScalar(-m.scale); // the grip at the holder's origin
    m.group.traverse((o) => (o.castShadow = true));
    this.holder.add(m.group);
    this.gun = m;
  }

  /** Rebuilds the held gun (its art arrived after it was built). */
  refreshWeapon(): void { this.setWeapon(this.weapon, true); }

  /** Poses everything at t seconds into the clip. */
  setTime(t: number): void {
    if (!this.model || !this.entry) return;
    const src = this.sources.get(this.entry.source);
    const rt = this.retargets.get(this.entry.source);
    if (!src || !rt) return;
    src.mixer.setTime(Math.min(t, this.entry.duration - 1e-4));
    if (this.headBone) this.headBone.scale.setScalar(1);
    rt.apply({ inPlace: this.inPlace });
    this.model.updateMatrixWorld(true);
    this.placeWeapon();
    if (this.leftHandIk && this.gun?.fore) this.leftHandToForegrip();
    if (this.skeleton) this.skeleton.visible = this.showSkeleton;
    if (this.firstPerson) this.readEye();
  }

  /** The hips in world space (the camera follows them when root motion plays). */
  hipsWorld(out: THREE.Vector3): THREE.Vector3 {
    const hips = this.rest?.bones.get("hips");
    return hips ? hips.getWorldPosition(out) : this.root.getWorldPosition(out);
  }

  /** The held gun's muzzle in world space (null: none held). */
  muzzleWorld(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.gun) return null;
    return this.holder.localToWorld(out.copy(this.gun.muzzle).sub(this.gun.grip).multiplyScalar(this.gun.scale));
  }

  dispose(): void {
    this.dropModel();
    this.bank.dispose();
  }

  // ---- inside -------------------------------------------------------------------

  private sourceFor(scene: THREE.Object3D): Source {
    let s = this.sources.get(scene);
    if (!s) {
      const clone = cloneSkinned(scene);
      const rest = readRest(clone); // before any clip moves it
      s = { clone, mixer: new THREE.AnimationMixer(clone), rest };
      this.sources.set(scene, s);
    }
    return s;
  }

  private dropModel(): void {
    if (this.model) this.model.removeFromParent();
    this.skeleton?.removeFromParent();
    this.skeleton?.dispose();
    for (const m of this.materials) m.dispose();
    this.materials = [];
    this.retargets.clear();
    this.model = null;
    this.rest = null;
  }

  /** handRest^-1 * c^-1: right hand's char-space rotation times this = the T-pose frame (see Notes). */
  private tPoseFrame(): THREE.Quaternion {
    const r = this.rest!;
    const hand = r.rot.get("righthand"), hp = r.pos.get("righthand"), fp = r.pos.get("rightforearm");
    if (!hand || !hp || !fp) return new THREE.Quaternion();
    const along = hp.clone().sub(fp).normalize();
    const c = new THREE.Quaternion().setFromUnitVectors(along, RIGHT_ARM_OUT);
    return hand.clone().invert().multiply(c.invert());
  }

  private placeWeapon(): void {
    const hand = this.rest?.bones.get("righthand");
    if (!this.gun || !hand || !this.model) { this.holder.visible = false; return; }
    this.holder.visible = true;
    charSpace(this.model, hand, q1, v1);
    const frame = q1.multiply(this.handFrame); // char-space T-pose frame of the hand now
    const modelQ = this.model.getWorldQuaternion(q2);
    const frameWorld = q3.copy(modelQ).multiply(frame);
    const handWorld = hand.getWorldPosition(v2);
    const offset = v3.copy(PALM).add(v1.fromArray(this.fit.position)).applyQuaternion(frameWorld);
    const gunWorldPos = handWorld.add(offset);
    const adj = new THREE.Quaternion().setFromEuler(new THREE.Euler(...this.fit.rotation.map(THREE.MathUtils.degToRad) as [number, number, number]));
    const gunWorldQ = frameWorld.multiply(adj).multiply(BARREL_FORWARD);
    this.holder.position.copy(this.root.worldToLocal(gunWorldPos));
    this.holder.quaternion.copy(this.root.getWorldQuaternion(q2).invert().multiply(gunWorldQ));
    this.holder.updateMatrixWorld(true);
  }

  private leftHandToForegrip(): void {
    const r = this.rest;
    const upper = r?.bones.get("leftarm"), lower = r?.bones.get("leftforearm"), hand = r?.bones.get("lefthand");
    if (!upper || !lower || !hand || !this.gun?.fore) return;
    const target = this.holder.localToWorld(new THREE.Vector3().copy(this.gun.fore).sub(this.gun.grip).multiplyScalar(this.gun.scale));
    twoBoneIk(upper, lower, hand, target);
  }

  private readEye(): void {
    const head = this.headBone;
    if (!head || !this.model || !this.rest) return;
    (this.eyeBone ?? head).getWorldPosition(this.eye);
    if (!this.eyeBone) this.eye.y += 0.08;
    charSpace(this.model, head, q1);
    const modelQ = this.model.getWorldQuaternion(q2);
    // world turn = model * (now * rest^-1) * model^-1
    this.headTurn.copy(modelQ).multiply(q1.multiply(this.rest.rot.get("head")!.clone().invert())).multiply(q2.clone().invert());
    head.scale.setScalar(0.001); // the camera sits inside the head: shrink it away
    head.updateMatrixWorld(true);
  }
}

/** Puts hand's origin on target (world) by turning upper then lower; the elbow bends toward where it is now. */
export function twoBoneIk(upper: THREE.Bone, lower: THREE.Bone, hand: THREE.Bone, target: THREE.Vector3): void {
  const s = upper.getWorldPosition(new THREE.Vector3());
  const e = lower.getWorldPosition(new THREE.Vector3());
  const w = hand.getWorldPosition(new THREE.Vector3());
  const a = s.distanceTo(e), b = e.distanceTo(w);
  const axis = target.clone().sub(s);
  const dist = THREE.MathUtils.clamp(axis.length(), Math.abs(a - b) + 1e-4, a + b - 1e-4);
  axis.normalize();
  const pole = e.clone().sub(s);
  pole.addScaledVector(axis, -pole.dot(axis));
  if (pole.lengthSq() < 1e-8) pole.set(0, -1, 0);
  pole.normalize();
  const along = (a * a + dist * dist - b * b) / (2 * dist);
  const elbowGoal = s.clone().addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
  aimBone(upper, lower, elbowGoal);
  aimBone(lower, hand, s.clone().addScaledVector(axis, dist));
}

/** Turns bone (in world space) so its child moves onto point. */
function aimBone(bone: THREE.Bone, child: THREE.Object3D, point: THREE.Vector3): void {
  const origin = bone.getWorldPosition(new THREE.Vector3());
  const from = child.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
  const to = point.clone().sub(origin).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(from, to);
  const world = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(turn);
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(parent.multiply(world));
  bone.updateMatrixWorld(true);
}
