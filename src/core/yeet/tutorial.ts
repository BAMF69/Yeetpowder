import { sandboxLevel } from "./levels";
import type { PlayerState, SimState, Tracer, YeetEvent, YeetSim } from "./sim";
import { TUNING, type WeaponId } from "./tuning";
import { addScaled, aimDir, copy, vec, type Vec3 } from "./vec";
import { rayArena } from "./arena";

export type TutorialStep = "intro" | "pistol" | "pistol-aim" | "launch" | "dummy" | "feet" | "walls" | "recovery"
  | "sakura-lunge" | "sakura-ultra" | "sakura-practice" | "sakura-finisher" | "sakura-shake-lunge" | "sakura-shake-ultra"
  | "reaper-flip" | "reaper-hook" | "reaper-practice" | "reaper-cartwheel" | "reaper-shake-hook" | "reaper-shake-far"
  | "axe-rocket" | "axe-grenade" | "axe-practice" | "axe-shake" | "done";

export type Station = "sakura" | "reaper" | "axe";

export const TUTORIAL_LEDGE = { west: -20, east: -8, north: -20, south: -12, height: 5 };
export const TUTORIAL_PAD = { x: -6, y: 0, z: -16 };
export interface TutorialBoard {
  center: Vec3;
  yaw: number;
  pitch: number;
  width: number;
  height: number;
}
const LEDGE = TUTORIAL_LEDGE;
const PAD = TUTORIAL_PAD;
const LEDGE_TARGET = { x: -10, y: LEDGE.height, z: -16 };
const EAST = -Math.PI / 2;
const STATION_PAD = { x: -7, y: 0, z: 11 };
const FAR = TUNING.reaper.hook.range + TUNING.player.halfWidth + TUNING.touch.shake.reapReach + 4;
const NEXT: Record<Station, TutorialStep> = { sakura: "reaper-flip", reaper: "axe-rocket", axe: "done" };

export function tutorialLevel() {
  const level = sandboxLevel();
  return {
    ...level, name: "Quick Tutorial", spawn: { ...PAD }, spawnYaw: EAST,
    startWeapons: ["pistol", "shotgun"] as WeaponId[], arena: { ...level.arena, dummySpawns: [LEDGE_TARGET] },
  };
}

const onLedge = ({ x, y, z }: PlayerState["pos"]) => y === LEDGE.height
  && x >= LEDGE.west && x <= LEDGE.east && z >= LEDGE.north && z <= LEDGE.south;

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const difference = (a: Vec3, b: Vec3) => vec(a.x - b.x, a.y - b.y, a.z - b.z);

/** A run watches resolved moves. Starting a drill restores the same clean Sandbox state with its own setup. */
export class QuickTutorial {
  step: TutorialStep = "intro";
  private readonly baseline: SimState;
  private launched = false;
  private hitLedgeDummy = false;
  private bigFlip = false;
  private placement: { step: TutorialStep; board: TutorialBoard } | null = null;

  get shootBoard(): boolean {
    return this.readingBoard || this.step === "pistol" || this.step === "pistol-aim";
  }

  get board(): TutorialBoard {
    if (this.placement?.step === this.step) return this.placement.board;
    const eye = this.sim.eye();
    const player = this.sim.player;
    // Targets sit on the sightline. Move instructions sit higher so the floor or dummy is in view.
    const pitch = this.shootBoard ? Math.max(-0.25, Math.min(0.25, player.pitch))
      : Math.max(-1.23, Math.min(1.1, player.pitch + 0.37));
    // Nearby reading signs stay clear of the practice dummy after a reset.
    const range = this.readingBoard && this.step !== "intro" ? 2.25 : this.shootBoard ? 5.6 : 4.8;
    let yaw = player.yaw;
    let distance = 0;
    for (const turn of [0, -0.55, 0.55, -1.1, 1.1, Math.PI]) {
      const direction = aimDir(player.yaw + turn, pitch);
      const clear = Math.max(0.55, rayArena(this.sim.arena, eye, direction, range + 0.45) - 0.45);
      if (clear > distance) { distance = clear; yaw = player.yaw + turn; }
      if (distance >= Math.min(2.4, range) || (!this.shootBoard && this.step === "launch")) break;
    }
    const center = addScaled(copy(eye), aimDir(yaw, pitch), distance);
    const board = { center, yaw, pitch, width: distance * 1.19, height: distance * 0.44 };
    this.placement = { step: this.step, board };
    return board;
  }

