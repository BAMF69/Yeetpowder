// ---------------------------------------------------------------------------
// clipRig.ts
// Purpose : Plays a clip made for one rigged model (the Mixamo exports in Yeetpowder/animations) on
//           another (any operator .glb). Both rigs here have the same 24 bones under different names: Mixamo's
//           "mixamorig:Spine/Spine1/Spine2/Neck/HeadTop_End" are Meshy's "Spine02/Spine01/Spine/neck/head_end"
//           (bottom to top). canonicalBones() maps either onto one set of names.
// Usage   : const r = new Retargeter(sourceRoot, targetRoot); each frame after the source's mixer has run:
//           r.apply({ inPlace: true })                       // the lab: the whole body from the clip
//           r.blend((bone) => weight, { inPlace: true, legYaw }) // the game (clipLayer.ts): over the code pose
// Notes   : World-space retargeting with a rest-direction correction, the same idea as operativeSkin.ts:
//             at rest (each model's bones as loaded) every target bone is turned so it points where its source bone
//             points (correction C); then every frame
//               target char-space rotation = source now * source rest^-1 * C * target rest
//           so each target bone points the way its source bone points now, whatever each rig's T- or A-pose.
//           "Char space" is the model root's space, so the models' armature scale (Mixamo's 0.01) and placement do
//           not matter. The hips also move: the source hips' travel from rest, scaled by the hip-height ratio.
//           A bone with no child to aim at (a hand, a toe) takes its parent's correction.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27; moved here from
//           src/lab/rig.ts and given blend() for the game's clip layer, 2026-11-29
// ---------------------------------------------------------------------------
import * as THREE from "three";

/** The shared names, bottom of the spine to the top, then limbs. */
export const CANON = [
  "hips", "spine_a", "spine_b", "spine_c", "neck", "head", "head_end",
  "leftshoulder", "leftarm", "leftforearm", "lefthand",
  "rightshoulder", "rightarm", "rightforearm", "righthand",
  "leftupleg", "leftleg", "leftfoot", "lefttoebase",
  "rightupleg", "rightleg", "rightfoot", "righttoebase",
  // fingers (Mixamo's full rig): matched only when both rigs have them; the operators have none yet
  ...(["left", "right"] as const).flatMap((side) => (["thumb", "index", "middle", "ring", "pinky"] as const)
    .flatMap((f) => ([1, 2, 3, 4] as const).map((k) => `${side}hand${f}${k}` as const))),
] as const;
export type CanonBone = (typeof CANON)[number];

const MIXAMO_ALIAS: Record<string, CanonBone> = { spine: "spine_a", spine1: "spine_b", spine2: "spine_c", headtop_end: "head_end" };
const MESHY_ALIAS: Record<string, CanonBone> = { spine02: "spine_a", spine01: "spine_b", spine: "spine_c" };

/** A bone's name without the Mixamo prefix (GLTFLoader turns "mixamorig:Hips" into "mixamorigHips"), lower case. */
export function plainBoneName(name: string): string {
  return name.replace(/^mixamorig:?/i, "").toLowerCase();
}

/** Canonical name -> bone for a model (the first skinned mesh's skeleton). Meshy rigs are told apart by "Spine02". */
export function canonicalBones(root: THREE.Object3D): Map<CanonBone, THREE.Bone> {
  const bones: THREE.Bone[] = [];
  root.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone); });
  const names = new Set(bones.map((b) => plainBoneName(b.name)));
  const alias = names.has("spine02") ? MESHY_ALIAS : MIXAMO_ALIAS;
  const out = new Map<CanonBone, THREE.Bone>();
  const known = new Set<string>(CANON);
  for (const b of bones) {
    const plain = plainBoneName(b.name);
    const canon = alias[plain] ?? (known.has(plain) ? plain as CanonBone : null);
    if (canon && !out.has(canon)) out.set(canon, b);
  }
  return out;
}

/** Which bone each bone points at (for the rest correction); missing = takes its parent's correction. */
const AIM: Partial<Record<CanonBone, CanonBone>> = {
  hips: "spine_a", spine_a: "spine_b", spine_b: "spine_c", spine_c: "neck", neck: "head", head: "head_end",
  leftshoulder: "leftarm", leftarm: "leftforearm", leftforearm: "lefthand",
  rightshoulder: "rightarm", rightarm: "rightforearm", rightforearm: "righthand",
  leftupleg: "leftleg", leftleg: "leftfoot", leftfoot: "lefttoebase",
  rightupleg: "rightleg", rightleg: "rightfoot", rightfoot: "righttoebase",
};
// each finger joint aims at the next; the tip (4) takes its parent's correction
for (const side of ["left", "right"] as const) for (const f of ["thumb", "index", "middle", "ring", "pinky"] as const) {
  for (const k of [1, 2, 3] as const) AIM[`${side}hand${f}${k}`] = `${side}hand${f}${k + 1}` as CanonBone;
}
const PARENT: Partial<Record<CanonBone, CanonBone>> = {
  head_end: "head", lefthand: "leftforearm", righthand: "rightforearm", lefttoebase: "leftfoot", righttoebase: "rightfoot",
};
for (const side of ["left", "right"] as const) for (const f of ["thumb", "index", "middle", "ring", "pinky"] as const) {
  PARENT[`${side}hand${f}4`] = `${side}hand${f}3` as CanonBone;
}

