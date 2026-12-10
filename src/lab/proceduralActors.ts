// ---------------------------------------------------------------------------
// proceduralActors.ts
// Purpose : Animation Lab: plays the game's code animations (procedural.ts) on the real game objects: the
//           third-person operative (operative.ts, wearing the chosen operator) and the first-person viewmodel
//           (viewmodel.ts). Both are stateful (eased joints, recoil timers), so seeking is a replay: jump back or
//           far ahead and the move is re-simulated from its start in fixed steps; playing steps forward.
// Usage   : const tp = new ProceduralBody(); scene.add(tp.root); tp.set(entry, weapon, operator); tp.seek(t, camera)
//           const fp = new ProceduralView(); camera.add(fp.root); fp.set(entry, weapon, operator); fp.seek(t)
// Notes   : STEP is 1/120 s. A replay of a 3 s move is 360 steps: only on a scrub or a loop restart.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import type { OperatorId } from "../net/profile";
import { PIVOT } from "../game/yeet/figures";
import { FIRST_PERSON_GRIPS } from "../game/yeet/firstPersonGrips";
import { savedEditorPresets, type EditorPresets } from "../game/yeet/gripEditor";
import { makeOperative, type Operative } from "../game/yeet/operative";
import { Viewmodel } from "../game/yeet/viewmodel";
import type { ProceduralEntry, Shots } from "./procedural";

const STEP = 1 / 120;
/** A seek further ahead than this replays instead of stepping (s). */
const REPLAY_AHEAD = 0.25;

/** Shots fired in (from, to]: the count of shot times crossed. */
export function shotsBetween(shots: Shots | undefined, from: number, to: number): number {
  if (!shots || to < shots.at) return 0;
  if (!shots.every) return from < shots.at && to >= shots.at ? 1 : 0;
  const n = (t: number) => (t < shots.at ? 0 : Math.floor((t - shots.at) / shots.every!) + 1);
  return n(to) - n(from);
}

abstract class Replayer {
  protected entry: ProceduralEntry | null = null;
  protected weapon: WeaponId = "pistol";
  protected t = -1;

  /** Poses the actor at t s into the move. */
  seek(t: number): void {
    if (!this.entry) return;
    if (this.t < 0 || t < this.t || t - this.t > REPLAY_AHEAD) {
      this.restart();
      this.t = 0;
      this.step(0, 0);
    }
    while (this.t < t - 1e-6) {
      const dt = Math.min(STEP, t - this.t);
      const from = this.t;
      this.t += dt;
      this.step(from, dt);
    }
  }

  /** Forces the next seek to replay (the weapon or operator changed). */
  invalidate(): void { this.t = -1; }

  protected abstract restart(): void;
  /** Advance from `from` by dt (dt = 0: the very first frame at t = 0). */
  protected abstract step(from: number, dt: number): void;
}

/** The third-person operative acting out a move. */
export class ProceduralBody extends Replayer {
  readonly root = new THREE.Group();
  readonly op: Operative = makeOperative("#6286d9");
  private camera: THREE.Camera = new THREE.PerspectiveCamera();

  constructor() {
    super();
    this.op.root.position.y = PIVOT; // the operative's origin is its middle
    this.op.setHp(1); // full health: the bar over its head stays hidden
    this.root.add(this.op.root);
  }

  set(entry: ProceduralEntry | null, weapon: WeaponId, operator: OperatorId): void {
    this.entry = entry?.tp ? entry : null;
    this.weapon = weapon;
    this.op.setOperator(operator);
    this.invalidate();
  }

  supports(entry: ProceduralEntry): boolean { return !!entry.tp; }

  /** The camera the health bar faces (it is hidden at full health anyway). */
  useCamera(camera: THREE.Camera): void { this.camera = camera; }

  /** Keeps easing and loading art while paused. */
  idle(dt: number): void {
    if (!this.entry?.tp) return;
    this.poseAt(Math.max(0, this.t));
    this.op.update(dt, this.camera);
  }

