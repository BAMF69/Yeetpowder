import { sandboxLevel } from "./levels";
import { truck } from "./levelsOutdoor";
import type { PickupState, PlayerState, Tracer, YeetEvent, YeetSim } from "./sim";
import { TUNING, type WeaponId } from "./tuning";
import { addScaled, aimDir, copy, vec, type Vec3 } from "./vec";
import { PRACTICE_PICKUPS, TUTORIAL_BOARDS, TUTORIAL_DUMMY, TUTORIAL_HEALTH_PICKUP, TUTORIAL_SPAWN, TUTORIAL_TARGET_SPAWNS, TUTORIAL_TRUCK } from "./tutorialLayout";

export type TutorialStep = "intro" | "pistol" | "pistol-aim" | "launch" | "dummy" | "feet" | "walls" | "recovery" | "recovery-demo"
  | "sakura-combo" | "sakura-lunge" | "sakura-dash" | "sakura-ultra" | "sakura-finisher" | "sakura-shake-lunge" | "sakura-shake-ultra"
  | "reaper-flip" | "reaper-hook" | "reaper-cartwheel" | "reaper-shake-hook" | "reaper-shake-far"
  | "axe-rocket" | "axe-grenade" | "axe-shake" | "health-pickup" | "heal" | "completion-delay" | "free-practice";

export const STATIONS = ["sakura", "reaper", "axe"] as const;
export type Station = (typeof STATIONS)[number];
const isStation = (weapon: string): weapon is Station => (STATIONS as readonly string[]).includes(weapon);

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
const FIRST_DRILL: Record<Station, TutorialStep> = { sakura: "sakura-lunge", reaper: "reaper-flip", axe: "axe-rocket" };
const HEALING_LESSON_HP = 15;
const HEAL_COMPLETION_DELAY = 3;
const LESSON_OFFER_SECONDS = 10;

export function tutorialLevel() {
  const level = sandboxLevel();
  return {
    ...level, name: "Quick Tutorial", spawn: { ...TUTORIAL_SPAWN }, spawnYaw: 0,
    reviveInPlace: true, manualRespawn: true, healthRespawn: 10,
    startWeapons: ["pistol"] as WeaponId[], arena: { ...level.arena, dummySpawns: [TUTORIAL_DUMMY] },
  };
}

const onLedge = ({ x, y, z }: PlayerState["pos"]) => y === LEDGE.height
  && x >= LEDGE.west && x <= LEDGE.east && z >= LEDGE.north && z <= LEDGE.south;

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const difference = (a: Vec3, b: Vec3) => vec(a.x - b.x, a.y - b.y, a.z - b.z);

/** Tutorial progress watches resolved moves and leaves the player in control of movement and loadout. */
export class QuickTutorial {
  step: TutorialStep = "intro";
  private launched = false;
  private hitLedgeDummy = false;
  private bigFlip = false;
  private dashes = 0;
  private demoStarted = false;
  private finisherLoaded = false;
  private lastLunge = -Infinity;
  private practiceAt = 0;
  private healthPack?: PickupState;
  private truckIndex = -1;
  private readonly discovered = new Set<Station>();
  private latestDiscovery: { station: Station; expires: number } | null = null;
  private practiceUnlocked = false;
  ledgeCleared = false;
  includeShakeDrills = false;

  get shootBoard(): boolean {
    return this.readingBoard || this.step === "pistol" || this.step === "pistol-aim";
  }

  get board(): TutorialBoard {
    return this.step === "free-practice" || this.step === "completion-delay"
      ? TUTORIAL_BOARDS.intro : TUTORIAL_BOARDS[this.step];
  }