/** Rest data for one rig, in its root's space. */
export interface RigRest {
  bones: Map<CanonBone, THREE.Bone>;
  /** Char-space rotation of each bone at bind. */
  rot: Map<CanonBone, THREE.Quaternion>;
  /** Char-space position of each bone at bind. */
  pos: Map<CanonBone, THREE.Vector3>;
}

const tq = new THREE.Quaternion();
const tq2 = new THREE.Quaternion();
const tv = new THREE.Vector3();
const tm = new THREE.Matrix4();
const tq3 = new THREE.Quaternion();
const tqYaw = new THREE.Quaternion();
const srcNowB = new THREE.Quaternion();
const tvB = new THREE.Vector3();
const tvC = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** The bones a leg yaw turns. */
export const LEGS: ReadonlySet<CanonBone> = new Set<CanonBone>([
  "leftupleg", "leftleg", "leftfoot", "lefttoebase", "rightupleg", "rightleg", "rightfoot", "righttoebase",
]);

/** A bone's rotation and position in root's space (root's own transform taken out). */
export function charSpace(root: THREE.Object3D, o: THREE.Object3D, q?: THREE.Quaternion, p?: THREE.Vector3): void {
  tm.copy(root.matrixWorld).invert().multiply(o.matrixWorld);
  const s = new THREE.Vector3();
  tm.decompose(p ?? tv, q ?? tq, s);
}

/**
 * Reads a rig's rest pose: its bones as loaded (call before anything animates it). Not Skeleton.pose(): that
 * rebuilds the root bone in the skinned mesh's space and drops the armature's own transform (Mixamo's 0.01 scale),
 * which collapses the whole body to a point.
 */
export function readRest(root: THREE.Object3D): RigRest {
  root.updateMatrixWorld(true);
  const bones = canonicalBones(root);
  const rot = new Map<CanonBone, THREE.Quaternion>();
  const pos = new Map<CanonBone, THREE.Vector3>();
  for (const [name, bone] of bones) {
    const q = new THREE.Quaternion(), p = new THREE.Vector3();
    charSpace(root, bone, q, p);
    rot.set(name, q); pos.set(name, p);
  }
  return { bones, rot, pos };
}

export interface RetargetOptions {
  /** Drop the hips' sideways and forward travel (keep the height): the clip plays on the spot. */
  inPlace: boolean;
}

/**
 * Drives target's bones from source's (both loaded glTF scenes, each with one skinned rig). The source is
 * normally a hidden clone with an AnimationMixer on it; the target is what is drawn.
 */
export class Retargeter {
  private readonly links: { name: CanonBone; src: THREE.Bone; dst: THREE.Bone; srcRestInv: THREE.Quaternion; dstRestCorr: THREE.Quaternion }[] = [];
  private readonly hipScale: number;
  private readonly srcHipsRest: THREE.Vector3;
  private readonly dstHipsRest: THREE.Vector3;
  /** Canonical bones the target lacks (shown in the lab's info line). */
  readonly missing: CanonBone[] = [];
  private readonly dstRootQ = new THREE.Quaternion();

  constructor(private readonly source: THREE.Object3D, private readonly target: THREE.Object3D, srcRest = readRest(source), dstRest = readRest(target)) {
    const corrections = new Map<CanonBone, THREE.Quaternion>();
    for (const name of CANON) {
      const src = srcRest.bones.get(name), dst = dstRest.bones.get(name);
      if (!src || !dst) { if (src) this.missing.push(name); continue; }
      const aim = AIM[name];
      let corr: THREE.Quaternion;
      const sAim = aim && srcRest.pos.get(aim), dAim = aim && dstRest.pos.get(aim);
      if (sAim && dAim) {
        const sd = sAim.clone().sub(srcRest.pos.get(name)!).normalize();
        const dd = dAim.clone().sub(dstRest.pos.get(name)!).normalize();
        corr = new THREE.Quaternion().setFromUnitVectors(dd, sd);
      } else {
        const parent = PARENT[name];
        corr = (parent && corrections.get(parent)?.clone()) || new THREE.Quaternion();
      }
      corrections.set(name, corr);
      this.links.push({
        name, src, dst,
        srcRestInv: srcRest.rot.get(name)!.clone().invert(),
        dstRestCorr: corr.clone().multiply(dstRest.rot.get(name)!),
      });
    }
    this.srcHipsRest = srcRest.pos.get("hips")?.clone() ?? new THREE.Vector3();
    this.dstHipsRest = dstRest.pos.get("hips")?.clone() ?? new THREE.Vector3();
    this.hipScale = this.srcHipsRest.y > 1e-4 ? this.dstHipsRest.y / this.srcHipsRest.y : 1;
  }

