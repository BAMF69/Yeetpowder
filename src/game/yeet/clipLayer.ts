// ---------------------------------------------------------------------------
// clipLayer.ts
// Purpose : Real animation clips on an operator's skin, over the code pose (operativePose.ts + operativeSkin.ts):
//           - Legs: the walk and run clips (data/operator_moves.json locomotion) blended by speed, under the code's
//             upper body, which keeps every gun's hip and aimed hold and where you look. Moving sideways turns the
//             legs toward where you go (up to LEG_YAW_MAX); moving backwards plays the stride in reverse.
//           - Upper body sway: while the legs walk or run, the clip's spine, neck, head and shoulder motion is laid
//             over the code pose as a change from the clip's own average pose (so the code's aim, lean and look
//             stay, and the walk adds its bob, twist and shoulder swing), then both arms are solved back onto
//             where the code holds the gun (two-bone IK, the code's elbow as the pole) with the code's hand turn.
//           - Get-ups: after a tumble lands, the whole body plays the get-up the sim picked (PoseInput.getUp),
//             starting from its lying pose, then blends back to the code pose.
// Usage   : const layer = new ClipLayer(skin.root)   // right after attachSkin, while the skin is in its bind pose
//           each frame, after skin.update():  layer.update(input, dt)
//           layer.bodyWeight: how much of the whole body the get-up has (operative.ts hides the gun above 0.3)
// Notes   : The clips load once per page per source (data/operator_moves.json sources: the Meshy clips in
//           assets/models/meshy/operator-moves.glb, Mixamo ones (lab only, never committed) in operator-moves-mixamo.glb; baked by
//           tools/bake_operator_moves.mjs). Each source has its own rig, so each gets its own hidden skeleton, mixer
//           and retarget onto the skin. Until a source loads, or if it fails, its clips do nothing and the code pose
//           shows. Clip times are set by
//           hand on paused actions (the sim drives get-up time; a stride phase drives the legs), so a frozen or
//           scrubbed figure (the lab) poses exactly.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { Log } from "../../core/log";
import { GET_UPS, getUpClipTime, LOCOMOTION, MOVE_SOURCES, sourceOf } from "../../core/yeet/operatorMoves";
import { LEGS, readRest, Retargeter, type CanonBone, type RigRest } from "./clipRig";
import type { PoseInput } from "./operativePose";

/** Where the game loads a source's baked clips. */
export const movesUrl = (src: string): string => `assets/models/meshy/${MOVE_SOURCES[src]?.out ?? `operator-moves-${src}.glb`}`;

/** Tunables (seconds, m/s, radians). */
export const CLIP_LAYER = {
  /** Below this speed the legs are the code's (standing); full clip by legsFull. */
  legsFrom: 0.4,
  legsFull: 1.4,
  /** How fast the leg weight follows (1/s). */
  legsRate: 10,
  /** Get-up blend in and out (s). */
  getUpIn: 0.12,
  getUpOut: 0.3,
  /** Moving further than this from straight ahead (rad) plays the stride backwards. */
  backAngle: (110 * Math.PI) / 180,
  /** The most the legs turn toward a sideways move (rad). */
  legYawMax: (75 * Math.PI) / 180,
  legYawRate: 8,
  /** How much of the clip's upper-body motion rides on the code pose while walking/running (0 = none, 1 = all). */
  sway: { spine: 0.8, neck: 0.6, shoulders: 1, hipsBob: 1 },
  /** The most a shoulder rolls toward a grip the arm cannot reach (deg). */
  shoulderReach: 45,
  /** A hand further than this from its grip after the sway (m) makes the sway back off (swayOnGun). */
  handSlack: 0.004,
};

/** Upper-body bones the sway turns, parents first, and which sway gain each takes. */
const SWAY: [CanonBone, "spine" | "neck" | "shoulders"][] = [
  ["spine_a", "spine"], ["spine_b", "spine"], ["spine_c", "spine"], ["neck", "neck"], ["head", "neck"],
  ["leftshoulder", "shoulders"], ["rightshoulder", "shoulders"],
];
const ARMS = [["leftarm", "leftforearm", "lefthand"], ["rightarm", "rightforearm", "righthand"]] as const;

/** A clip's average upper-body pose (target root space) and hips rise: what the sway measures motion from. */
interface SwayRef { rot: Map<CanonBone, THREE.Quaternion>; rise: number }

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
const qRoot = new THREE.Quaternion(), qRootInv = new THREE.Quaternion();
const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), vd = new THREE.Vector3(), ve = new THREE.Vector3();
const IDENTITY = new THREE.Quaternion();

