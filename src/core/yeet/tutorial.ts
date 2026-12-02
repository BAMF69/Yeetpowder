import { sandboxLevel } from "./levels";
import type { PlayerState, SimState, Tracer, YeetEvent, YeetSim } from "./sim";
import { TUNING, type WeaponId } from "./tuning";
import type { Vec3 } from "./vec";

export type TutorialStep = "intro" | "pistol" | "pistol-aim" | "launch" | "dummy" | "feet" | "walls" | "recovery"
  | "sakura-lunge" | "sakura-ultra" | "sakura-practice" | "sakura-finisher" | "sakura-shake-lunge" | "sakura-shake-ultra"
  | "reaper-flip" | "reaper-hook" | "reaper-practice" | "reaper-cartwheel" | "reaper-shake-hook" | "reaper-shake-far"
  | "axe-rocket" | "axe-grenade" | "axe-practice" | "axe-shake" | "done";

export type Station = "sakura" | "reaper" | "axe";

export const TUTORIAL_LEDGE = { west: -20, east: -8, north: -20, south: -12, height: 5 };
export const TUTORIAL_PAD = { x: -6, y: 0, z: -16 };
export const TUTORIAL_TARGETS = {
  radius: 1.35,
  boards: [{ x: 0.5, y: 1.6, z: -16 }, { x: 0.5, y: 1.6, z: -12.5 }],
};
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

/** Use the resolved segment so a wall in front of a board still stops the shot. */
export function practiceTargetHit({ from, to }: Tracer): Vec3 | null {
  const dx = to.x - from.x;
  if (dx === 0) return null;
  for (const board of TUTORIAL_TARGETS.boards) {
    const t = (board.x - from.x) / dx;
    if (t < 0 || t > 1) continue;
    const y = from.y + (to.y - from.y) * t;
    const z = from.z + (to.z - from.z) * t;
    if (Math.hypot(y - board.y, z - board.z) <= TUTORIAL_TARGETS.radius) return { x: board.x, y, z };
  }
  return null;
}

/** A run watches resolved moves. Starting a drill restores the same clean Sandbox state with its own setup. */
export class QuickTutorial {
  step: TutorialStep = "intro";
  private readonly baseline: SimState;
  private launched = false;
  private hitLedgeDummy = false;
  private bigFlip = false;

  get boardsVisible(): boolean {
    return this.step === "intro" || this.step === "pistol" || this.step === "pistol-aim";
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
    const pl = sim.player;
    this.launched = this.hitLedgeDummy = this.bigFlip = false;
    if (this.step === "launch") {
      pl.weapon = "shotgun";
      pl.pitch = -Math.PI * 0.42;
    } else if (this.step === "dummy" || this.step === "walls" || this.step === "feet" || this.step === "recovery") {
      pl.pos = { x: -12.8, y: LEDGE.height, z: -16 };
      pl.weapon = "shotgun";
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
    if (this.step === "pistol" || this.step === "pistol-aim") {
      if (shot?.weapon === "pistol" && shot.aimed === (this.step === "pistol-aim") && shot.tracers.some(practiceTargetHit)) {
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
      if (this.hitLedgeDummy && (dummy.down > 0 || (dummy.pos.y < LEDGE.height && !onLedge(dummy.pos)))) this.step = "walls";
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

  get canContinue(): boolean {
    return this.step === "intro" || this.step === "feet" || this.step === "walls" || this.step === "recovery" || this.isPractice()
      || this.step === "reaper-shake-far";
  }

  continue(): void {
    if (this.step === "intro") this.step = "pistol";
    else if (this.step === "walls") this.step = "feet";
    else if (this.step === "feet") this.step = "recovery";
    else if (this.step === "recovery") this.step = "sakura-lunge";
    else if (this.isPractice() || this.step === "reaper-shake-far") this.skipStation();
  }
}