  /** Copies the source's current pose (its mixer already run) onto the target. */
  apply(opts: RetargetOptions): void {
    this.source.updateMatrixWorld(true);
    this.target.updateMatrixWorld(true);
    this.target.getWorldQuaternion(this.dstRootQ);
    const srcNow = new THREE.Quaternion();
    for (const l of this.links) {
      charSpace(this.source, l.src, srcNow);
      // wanted char-space rotation of the target bone
      const want = tq2.copy(srcNow).multiply(l.srcRestInv).multiply(l.dstRestCorr);
      // to world, then to the parent's local space
      const world = want.premultiply(this.dstRootQ);
      const parentWorld = l.dst.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
      l.dst.quaternion.copy(parentWorld.multiply(world));
      if (l.name === "hips") {
        const now = new THREE.Vector3();
        charSpace(this.source, l.src, undefined, now);
        const travel = now.sub(this.srcHipsRest).multiplyScalar(this.hipScale);
        if (opts.inPlace) travel.x = travel.z = 0;
        const p = this.dstHipsRest.clone().add(travel);
        this.target.localToWorld(p);
        l.dst.parent!.worldToLocal(p);
        l.dst.position.copy(p);
      }
      l.dst.updateMatrixWorld(true);
    }
  }

  /** The target bone a canonical name drives, if both rigs have it. */
  bone(name: CanonBone): THREE.Bone | undefined { return this.links.find((l) => l.name === name)?.dst; }

  /**
   * The rotation the clip asks of target bone `name` now, in the target root's space (call after the source's
   * mixer ran and its matrices are current). false when either rig lacks the bone.
   */
  wanted(name: CanonBone, out: THREE.Quaternion): boolean {
    const l = this.links.find((x) => x.name === name);
    if (!l) return false;
    charSpace(this.source, l.src, out);
    out.multiply(l.srcRestInv).multiply(l.dstRestCorr);
    return true;
  }

  /** The source hips' height above their rest, scaled to the target (m, target root space). */
  hipsRise(): number {
    const l = this.links.find((x) => x.name === "hips");
    if (!l) return 0;
    charSpace(this.source, l.src, undefined, tvB);
    return (tvB.y - this.srcHipsRest.y) * this.hipScale;
  }

  /**
   * Blends the source's current pose over what the target's bones hold now (the code pose): each bone turns
   * `weight(bone)` of the way (0 = untouched, 1 = the clip's). `legYaw` (rad, + = toward the figure's left)
   * turns the legs' clip rotations about the vertical, so a forward stride can run sideways. The hips' position
   * blends with the hips' weight.
   */
  blend(weight: (bone: CanonBone) => number, opts: RetargetOptions & { legYaw?: number }): void {
    this.source.updateMatrixWorld(true);
    this.target.updateMatrixWorld(true);
    this.target.getWorldQuaternion(this.dstRootQ);
    const yaw = opts.legYaw ? tqYaw.setFromAxisAngle(UP, opts.legYaw) : null;
    for (const l of this.links) {
      const w = weight(l.name);
      if (w <= 0.0005) continue;
      charSpace(this.source, l.src, srcNowB);
      const want = tq2.copy(srcNowB).multiply(l.srcRestInv).multiply(l.dstRestCorr);
      if (yaw && LEGS.has(l.name)) want.premultiply(yaw);
      const world = want.premultiply(this.dstRootQ);
      const parentWorld = l.dst.parent!.getWorldQuaternion(tq3).invert();
      const local = parentWorld.multiply(world);
      if (w >= 0.9995) l.dst.quaternion.copy(local); else l.dst.quaternion.slerp(local, w);
      if (l.name === "hips") {
        charSpace(this.source, l.src, undefined, tvB);
        const travel = tvB.sub(this.srcHipsRest).multiplyScalar(this.hipScale);
        if (opts.inPlace) travel.x = travel.z = 0;
        const p = tvC.copy(this.dstHipsRest).add(travel);
        this.target.localToWorld(p);
        l.dst.parent!.worldToLocal(p);
        l.dst.position.lerp(p, w);
      }
      l.dst.updateMatrixWorld(true);
    }
  }
}