  /** A resolved tracer ends at the first arena or dummy hit, so it cannot break a sign through cover. */
  boardHit({ from, to }: Tracer): Vec3 | null {
    if (!this.shootBoard) return null;
    const { center, yaw, pitch, width, height } = this.board;
    if (Math.hypot(from.x - center.x, from.z - center.z) > 8 || Math.abs(from.y - center.y) > 2.8) return null;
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

  constructor(private readonly sim: YeetSim) {}

  get availableLessons(): readonly Station[] {
    return [...this.discovered];
  }

  get lessonOffer(): Station | null {
    const offer = this.latestDiscovery;
    // A slow reader keeps the offer for as long as the new gunblade stays in their hand.
    return this.step === "free-practice" && this.sim.player.dead === 0 && offer
      && (this.sim.time < offer.expires || this.sim.player.weapon === offer.station) ? offer.station : null;
  }

  /** The nearest gunblade pickup the player has not found yet, for the practice room's direction prompt. */
  nextGunblade(): { station: Station; pos: Vec3 } | null {
    if (this.step !== "free-practice") return null;
    const { x, z } = this.sim.player.pos;
    let best: { station: Station; pos: Vec3 } | null = null;
    let bestDistance = Infinity;
    for (const { weapon, pos } of this.sim.pickups) {
      if (weapon === "health" || !isStation(weapon) || this.discovered.has(weapon)) continue;
      const distance = Math.hypot(pos.x - x, pos.z - z);
      if (distance < bestDistance) [best, bestDistance] = [{ station: weapon, pos }, distance];
    }
    return best;
  }

  discover(weapon: WeaponId): Station | null {
    if (!this.practiceUnlocked || !isStation(weapon) || this.discovered.has(weapon)) return null;
    this.discovered.add(weapon);
    this.latestDiscovery = { station: weapon, expires: this.sim.time + LESSON_OFFER_SECONDS };
    return weapon;
  }

  startStation(station: Station): boolean {
    if (this.step !== "free-practice" || !this.discovered.has(station) || this.sim.player.dead > 0) return false;
    this.latestDiscovery = null;
    this.startStep(FIRST_DRILL[station]);
    this.resetDrill();
    return true;
  }

  startStep(step: TutorialStep): void {
    const previousStation = this.station;
    this.step = step;
    const station = this.station;
    const owned = this.sim.player.owned;
    if (step === "launch" && !owned.includes("shotgun")) owned.push("shotgun");
    if (!!station !== !!previousStation) {
      // Keep stray pickups from switching the player away from the gunblade they are learning.
      for (const pickup of this.sim.pickups) if (pickup.weapon !== "health") pickup.disabled = station ? true : undefined;
    }
    this.launched = this.hitLedgeDummy = this.bigFlip = false;
    this.dashes = 0;
    this.demoStarted = this.finisherLoaded = false;
    this.lastLunge = -Infinity;
    if (step === "health-pickup" && !this.healthPack) {
      this.truckIndex = this.sim.addExplosive(truck(TUTORIAL_TRUCK.x, TUTORIAL_TRUCK.z, false), "truck");
      this.healthPack = { weapon: "health", pos: copy(TUTORIAL_HEALTH_PICKUP), taken: false };
      this.sim.pickups.push(this.healthPack);
    }
    if ((station && station !== previousStation) || step === "reaper-hook"
      || step === "reaper-shake-hook" || step === "reaper-shake-far" || step === "sakura-finisher") this.resetTarget();
  }

  takeRecoveryDemo(): boolean {
    if (this.step !== "recovery-demo" || this.demoStarted || this.sim.helpless) return false;
    const p = this.sim.player;
    const near = Math.hypot(p.pos.x + 14, p.pos.z + 15.5) < 2;
    if (!near || !onLedge(p.pos) || !p.onGround || Math.hypot(p.vel.x, p.vel.z) > 1.2) return false;
    this.demoStarted = true;
    return true;
  }

  resetDrill(): void {
    this.startStep(this.step);
    const p = this.sim.player;
    const weapon = this.station ?? (this.step === "launch" || this.step === "dummy" ? "shotgun" : p.weapon);
    p.mag[weapon] = this.step === "sakura-finisher" ? 1 : TUNING.weapons[weapon].mag;
    p.cooldown = p.reloading = p.slashCd = p.slashRecover = p.holdT = p.ultraLeft = p.combo = p.grenadeCd = 0;
    p.stance = p.stanceDashed = false;
    p.hook = -1;
    p.axeGrenades = TUNING.axe.grenadeMag;
    p.axeGrenadeReload = 0;
    if (this.station || this.step === "dummy") this.resetTarget();
    if (this.step === "health-pickup" && this.healthPack) {
      this.sim.resetProp(this.truckIndex);
      this.healthPack.taken = false;
      this.healthPack.respawn = undefined;
      p.healthUses = 0;
    }
    if (this.step === "heal") this.prepareHealingAttempt();
  }

  private prepareHealingAttempt(): void {
    const p = this.sim.player;
    p.hp = HEALING_LESSON_HP;
    p.healthUses = Math.max(1, p.healthUses);
    p.healing = p.healCooldown = 0;
  }

  private resetTarget(): void {
    const station = this.station;
    const spawn = station ? TUTORIAL_TARGET_SPAWNS[station] : TUTORIAL_DUMMY;
    const pos = this.step === "reaper-shake-far" ? { x: 1.2, y: 0, z: 14 }
      : this.step === "reaper-shake-hook" || this.step === "reaper-hook" ? { x: -13.3, y: 0, z: 14 }
        : this.step === "sakura-finisher" ? { x: 9.5, y: 0, z: 14 } : spawn;
    const target = this.sim.dummies[0];
    Object.assign(target, {
      pos: copy(pos), spawn: copy(pos), vel: vec(), hp: TUNING.dummy.hp,
      onGround: true, stun: 0, down: 0, tumble: 0, aiming: 0,
    });
  }

  private openPractice(): void {
    this.practiceUnlocked = true;
    const { dummies, player, pickups } = this.sim;
    // Keep the active drill dummy and add the Sandbox set for free practice.
    if (dummies.length === 1) {
      for (const spawn of sandboxLevel().arena.dummySpawns) {
        if (Math.hypot(spawn.x - dummies[0].pos.x, spawn.y - dummies[0].pos.y, spawn.z - dummies[0].pos.z) > 1) this.sim.addDummy(spawn);
      }
    }
    for (const pickup of PRACTICE_PICKUPS) {
      if (pickup.weapon !== "health" && !player.owned.includes(pickup.weapon)) pickups.push({ ...pickup, taken: false });
    }
    this.startStep("free-practice");
  }

  /** Run after each fixed step with the position immediately before the shot. */
  observe(events: readonly YeetEvent[], before: Pick<PlayerState, "onGround" | "pitch" | "pos">): YeetEvent[] | undefined {
    const shot = events.find((e) => e.type === "fire");
    const { player, dummies: [dummy] } = this.sim;
    const has = (type: YeetEvent["type"]) => events.some((event) => event.type === type);
    if (this.readingBoard && shot?.tracers.some((trace) => this.boardHit(trace))) {
      this.advanceBoard();
    } else if (this.step === "pistol" || this.step === "pistol-aim") {
      if (shot?.weapon === "pistol" && shot.aimed === (this.step === "pistol-aim") && shot.tracers.some((trace) => this.boardHit(trace))) {
        this.startStep(shot.aimed ? "launch" : "pistol-aim");
      }
    } else if (this.step === "launch") {
      if (shot?.weapon === "shotgun" && !shot.aimed && before.pos.y < LEDGE.height && before.pitch < 0 && player.vel.y > 0) this.launched = true;
      if (!before.onGround && player.onGround) {
        if (this.launched && onLedge(player.pos)) this.startStep("dummy");
        this.launched = false;
      }
    } else if (this.step === "dummy") {
      this.hitLedgeDummy ||= shot?.weapon === "shotgun" && events.some((e) => e.type === "hit" && e.dummy === 0);
      if (this.hitLedgeDummy && (dummy.down > 0 || (dummy.pos.y < LEDGE.height && !onLedge(dummy.pos)))) {
        this.ledgeCleared = true;
        this.startStep("walls");
      }
    } else if (this.step === "recovery-demo" && this.demoStarted && has("recover")) this.startStep("health-pickup");
    else if (this.step === "sakura-lunge" && has("lunge")) this.startStep("sakura-combo");
    else if (this.step === "sakura-combo" && has("lunge")) {
      if (this.sim.time - this.lastLunge <= TUNING.sakura.comboWindow) this.startStep("sakura-finisher");
      else this.lastLunge = this.sim.time;
    }
    else if (this.step === "sakura-finisher") {
      if (!this.finisherLoaded && player.ultraLeft === 0 && player.reloading === 0) {
        player.mag.sakura = 1;
        this.finisherLoaded = true;
      }
      if (has("finisher")) this.startStep("sakura-dash");
      else if (shot?.weapon === "sakura") this.finisherLoaded = false;
    } else if (this.step === "sakura-dash") {
      if (!player.stance) this.dashes = 0;
      else if (has("dash") && ++this.dashes >= 2) this.startStep("sakura-ultra");
    } else if (this.step === "sakura-ultra" && has("ultraslash")) {
      this.startStep(this.includeShakeDrills ? "sakura-shake-lunge" : "free-practice");
    } else if (this.step === "sakura-shake-lunge" && has("lunge")) this.startStep("sakura-shake-ultra");
    else if (this.step === "sakura-shake-ultra" && has("ultraslash")) this.startStep("free-practice");
    else if (this.step === "reaper-flip") {
      const flip = events.find((e) => e.type === "flip");
      if (flip) this.bigFlip = flip.kind === "backflip" && flip.big && this.nearStation(before.pos);
      if (this.bigFlip && events.some((e) => e.type === "slash" && e.weapon === "reaper" && e.reap)) this.startStep("reaper-hook");
    } else if (this.step === "reaper-hook" && has("yeetreap")) this.startStep("reaper-cartwheel");
    else if (this.step === "reaper-cartwheel" && events.some((e) => e.type === "flip" && e.kind === "cartwheel")) {
      this.startStep(this.includeShakeDrills ? "reaper-shake-hook" : "free-practice");
    } else if (this.step === "reaper-shake-hook" && has("yeetreap")) this.startStep("reaper-shake-far");
    else if (this.step === "axe-rocket" && shot?.weapon === "axe" && !shot.aimed && this.nearStation(before.pos)) this.launched = true;
    else if (this.step === "axe-rocket" && this.launched && !player.onGround && player.vel.y > 0
      && events.some((e) => e.type === "blast" && e.kind === "rocket")) this.startStep("axe-grenade");
    else if ((this.step === "axe-grenade" || this.step === "axe-shake") && has("grenadeSlash")) {
      this.startStep(this.step === "axe-grenade" && this.includeShakeDrills ? "axe-shake" : "free-practice");
    } else if (this.step === "health-pickup" && has("healthPack") && player.dead === 0) {
      this.startStep("heal");
      player.healCooldown = 0;
      return this.sim.detonateProp(this.truckIndex, HEALING_LESSON_HP);
    } else if (this.step === "heal") {
      if (has("playerRespawn")) this.prepareHealingAttempt();
      if (has("heal")) {
        this.practiceAt = this.sim.time + HEAL_COMPLETION_DELAY;
        this.startStep("completion-delay");
      }
    } else if (this.step === "completion-delay" && player.dead === 0 && this.sim.time >= this.practiceAt) {
      this.openPractice();
    }
  }

  private nearStation(pos: Vec3): boolean {
    const station = this.station;
    if (!station) return false;
    const target = TUTORIAL_TARGET_SPAWNS[station];
    return Math.hypot(pos.x - target.x, pos.y - target.y, pos.z - target.z) < 10;
  }

  skipStation(): void {
    if (this.station) this.startStep("free-practice");
  }

  get readingBoard(): boolean {
    return this.step === "intro" || this.step === "feet" || this.step === "walls" || this.step === "recovery"
      || this.step.includes("-shake");
  }

  private advanceBoard(): void {
    if (this.step === "intro") this.startStep("pistol");
    else if (this.step === "walls") this.startStep("feet");
    else if (this.step === "feet") this.startStep("recovery");
    else if (this.step === "recovery") this.startStep("recovery-demo");
    else if (this.step === "sakura-shake-lunge") this.startStep("sakura-shake-ultra");
    else if (this.step === "reaper-shake-hook") this.startStep("reaper-shake-far");
    else if (this.step.includes("-shake")) this.skipStation();
  }
}