/** The last sway, for the lab and tests: the largest upper-bone turn it added (deg) and how far a hand ended
 * from where the code held it (m). */
export const SWAY_DEBUG = { turnDeg: 0, handError: 0, leftError: 0, rightError: 0 };

interface Moves { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip> }
const moves = new Map<string, Promise<Moves | null>>();
let urlOf: (src: string) => string = movesUrl;

/**
 * Where the clips come from, before the first figure asks: the Animation Lab points this at the whole local
 * exports (its dev server serves them), so the get-up tuner can move a trim past a baked file's range.
 */
export function useOperatorMovesFrom(url: (src: string) => string): void { if (!moves.size) urlOf = url; }

/** One source's clips (once per page). null when the file could not load: its clips do nothing. */
export function loadOperatorMoves(src: string): Promise<Moves | null> {
  let m = moves.get(src);
  if (!m) {
    m = new GLTFLoader().loadAsync(urlOf(src)).then((g) => {
      Log.info("art", `operator moves (${src}): ${g.animations.length} clips`);
      return { scene: g.scene, clips: new Map(g.animations.map((a) => [a.name, a])) };
    }, (err: unknown) => {
      Log.warn("art", `operator moves (${src}) did not load (${err instanceof Error ? err.message : String(err)}): code poses for its clips`);
      return null;
    });
    moves.set(src, m);
  }
  return m;
}

/** One source's hidden skeleton, playing onto the skin. */
interface Source { root: THREE.Object3D; mixer: THREE.AnimationMixer; retarget: Retargeter }