  protected restart(): void { /* the operative eases from wherever it is: the replay's first steps settle it */ }

  protected step(from: number, dt: number): void {
    const e = this.entry!;
    this.poseAt(this.t);
    if (dt === 0 ? e.shots?.at === 0 : shotsBetween(e.shots, from, this.t) > 0) this.op.fire(this.weapon);
    this.op.update(dt === 0 ? 1 : dt, this.camera); // dt 0 -> snap into the first pose
  }

  private poseAt(time: number): void {
    const e = this.entry!;
    const { input, pitch = 0, roll = 0, heightOffset = 0 } = e.tp!(this.weapon, time, e.duration(this.weapon));
    this.op.root.position.y = PIVOT + heightOffset;
    this.op.root.rotation.set(pitch, 0, roll);
    this.op.setPose(input);
  }
}

/** The first-person arms and gun acting out a move. */
export class ProceduralView extends Replayer {
  readonly vm = new Viewmodel();
  private grips: EditorPresets | null = null;
  useSavedGrips = true;

  get root(): THREE.Group { return this.vm.root; }

  constructor() {
    super();
    this.reloadGrips();
  }

  /** Re-reads the first-person grip editor's saved fits (same browser storage as the in-game editor). */
  reloadGrips(): void {
    const presets = savedEditorPresets(true, FIRST_PERSON_GRIPS); // what the game plays, unless this browser has edits
    const buckets = [presets, ...Object.values(presets.special ?? {})];
    this.grips = buckets.some(({ ready, aimed }) => Object.keys(ready).length || Object.keys(aimed).length) ? presets : null;
    this.invalidate();
  }

  get hasSavedGrips(): boolean { return this.grips !== null; }

  set(entry: ProceduralEntry | null, weapon: WeaponId, operator: OperatorId): void {
    this.entry = entry?.fp ? entry : null;
    this.vm.setOperator(operator); // its arms and legs (viewmodel.ts)
    if (weapon !== this.weapon || this.vm.weapon !== weapon) this.vm.show(weapon);
    this.weapon = weapon;
    this.invalidate();
  }

  supports(entry: ProceduralEntry): boolean { return !!entry.fp; }

  protected restart(): void {
    const vm = this.vm;
    if (vm.weapon !== this.weapon) vm.show(this.weapon);
    vm.resetEditorMotion();
    vm.setAim(0);
    vm.setReload(0);
    vm.setHold("none");
    vm.setTreatment(false);
    vm.setEmpty(false);
    // settle holds and aim before the move starts, so a replay never shows the ease-in
    for (let i = 0; i < 30; i++) vm.update(STEP, false);
    this.entry?.fp?.start?.(vm, this.weapon);
  }

  protected step(from: number, dt: number): void {
    const e = this.entry!;
    const vm = this.vm;
    const aimed = e.shots?.aimed ?? false;
    const shots = dt === 0 ? (e.shots?.at === 0 ? 1 : 0) : shotsBetween(e.shots, from, this.t);
    for (let i = 0; i < shots; i++) vm.fired(this.weapon, TUNING.weapons[this.weapon].trauma, aimed);
    e.fp!.frame?.(vm, this.weapon, this.t);
    // the aimed fit while the sights are mostly up (the aim move is up through its middle half)
    this.applyGrip(aimed || (e.id === "proc:aim" && Math.abs(this.t / e.duration(this.weapon) - 0.5) < 0.25));
    vm.update(dt, e.fp!.copter ?? false);
  }

  private applyGrip(aimed: boolean): void {
    const grip = this.useSavedGrips && this.grips ? (aimed ? this.grips.aimed : this.grips.ready)[this.vm.weapon] : undefined;
    this.vm.setEditorGrip(grip ?? null, false); // null: the game's own hold; not a preview, so as in a match
  }
}