  /** A resolved tracer ends at the first arena or dummy hit, so it cannot break a sign through cover. */
  boardHit({ from, to }: Tracer): Vec3 | null {
    if (!this.shootBoard) return null;
    const { center, yaw, pitch, width, height } = this.board;
    const normal = aimDir(yaw, pitch);
    const segment = difference(to, from);
    const length = dot(segment, normal);
    if (Math.abs(length) < 1e-6) return null;
    const t = dot(difference(center, from), normal) / length;
    if (t < 0 || t > 1) return null;
    const hit = addScaled(copy(from), segment, t);
    const relative = difference(hit, center);
    const right = vec(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = aimDir(yaw, pitch + Math.PI / 2);
    return Math.abs(dot(relative, right)) <= width / 2 && Math.abs(dot(relative, up)) <= height / 2 ? hit : null;
  }

  get station(): Station | null {
    const prefix = this.step.split("-")[0];
    return prefix === "sakura" || prefix === "reaper" || prefix === "axe" ? prefix : null;
  }

  constructor(private readonly sim: YeetSim) {
    this.baseline = sim.exportState();
  }

  resetDrill(): void {
    const { sim, baseline } = this;
    sim.importState({ ...baseline, time: sim.time });
    this.placement = null;
    const pl = sim.player;
    this.launched = this.hitLedgeDummy = this.bigFlip = false;
    if (this.step === "launch") {
      pl.weapon = "shotgun";
      pl.pitch = -Math.PI * 0.42;
    } else if (this.step === "dummy" || this.step === "walls" || this.step === "feet" || this.step === "recovery") {
      pl.pos = { x: -12.8, y: LEDGE.height, z: -16 };
      pl.weapon = this.step === "dummy" ? "shotgun" : "pistol";
    }
    const station = this.station;
    if (!station) return;
    pl.pos = { ...STATION_PAD };
    pl.weapon = station;
    pl.owned = [station, "shotgun"];
    const distance = this.step === "reaper-hook" || this.step === "reaper-shake-hook" ? 1.8
      : this.step === "reaper-shake-far" ? FAR : this.step === "sakura-finisher" ? 2.7 : 3.5;
    const dummy = sim.dummies[0];
    dummy.spawn = { ...STATION_PAD, x: STATION_PAD.x + distance };
    dummy.pos = { ...dummy.spawn };
    if (this.step === "sakura-finisher") pl.mag.sakura = 1;
  }

  /** Run after each fixed step, before a drill reset can change the player or dummy. */
  observe(events: readonly YeetEvent[], before: Pick<PlayerState, "onGround" | "pitch" | "pos">): void {
    const shot = events.find((e) => e.type === "fire");
    const { player, dummies: [dummy] } = this.sim;
    const has = (type: YeetEvent["type"]) => events.some((event) => event.type === type);
    if (this.readingBoard) {
      if (shot?.tracers.some((trace) => this.boardHit(trace))) this.advanceBoard();
    } else if (this.step === "pistol" || this.step === "pistol-aim") {
      if (shot?.weapon === "pistol" && shot.aimed === (this.step === "pistol-aim") && shot.tracers.some((trace) => this.boardHit(trace))) {
        this.step = shot.aimed ? "launch" : "pistol-aim";
      }
    } else if (this.step === "launch") {
      if (shot?.weapon === "shotgun" && !shot.aimed && before.pos.y < LEDGE.height && before.pitch < 0 && player.vel.y > 0) this.launched = true;
      if (!before.onGround && player.onGround) {
        if (this.launched && onLedge(player.pos)) this.step = "dummy";
        this.launched = false;
      }
    } else if (this.step === "dummy") {
      this.hitLedgeDummy ||= shot?.weapon === "shotgun" && events.some((e) => e.type === "hit" && e.dummy === 0);
      if (this.hitLedgeDummy && (dummy.down > 0 || (dummy.pos.y < LEDGE.height && !onLedge(dummy.pos)))) {
        this.step = "walls";
        // Keep the launch and bonk intact, then use the gentler pistol for the signs near the back wall.
        player.weapon = "pistol";
      }
    } else if (this.step === "sakura-lunge" && has("lunge")) this.step = "sakura-ultra";
    else if (this.step === "sakura-ultra" && has("ultraslash")) this.step = "sakura-practice";
    else if (this.step === "sakura-finisher" && has("finisher")) this.step = "sakura-practice";
    else if (this.step === "sakura-shake-lunge" && has("lunge")) this.step = "sakura-shake-ultra";
    else if (this.step === "sakura-shake-ultra" && has("ultraslash")) this.step = "sakura-practice";
    else if (this.step === "reaper-flip") {
      const flip = events.find((e) => e.type === "flip");
      if (flip) this.bigFlip = flip.kind === "backflip" && flip.big;
      if (this.bigFlip && events.some((e) => e.type === "slash" && e.weapon === "reaper" && e.reap)) this.step = "reaper-hook";
    } else if (this.step === "reaper-hook" && has("yeetreap")) this.step = "reaper-practice";
    else if (this.step === "reaper-cartwheel" && events.some((e) => e.type === "flip" && e.kind === "cartwheel")) this.step = "reaper-practice";
    else if (this.step === "reaper-shake-hook" && has("yeetreap")) this.step = "reaper-shake-far";
    else if (this.step === "axe-rocket" && shot?.weapon === "axe" && !shot.aimed) this.launched = true;
    else if (this.step === "axe-rocket" && this.launched && !player.onGround && player.vel.y > 0
      && events.some((e) => e.type === "blast" && e.kind === "rocket")) this.step = "axe-grenade";
    else if (this.step === "axe-grenade" && has("grenadeSlash")) this.step = "axe-practice";
    else if (this.step === "axe-shake" && has("grenadeSlash")) this.step = "axe-practice";
  }

  startOptional(step: TutorialStep): void {
    this.step = step;
  }

  skipStation(): void {
    if (this.station) this.step = NEXT[this.station];
  }

  isPractice(): boolean {
    return this.step.endsWith("-practice");
  }

  get readingBoard(): boolean {
    return this.step === "intro" || this.step === "feet" || this.step === "walls" || this.step === "recovery" || this.isPractice()
      || this.step === "reaper-shake-far";
  }

  private advanceBoard(): void {
    if (this.step === "intro") this.step = "pistol";
    else if (this.step === "walls") this.step = "feet";
    else if (this.step === "feet") this.step = "recovery";
    else if (this.step === "recovery") this.step = "sakura-lunge";
    else if (this.isPractice() || this.step === "reaper-shake-far") this.skipStation();
  }
}