const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class ClipLayer {
  private readonly targetRest: RigRest;
  private mixer: THREE.AnimationMixer | null = null;
  private retarget: Retargeter | null = null;
  private walk: THREE.AnimationAction | null = null;
  private run: THREE.AnimationAction | null = null;
  /** Get-up actions by "source|clip", with the source that plays them. */
  private readonly getUps = new Map<string, { action: THREE.AnimationAction; src: Source }>();
  private readonly sources = new Map<string, Source>();
  private readonly locoSrc = sourceOf(LOCOMOTION.walk);
  private disposed = false;
  /** Stride phase, 0..1 through one cycle. */
  private phase = 0;
  private legs = 0;
  private legYaw = 0;
  private body = 0;
  /** The get-up last played and how far in (held while blending out). */
  private lastGetUp = -1;
  private lastElapsed = 0;
  private walkRef: SwayRef | null = null;
  private runRef: SwayRef | null = null;
  private readonly orig = new Map<CanonBone, THREE.Quaternion>();
  private readonly arms = ARMS.map(() => ({ hand: new THREE.Vector3(), handQ: new THREE.Quaternion(), elbow: new THREE.Vector3() }));

  constructor(private readonly target: THREE.Object3D) {
    this.targetRest = readRest(target);
    const wanted = new Set([this.locoSrc, ...GET_UPS.map(sourceOf)]);
    for (const src of wanted) void loadOperatorMoves(src).then((m) => { if (m && !this.disposed) this.attach(src, m); });
  }

  /** How much of the whole body a get-up has now (0..1). */
  get bodyWeight(): number { return this.body; }
  get ready(): boolean { return this.sources.size > 0; }

  private attach(name: string, m: Moves): void {
    const root = cloneSkinned(m.scene);
    root.updateMatrixWorld(true);
    const srcRest = readRest(root); // before any clip moves it
    const retarget = new Retargeter(root, this.target, srcRest, this.targetRest);
    const mixer = new THREE.AnimationMixer(root);
    const src: Source = { root, mixer, retarget };
    this.sources.set(name, src);
    const action = (clipName: string): THREE.AnimationAction | null => {
      const clip = m.clips.get(clipName);
      if (!clip) { Log.warn("art", `operator moves (${name}): no clip ${clipName}`); return null; }
      const a = mixer.clipAction(clip);
      a.play();
      a.paused = true; // times are set by hand
      a.setEffectiveWeight(0);
      return a;
    };
    for (const g of GET_UPS) {
      const key = `${name}|${g.clip}`;
      if (sourceOf(g) !== name || this.getUps.has(key)) continue;
      const a = action(g.clip);
      if (a) this.getUps.set(key, { action: a, src });
    }
    if (name === this.locoSrc) {
      this.retarget = retarget;
      this.mixer = mixer;
      this.walk = action(LOCOMOTION.walk.clip);
      this.run = action(LOCOMOTION.run.clip);
      this.walkRef = this.walk && this.averagePose(this.walk, root);
      this.runRef = this.run && this.averagePose(this.run, root);
    }
  }

  /** Samples a looping clip through one cycle: its average upper-body rotations and hips rise. */
  private averagePose(action: THREE.AnimationAction, source: THREE.Object3D): SwayRef {
    const r = this.retarget!, mixer = this.mixer!;
    const all = [this.walk, this.run, ...[...this.getUps.values()].map((g) => g.action)];
    for (const a of all) a?.setEffectiveWeight(a === action ? 1 : 0);
    const sum = new Map<CanonBone, THREE.Quaternion>(SWAY.map(([b]) => [b, new THREE.Quaternion(0, 0, 0, 0)]));
    let rise = 0;
    const N = 16, len = action.getClip().duration;
    for (let k = 0; k < N; k++) {
      action.time = (k / N) * len;
      mixer.update(0);
      source.updateMatrixWorld(true);
      rise += r.hipsRise() / N;
      for (const [b] of SWAY) {
        if (!r.wanted(b, qa)) continue;
        const acc = sum.get(b)!;
        const sign = acc.x * qa.x + acc.y * qa.y + acc.z * qa.z + acc.w * qa.w < 0 ? -1 : 1; // same hemisphere
        acc.set(acc.x + sign * qa.x, acc.y + sign * qa.y, acc.z + sign * qa.z, acc.w + sign * qa.w);
      }
    }
    for (const a of all) a?.setEffectiveWeight(0);
    for (const q of sum.values()) if (q.lengthSq() > 0) q.normalize(); else q.identity();
    return { rot: sum, rise };
  }

  /**
   * The sway, keeping the hands on the gun: if a hand still misses its grip by more than CLIP_LAYER.handSlack
   * (an arm at full stretch the shoulder cannot help), the code pose is put back and the sway redone at half the
   * weight, up to three times. The hands win over the sway.
   */
  private swayOnGun(r: Retargeter, w: number, runMix: number): void {
    const bones = [...new Set(["hips", ...SWAY.map(([b]) => b), ...ARMS.flat()] as CanonBone[])].map((b) => r.bone(b)).filter((b): b is THREE.Bone => !!b);
    const saved = bones.map((b) => [b.quaternion.clone(), b.position.clone()] as const);
    for (let k = 0, weight = w; k < 4; k++, weight *= 0.5) {
      if (k > 0) {
        bones.forEach((b, i) => { b.quaternion.copy(saved[i][0]); b.position.copy(saved[i][1]); });
        bones[0].updateMatrixWorld(true);
        this.target.updateMatrixWorld(true);
      }
      this.sway(r, weight, runMix);
      if (SWAY_DEBUG.handError <= CLIP_LAYER.handSlack) return;
    }
  }

  /**
   * The walk's upper body over the code pose (see the header), then the arms back onto the gun. w: how much
   * (the leg weight); runMix: walk 0 .. run 1, to blend the two clips' average poses the way the mixer did.
   */
  private sway(r: Retargeter, w: number, runMix: number): void {
    const S = CLIP_LAYER.sway;
    const walkRef = this.walkRef, runRef = this.runRef;
    if (!walkRef || !runRef) return;
    const root = this.target;
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(qRoot);
    qRootInv.copy(qRoot).invert();
    // where the code pose has the hands (on the gun) and the elbows (the IK poles), before anything moves
    ARMS.forEach(([up, low, hand], i) => {
      const h = r.bone(hand), l = r.bone(low);
      if (!h || !l || !r.bone(up)) return;
      h.getWorldPosition(this.arms[i].hand);
      h.getWorldQuaternion(this.arms[i].handQ);
      l.getWorldPosition(this.arms[i].elbow);
    });
    for (const [b] of SWAY) {
      const bone = r.bone(b);
      if (bone) this.orig.set(b, bone.getWorldQuaternion(this.orig.get(b) ?? new THREE.Quaternion()));
    }

    SWAY_DEBUG.turnDeg = 0;
    // the hips bob up and down with the stride (root space up)
    const hips = r.bone("hips");
    if (hips?.parent && S.hipsBob > 0) {
      const bob = (r.hipsRise() - THREE.MathUtils.lerp(walkRef.rise, runRef.rise, runMix)) * w * S.hipsBob;
      const p = root.worldToLocal(hips.getWorldPosition(va));
      p.y += bob;
      hips.parent.worldToLocal(root.localToWorld(p));
      hips.position.copy(p);
      hips.updateMatrixWorld(true);
    }
    // each upper bone: its code rotation, turned by how far the clip is from its average now
    for (const [b, gain] of SWAY) {
      const bone = r.bone(b), orig = this.orig.get(b);
      if (!bone?.parent || !orig || !r.wanted(b, qa)) continue;
      const ref = qb.copy(walkRef.rot.get(b)!).slerp(runRef.rot.get(b)!, runMix);
      const delta = qa.multiply(ref.invert()); // root space: the clip now relative to its average
      qc.copy(IDENTITY).slerp(delta, w * S[gain]);
      SWAY_DEBUG.turnDeg = Math.max(SWAY_DEBUG.turnDeg, THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(qc.w)))));
      const world = qc.premultiply(qRoot).multiply(qRootInv).multiply(orig); // root space -> world, on the code rotation
      bone.parent.getWorldQuaternion(qb).invert();
      bone.quaternion.copy(qb.multiply(world));
      bone.updateMatrixWorld(true);
    }
    // the arms back onto the gun
    ARMS.forEach(([up, low, hand], i) => {
      const u = r.bone(up), l = r.bone(low), h = r.bone(hand);
      if (!u || !l || !h) return;
      reachWithShoulder(u, l, h, this.arms[i].hand);
      solveTwoBone(u, l, h, this.arms[i].hand, this.arms[i].elbow, this.arms[i].handQ);
    });
    const err = ARMS.map(([, , hand], i) => r.bone(hand)?.getWorldPosition(va).distanceTo(this.arms[i].hand) ?? 0);
    SWAY_DEBUG.leftError = err[0]; SWAY_DEBUG.rightError = err[1];
    SWAY_DEBUG.handError = Math.max(...err);
  }

  /** Poses the skin for this frame. Call after the skin has copied the code pose. dt = 0 poses without advancing. */
  update(input: PoseInput, dt: number): void {
    const r = this.retarget, mixer = this.mixer;
    if (!this.sources.size) return;
    const C = CLIP_LAYER;

    // get-up: the whole body
    const gu = input.getUp && GET_UPS[input.getUp.id] ? input.getUp : null;
    if (gu) { this.lastGetUp = gu.id; this.lastElapsed = gu.elapsed; }
    const bodyTarget = gu ? 1 : 0;
    this.body = dt <= 0 ? bodyTarget
      : bodyTarget > this.body ? Math.min(1, this.body + dt / C.getUpIn) : Math.max(0, this.body - dt / C.getUpOut);

    // legs: walking or running on the ground, not doing anything that owns the legs
    const free = input.onGround && !input.tumbling && !input.dead && !gu && input.kneel < 0.05 && !(input.flip && input.flip > 0);
    const legsTarget = free ? smooth(C.legsFrom, C.legsFull, input.speed) : 0;
    this.legs = dt <= 0 ? legsTarget : legsTarget + (this.legs - legsTarget) * Math.exp(-C.legsRate * dt);

    // direction: turn the legs toward a sideways move, reverse the stride for a backwards one
    const angle = input.moveAngle ?? 0;
    const back = Math.abs(angle) > C.backAngle;
    const yawWant = Math.max(-C.legYawMax, Math.min(C.legYawMax, back ? wrap(angle - Math.PI) : angle)) * (input.speed > C.legsFrom ? 1 : 0);
    this.legYaw = dt <= 0 ? yawWant : yawWant + (this.legYaw - yawWant) * Math.exp(-C.legYawRate * dt);

    // the stride: one phase for both clips, at the rate the ground speed asks for
    const { walk, run } = LOCOMOTION;
    const runMix = smooth(walk.speed, run.speed, input.speed);
    const walkLen = this.walk?.getClip().duration ?? 1, runLen = this.run?.getClip().duration ?? 1;
    const cycle = THREE.MathUtils.lerp(walk.speed * walkLen, run.speed * runLen, runMix); // metres per stride cycle
    if (this.legs > 0.001) this.phase = (((this.phase + (back ? -1 : 1) * input.speed / Math.max(0.1, cycle) * dt) % 1) + 1) % 1;

    const showGetUp = this.body > 0.001 && this.lastGetUp >= 0;
    const g = showGetUp ? GET_UPS[this.lastGetUp] : null;
    const getUp = g ? this.getUps.get(`${sourceOf(g)}|${g.clip}`) ?? null : null;
    for (const x of this.getUps.values()) x.action.setEffectiveWeight(x === getUp ? 1 : 0);
    if (getUp) getUp.action.time = getUpClipTime(this.lastGetUp, this.lastElapsed);
    const locoShare = getUp ? 0 : 1;
    if (this.walk) { this.walk.time = this.phase * walkLen; this.walk.setEffectiveWeight((1 - runMix) * locoShare); }
    if (this.run) { this.run.time = this.phase * runLen; this.run.setEffectiveWeight(runMix * locoShare); }

    if (getUp) { // the whole body, from the get-up's own source
      getUp.src.mixer.update(0);
      const body = this.body;
      getUp.src.retarget.blend(() => body, { inPlace: true });
      return;
    }
    if (!r || !mixer || this.legs <= 0.001) return;
    mixer.update(0);
    const legs = this.legs;
    r.blend((bone: CanonBone) => (LEGS.has(bone) ? legs : 0), { inPlace: true, legYaw: this.legYaw });
    this.swayOnGun(r, legs, runMix);
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.sources.values()) s.mixer.stopAllAction();
    this.sources.clear();
    this.mixer = null;
    this.retarget = null;
  }
}

