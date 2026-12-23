// ---------------------------------------------------------------------------
// clipLayer.ts
// Purpose : Real animation clips on an operator's skin, over the code pose (operativePose.ts + operativeSkin.ts):
//           - Legs: the walk and run clips (data/operator_moves.json locomotion) blended by speed, under the code's
//             upper body, which keeps every gun's hip and aimed hold and where you look. Moving sideways turns the
//             legs toward where you go (up to LEG_YAW_MAX); moving backwards plays the stride in reverse.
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
import { modelLoader } from "../modelLoader";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { Log } from "../../core/log";
import { BODY_MOTION } from "../../core/yeet/bodyMotion";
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
  /** Get-up blend out (s); it starts at full weight (getUpWeight). */
  getUpOut: 0.3,
  /** Moving further than this from straight ahead (rad) plays the stride backwards. */
  backAngle: (110 * Math.PI) / 180,
  /** The most the legs turn toward a sideways move (rad). */
  legYawMax: (75 * Math.PI) / 180,
  legYawRate: 8,
};

/**
 * The get-up's share of the whole body next frame. A get-up starts at full weight: the world stands the root upright
 * the frame it starts, so fading in would flash the upright code pose between lying and the clip's first (lying)
 * frame. It holds at 1 while it plays (it used to fall back by dt/getUpOut every other frame once it reached exactly 1,
 * BAMF69's "teleported from lying to standing" after a Spin Doctor fall, 2026-12-17) and fades out over getUpOut.
 */
export function getUpWeight(body: number, playing: boolean, dt: number): number {
  if (playing) return 1;
  return dt <= 0 ? 0 : Math.max(0, body - dt / CLIP_LAYER.getUpOut);
}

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
    m = modelLoader().loadAsync(urlOf(src)).then((g) => {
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
    }
  }

  /** Poses the skin for this frame. Call after the skin has copied the code pose. dt = 0 poses without advancing. */
  update(input: PoseInput, dt: number): void {
    const r = this.retarget, mixer = this.mixer;
    if (!this.sources.size) return;
    const C = CLIP_LAYER;

    // get-up: the whole body
    const spec = input.getUp && GET_UPS[input.getUp.id];
    const gu = spec && this.getUps.has(`${sourceOf(spec)}|${spec.clip}`) ? input.getUp : null;
    if (gu) { this.lastGetUp = gu.id; this.lastElapsed = gu.elapsed; }
    this.body = getUpWeight(this.body, gu !== null, dt);

    // legs: walking or running on the ground, not doing anything that owns the legs
    const free = input.onGround && !input.tumbling && !input.dead && !gu && input.kneel < 0.05 && !(input.flip && input.flip > 0) && !input.blown; // thrown back: no run cycle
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
    const legs = this.legs * Math.max(0, 1 - (input.squash ?? 0) * BODY_MOTION.land.fadeRun); // a landing takes the legs
    r.blend((bone: CanonBone) => (LEGS.has(bone) ? legs : 0), { inPlace: true, legYaw: this.legYaw });
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.sources.values()) s.mixer.stopAllAction();
    this.sources.clear();
    this.mixer = null;
    this.retarget = null;
  }
}

// ---------------------------------------------------------------------------
// End of clipLayer.ts
// ---------------------------------------------------------------------------
