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
// Notes   : The clips load once per page from assets/models/meshy/operator-moves.glb (tools/bake_operator_moves.mjs);
//           until then, or if the file fails, the layer does nothing and the code pose shows. Clip times are set by
//           hand on paused actions (the sim drives get-up time; a stride phase drives the legs), so a frozen or
//           scrubbed figure (the lab) poses exactly.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { Log } from "../../core/log";
import { GET_UPS, getUpClipTime, LOCOMOTION } from "../../core/yeet/operatorMoves";
import { LEGS, readRest, Retargeter, type CanonBone, type RigRest } from "./clipRig";
import type { PoseInput } from "./operativePose";

export const MOVES_URL = "assets/models/meshy/operator-moves.glb";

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
};

interface Moves { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip> }
let moves: Promise<Moves | null> | null = null;
let movesUrl = MOVES_URL;

/**
 * Where the clips come from, before the first figure asks: the Animation Lab points this at the whole Meshy
 * export (its dev server serves it), so the get-up tuner can move a trim past the baked file's range.
 */
export function useOperatorMovesFrom(url: string): void { if (!moves) movesUrl = url; }

/** The operator clips (once per page). null when the file could not load: figures keep their code poses. */
export function loadOperatorMoves(url = movesUrl): Promise<Moves | null> {
  moves ??= new GLTFLoader().loadAsync(url).then((g) => {
    Log.info("art", `operator moves: ${g.animations.length} clips`);
    return { scene: g.scene, clips: new Map(g.animations.map((a) => [a.name, a])) };
  }, (err: unknown) => {
    Log.warn("art", `operator moves did not load (${err instanceof Error ? err.message : String(err)}): code poses only`);
    return null;
  });
  return moves;
}

const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class ClipLayer {
  private readonly targetRest: RigRest;
  private mixer: THREE.AnimationMixer | null = null;
  private retarget: Retargeter | null = null;
  private walk: THREE.AnimationAction | null = null;
  private run: THREE.AnimationAction | null = null;
  private readonly getUps = new Map<string, THREE.AnimationAction>();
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
    void loadOperatorMoves().then((m) => { if (m && !this.disposed) this.attach(m); });
  }

  /** How much of the whole body a get-up has now (0..1). */
  get bodyWeight(): number { return this.body; }
  get ready(): boolean { return this.retarget !== null; }

  private attach(m: Moves): void {
    const source = cloneSkinned(m.scene);
    source.updateMatrixWorld(true);
    const srcRest = readRest(source); // before any clip moves it
    this.retarget = new Retargeter(source, this.target, srcRest, this.targetRest);
    const mixer = new THREE.AnimationMixer(source);
    this.mixer = mixer;
    const action = (name: string): THREE.AnimationAction | null => {
      const clip = m.clips.get(name);
      if (!clip) { Log.warn("art", `operator moves: no clip ${name}`); return null; }
      const a = mixer.clipAction(clip);
      a.play();
      a.paused = true; // times are set by hand
      a.setEffectiveWeight(0);
      return a;
    };
    this.walk = action(LOCOMOTION.walk.clip);
    this.run = action(LOCOMOTION.run.clip);
    for (const g of GET_UPS) if (!this.getUps.has(g.clip)) { const a = action(g.clip); if (a) this.getUps.set(g.clip, a); }
  }

  /** Poses the skin for this frame. Call after the skin has copied the code pose. dt = 0 poses without advancing. */
  update(input: PoseInput, dt: number): void {
    const r = this.retarget, mixer = this.mixer;
    if (!r || !mixer) return;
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
    const getUpAction = g ? this.getUps.get(g.clip) ?? null : null;
    for (const a of this.getUps.values()) a.setEffectiveWeight(a === getUpAction ? 1 : 0);
    if (getUpAction && g) getUpAction.time = getUpClipTime(this.lastGetUp, this.lastElapsed);
    const locoShare = getUpAction ? 0 : 1;
    if (this.walk) { this.walk.time = this.phase * walkLen; this.walk.setEffectiveWeight((1 - runMix) * locoShare); }
    if (this.run) { this.run.time = this.phase * runLen; this.run.setEffectiveWeight(runMix * locoShare); }
    if (!getUpAction && this.legs <= 0.001) return;
    mixer.update(0);

    const body = getUpAction ? this.body : 0;
    const legs = this.legs;
    r.blend((bone: CanonBone) => (body > 0 ? body : LEGS.has(bone) ? legs : 0), { inPlace: true, legYaw: body > 0 ? 0 : this.legYaw });
  }

  dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.retarget = null;
  }
}

// ---------------------------------------------------------------------------
// End of clipLayer.ts
// ---------------------------------------------------------------------------