/**
 * Two-bone IK in world space: turns `upper` then `lower` so `end` reaches `target` (as far as the arm reaches),
 * bending toward `pole`, then gives `end` the world rotation `endQ`.
 */
export function solveTwoBone(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3, endQ: THREE.Quaternion): void {
  const a = upper.getWorldPosition(new THREE.Vector3()), b = lower.getWorldPosition(new THREE.Vector3()), c = end.getWorldPosition(new THREE.Vector3());
  const la = a.distanceTo(b), lb = b.distanceTo(c);
  if (la < 1e-5 || lb < 1e-5) return;
  const toT = vd.copy(target).sub(a);
  const d = Math.min(Math.max(toT.length(), Math.abs(la - lb) + 1e-4), la + lb - 1e-4);
  const dir = toT.normalize();
  const bend = ve.copy(pole).sub(a);
  bend.addScaledVector(dir, -bend.dot(dir));
  if (bend.lengthSq() < 1e-10) { bend.copy(b).sub(a); bend.addScaledVector(dir, -bend.dot(dir)); }
  bend.normalize();
  const cosA = (la * la + d * d - lb * lb) / (2 * la * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const elbow = vc.copy(a).addScaledVector(dir, la * cosA).addScaledVector(bend, la * sinA);
  rotateToward(upper, vb.copy(b).sub(a), va.copy(elbow).sub(a));
  const b2 = lower.getWorldPosition(new THREE.Vector3()), c2 = end.getWorldPosition(new THREE.Vector3());
  rotateToward(lower, c2.sub(b2), vd.copy(target).sub(b2));
  if (end.parent) {
    end.parent.getWorldQuaternion(qa).invert();
    end.quaternion.copy(qa.multiply(endQ));
    end.updateMatrixWorld(true);
  }
}

/**
 * When the arm cannot reach `target` from where its shoulder is, swings the shoulder (the arm's parent: the
 * clavicle) toward it, a little at a time, until it can (or CLIP_LAYER.shoulderReach at most): a real shoulder rolls forward to reach.
 */
export function reachWithShoulder(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3): void {
  const clav = upper.parent;
  if (!clav?.parent) return;
  const reach = upper.getWorldPosition(new THREE.Vector3()).distanceTo(lower.getWorldPosition(new THREE.Vector3()))
    + lower.getWorldPosition(new THREE.Vector3()).distanceTo(end.getWorldPosition(new THREE.Vector3()));
  const k = clav.getWorldPosition(new THREE.Vector3());
  let turned = 0;
  for (let step = 0; step < 12; step++) {
    const a = upper.getWorldPosition(new THREE.Vector3());
    const short = a.distanceTo(target) - reach * 0.995;
    if (short <= 0 || turned > THREE.MathUtils.degToRad(CLIP_LAYER.shoulderReach)) return;
    const from = a.clone().sub(k), to = target.clone().sub(k);
    const full = from.angleTo(to);
    if (full < 1e-4) return;
    const angle = Math.min(full, short / Math.max(from.length(), 1e-3) + 0.002); // the arc that closes the gap
    rotateToward(clav, from, from.clone().applyAxisAngle(new THREE.Vector3().crossVectors(from, to).normalize(), angle));
    turned += angle;
  }
}

/** Turns a bone in world space by the rotation taking direction `from` to `to`. */
function rotateToward(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12 || !bone.parent) return;
  const turn = qb.setFromUnitVectors(from.normalize(), to.normalize());
  const world = bone.getWorldQuaternion(qc).premultiply(turn);
  bone.parent.getWorldQuaternion(qa).invert();
  bone.quaternion.copy(qa.multiply(world));
  bone.updateMatrixWorld(true);
}

// ---------------------------------------------------------------------------
// End of clipLayer.ts
// ---------------------------------------------------------------------------
