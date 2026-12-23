import { IndustrialYard, type YardState } from "./industrialYard";
// ---------------------------------------------------------------------------
// sim.ts
// Purpose : Yeetpowder's toy simulation, engine-free: the player's run/jump/recoil movement, the four guns (Pea
//           Pistol, Boomstick, Spin Doctor, Gatling Copter prototype), wall bonks, run-and-gun tumbles, gun pickups,
//           and target dummies that get knocked flying and (in Fight Back) shoot back. The renderer
//           (src/game/YeetWorld.ts) only draws what this produces.
// Usage   : const sim = new YeetSim(TUNING, fightLevel());       // or sandboxLevel() (src/core/yeet/levels.ts)
//           each fixed step: const events = sim.step(input)    // input: YeetInput, events: YeetEvent[]
//           mouse look between steps: sim.look(dYaw, dPitch)
// Notes   : No three import, fixed step (TUNING.step). Chance rolls (tumbles) come from a seeded Park-Miller
//           generator, so the same level + the same inputs give the same run, and a scripted browser run replays
//           exactly in Vitest (tests/yeetSim.test.ts). Every body has mass 1: recoil and knockback are velocity kicks.
//           Yaw going down turns you right; hip fire twists you right (the gun sits right of your centre).
//
// Pseudocode (player step):
//   knocked out? count down, respawn (Fight Back resets your guns and the pickups) ; stunned or tumbling? no control
//   weapon keys -> switch to a gun you own (not while crashing)
//   ground: accelerate toward WASD * runSpeed; above run speed slide down with friction (recoil keeps its speed)
//   air: small air control, light drag ; jump if grounded
//   fire: vel -= aim * recoil (mid-air: * airRecoil) ; grounded: + hop ; spin -= twist (aimed: much less)
//         hitscan pellets -> dummies take damage + knockback ; moving fast? roll for a tumble
//   copter: while held vel -= aim * thrust*dt, heat up, turn right, aim wobbles; overheat -> crash -> landing hurts
//   yaw += spin*dt, spin decays ; gravity ; move through the room ; fast wall hit -> bonk stun + bounce
//   walk over a pickup -> own that gun
// Pseudocode (Fight Back dummy):
//   turn toward you ; can see you, standing still, cooled down -> glow (telegraph) -> throw a ball at your chest
//   knocked about while glowing -> the shot is cancelled ; ball hits you -> damage + knockback ; 0 hp -> knocked out
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// Updated : 2026-11-21 with Claude (Opus 5.5, claude-opus-5-5): playtest 3: levels, pickups, twist, tumbles, AI
// ---------------------------------------------------------------------------
import { moveBody, rayArena, rayBox, type Box, type ExplosiveKind } from "./arena";
import type { Level } from "./levels";
import { GET_UPS, getUpSeconds, pickGetUp, type TumbleCause } from "./operatorMoves";
import { GUNBLADES, INPUT_WEAPONS, type Tuning, type WeaponId, type WeaponTuning } from "./tuning";
import { addScaled, aimDir, copy, len, lenXZ, normalize, spreadDir, vec, type Vec3 } from "./vec";
import { blast, centerOf, makeExplosives, restoreExplosive, tickWrecks, wreck, type BlastSpec, type ExplosiveState } from "./hazards";

export interface YeetInput {
  /** -1..1: strafe right is +x, forward is +z (WASD / stick). */
  moveX: number;
  moveZ: number;
  jump: boolean;
  /** Fire pressed this step (semi-auto guns). */
  firePressed: boolean;
  /** Fire held (auto guns, the copter). */
  fireHeld: boolean;
  /** An index into INPUT_WEAPONS to switch weapon this step, or -1 to keep it. */
  select: number;
  /** Respawn the player (R). */
  reset: boolean;
  /** Right mouse held: aimed fire (the gun is centred: full push, little twist, tight spread). */
  aiming: boolean;
  /** Shift held: sprint while stamina lasts. */
  sprint: boolean;
  /** Reload the current gun (R). */
  reload: boolean;
  /** Use one charge of a carried health pack (one-shot press). */
  heal?: boolean;
  /**
   * Knocked out: come back now (the respawn screen's SPAWN, one-shot press). Ignored until
   * TUNING.player.respawnUnlock seconds after the knockout; at respawnAuto you come back anyway.
   */
  spawn?: boolean;
  /** Slash with a gunblade (F pressed this step). */
  slash: boolean;
  /** F held: past a moment it becomes the hold move (scythe hook, katana dash stance). */
  slashHeld: boolean;
  /** Playing on a touch screen: the Gatling's random wobble and turn are gentler (TUNING.touch.recoil). */
  touch?: boolean;
  /** A touch shake with a shield or grenade equipped. */
  guardShake?: boolean;
  /** Assigned by the authoritative bot brain. Network input sanitization strips this field. */
  rocketTarget?: number;
}

export const NO_INPUT: YeetInput = {
  moveX: 0, moveZ: 0, jump: false, firePressed: false, fireHeld: false, select: -1, reset: false, aiming: false, sprint: false, reload: false, slash: false, slashHeld: false,
};

/** Seconds a knocked-out player has been down (meaningful while dead is counting down from respawnAuto). */
export function downFor(p: PlayerState, t: Tuning): number { return t.player.respawnAuto - p.dead; }
/** True once a knocked-out player may press SPAWN (the respawn screen's button unlocks). */
export function canSpawn(p: PlayerState, t: Tuning): boolean { return p.dead > 0 && p.dead <= t.player.respawnAuto && downFor(p, t) >= t.player.respawnUnlock; }

export type FlipKind = "backflip" | "frontflip" | "cartwheel";

/** Targets of melee, the hook and the finisher: a dummy index, or PLAYER_CODE + a player index. */
export const PLAYER_CODE = 1000;

export interface Tracer {
  from: Vec3;
  to: Vec3;
  hit: boolean;
}

// Match the turns and the seating beat of the canister animation.
const AXE_CANISTER_CUES = [
  [0.10, "axe_canister_loosen"],
  [0.71, "axe_canister_seat"],
  [0.92, "axe_canister_lock"],
] as const;

export type YeetEvent =
  | { type: "fire"; weapon: WeaponId; tracers: Tracer[]; aimed: boolean }
  | { type: "yeet"; speed: number }
  | { type: "bonk"; who: "player" | number; at: Vec3; speed: number }
  | { type: "land"; speed: number }
  | { type: "hit"; dummy: number; damage: number; at: Vec3; headshot?: true }
  | { type: "down"; dummy: number }
  | { type: "respawn"; dummy: number }
  | { type: "overheat" }
  | { type: "crash"; at: Vec3; hits: number }
  | { type: "switch"; weapon: WeaponId }
  | { type: "playerRespawn" }
  | { type: "tumble" }
  | { type: "recover" }
  /** Thrown off your feet by someone else's hit or blast (TUNING.tumble.knockedBy): a tumble, then a "hit" get-up. */
  | { type: "knockedDown"; by: number }
  /** A tumble landed: lying in get-up `id`'s start pose, then getting up (operatorMoves.ts GET_UPS). */
  | { type: "getUp"; id: number }
  | { type: "shieldBash"; hits: number; charged: boolean; victims: number[]; followup?: true }
  | { type: "pickup"; weapon: WeaponId }
  | { type: "heal"; amount: number; ringOut?: true }
  | { type: "healthPack" }
  | { type: "selfDown"; target: number; cause: "bonk" | "explosion" }
  | { type: "healing" }
  | { type: "sharkApproach"; at: Vec3 }
  | { type: "dummyAim"; dummy: number }
  | { type: "dummyFire"; dummy: number }
  | { type: "ballPop"; at: Vec3 }
  | { type: "playerHit"; dummy: number; damage: number; at: Vec3 }
  | { type: "playerDown"; dummy: number }
  | { type: "reload"; weapon: WeaponId }
  | { type: "reloaded"; weapon: WeaponId }
  | { type: "dry"; weapon: WeaponId }
  | { type: "slash"; weapon: WeaponId; hits: number; reap: boolean; combo: number }
  /** side: which way you were moving across your aim, +1 right (D), -1 left (A), 0 for flips. */
  | { type: "flip"; kind: FlipKind; side: number; big: boolean }
  | { type: "lunge" }
  | { type: "finisher"; dummy: number }
  | { type: "hook"; dummy: number }
  | { type: "unhook"; dummy: number }
  | { type: "yeetreap"; dummy: number }
  | { type: "stance"; on: boolean }
  | { type: "dash" }
  | { type: "ultraslash"; hits: number; round: number; last: boolean }
  /** blocked: a shield took it (damage 0); other hits can also do 0 damage (the Sakura finisher's knock). */
  | { type: "pvpHit"; by: number; target: number; damage: number; at: Vec3; headshot?: true; blocked?: true }
  /** A player knocked out another. `how`: the weapon, or "yeetreap", "blast", "bonk", "shark" (the kill feed's verb). */
  | { type: "pvpDown"; by: number; target: number; how?: string; weapon?: WeaponId; environment?: Vec3; headshot?: true }
  | { type: "environmentDown"; target: number; how: "blast" | "bonk" | "shark"; at: Vec3 }
  | { type: "heroLanding" }
  | { type: "yeetSlam"; speed: number }
  | { type: "explode"; index: number; kind: ExplosiveKind; at: Vec3; push?: Vec3 } // push: which way a door flies
  | { type: "blast"; kind: "rocket" | "grenade"; at: Vec3; radius: number }
  | { type: "bounce"; at: Vec3 }
  | { type: "grenadeSlash" }
  | { type: "axeCanisterCue"; sound: typeof AXE_CANISTER_CUES[number][1] }
  | { type: "grenadePrimed" }
  | { type: "yardImpact"; at: Vec3 }
  | { type: "explosiveBack"; index: number }
  | { type: "eaten"; who: "player" | number; by: number; at: Vec3 };

/** An event with the index of the player it belongs to (step() tags every player-caused event). */
export type TaggedEvent = YeetEvent & { p?: number; time?: number };

export interface PlayerState {
  sharkT: number;
  /** s spent in the water this time in (TUNING.swim): the shark bites at TUNING.shark.approach; 0 once back on land. */
  swimT: number;
  /** Ring Out damage (%, TUNING.ringOut): raises the knockback you take; 0 again after a knockout. */
  damage: number;
  sharkBy: number;
  swallowed: boolean;
  shielding: boolean;
  touchGuard?: boolean;
  slamAir?: boolean;
  slamLand?: boolean;
  copterGroundY?: number;
  healthUses: number;
  healing: number;
  healCooldown: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  /** Yaw spin rate (rad/s) from recoil twist; negative turns right. */
  spin: number;
  onGround: boolean;
  stun: number;
  weapon: WeaponId;
  /** Guns you can switch to (Fight Back starts you with two). */
  owned: WeaponId[];
  cooldown: number;
  heat: number;
  /** Overheated: crashing until landed, then locked out until fully cooled. */
  crashing: boolean;
  overheated: boolean;
  /** "YEET!" fired for this launch already (re-arms once speed drops). */
  yeeted: boolean;
  hp: number;
  /** > 0 while knocked out: seconds until you respawn. */
  dead: number;
  /** > 0 while tumbling (run-and-gun): seconds of no control left. */
  tumbling: number;
  tumbleAge: number;
  /** Seconds left in a charged shield bash knockdown and recovery. */
  bashDown?: number;
  bash?: { remaining: number; direction: Vec3; entrySpeed: number; hit: number[]; charged: boolean };
  /** Head-over-heels rate (rad/s) for the third-person body while tumbling. */
  tumbleRoll: number;
  /** > 0 while getting up after a tumble landed: seconds of no control left (operatorMoves.ts). */
  getUp: number;
  /** Which get-up (index into GET_UPS) is playing; -1 when none. Picked when the tumble lands. */
  getUpId: number;
  /** Why the current tumble started: "hit" (thrown by someone else: a longer get-up) or "self" (run-and-gun). */
  tumbleCause: TumbleCause;
  /** Seconds of sprint left, and whether you are sprinting this step. */
  stamina: number;
  sprinting: boolean;
  /** Emptied the stamina: no sprint until it refills past sprint.winded. */
  winded: boolean;
  sprintRest: number;
  /** Rounds left in each gun's magazine (reserve is infinite). */
  mag: Record<WeaponId, number>;
  /** > 0 while reloading the current gun: seconds left. */
  reloading: number;
  /** Gunblades: sim time of the last gun shot (Reap window), slash cooldown, the Sakura's swing recovery (a revolver
   * shot during it cancels it and lunges), the combo count and when the last slash landed. */
  lastShotAt: number;
  /** s until the Kaboomerax's grenade slash can be used again. */
  grenadeCd: number;
  /** Elapsed fuse time for the grenade in hand, or undefined when unprimed. */
  grenadeCook?: number;
  grenadeRecovery?: boolean;
  shortGetUp?: boolean;
  sniperBackFall?: boolean;
  /**
   * Knocked out and landed: the way the body rolls. Backwards (-1), or forwards (1) when it was thrown forwards; it
   * keeps the yaw it landed with. `stopped` once it met something solid: it spins there. Replaced, never edited.
   */
  koRoll?: { dir: 1 | -1; yaw: number; stopped?: boolean };
  getUpLength?: number;
  /** The Kaboomerax's grenade launcher: grenades left, and s until its reload is done (0 = not reloading). */
  axeGrenades: number;
  axeGrenadeReload: number;
  /** The player who last hurt this one (-1 = none) and when (s): a knockout by water or blast credits them. */
  lastHitBy: number;
  lastHitWeapon?: WeaponId;
  lastHitAt: number;
  /**
   * When this player last launched itself (a shot's kick at bonk speed or more: the Boomstick, not a pistol tap). A launch after the last hit takes the
   * hitter's claim on a bonk or a fall in the water: you flew there yourself (BAMF69, 2026-12-17).
   */
  selfLaunchAt?: number;
  slashCd: number;
  slashRecover: number;
  combo: number;
  lastSlashAt: number;
  /** The last flip (Reaper's Kick, the Kaboomerax grenade slash): when, which, which side. Replays turn the figure by it. */
  lastFlip?: { at: number; kind: FlipKind; side: number };
  /** How long F has been held (s); whether this hold already tried its move. */
  holdT: number;
  holdUsed: boolean;
  /** Reaper's Kick: the hooked dummy (-1 = none) and for how long. */
  hook: number;
  hookT: number;
  /** Six-Shot Sakura: the reversed-blade dash stance, whether it has dash-fired, and ULTRASLASH rounds still to fire. */
  stance: boolean;
  stanceDashed: boolean;
  ultraLeft: number;
  ultraT: number;
  ultraRound: number;
  /** The dummy this hold's opening slash hit (-1 = none): the hook yanks it back even after the slash shoved it. */
  slashHit: number;
  /** In the air from a Reaper's Kick backflip (the landing will be a hero landing), and the landing's time left. */
  backflipAir: boolean;
  heroLand: number;
}

export interface DummyState {
  pos: Vec3;
  vel: Vec3;
  spawn: Vec3;
  hp: number;
  onGround: boolean;
  stun: number;
  /** > 0 while down (seconds until respawn). */
  down: number;
  /** Visual tumble rate (rad/s), set by hits, decays. */
  tumble: number;
  /** Which way it faces (yaw, the player's convention). */
  face: number;
  /** > 0 while glowing before a shot (seconds left). */
  aiming: number;
  aiCooldown: number;
}

export interface Ball {
  pos: Vec3;
  vel: Vec3;
  life: number;
  owner: number;
}

/** The whole changing state of a run (see YeetSim.exportState). */
export interface SimState {
  time: number;
  seed: number;
  players: PlayerState[];
  dummies: DummyState[];
  balls: Ball[];
  pickups: PickupState[];
  kos: number[];
  explosives: ExplosiveState[];
  projectiles: Projectile[];
  yard?: YardState;
}

/** A rocket or grenade in flight (TUNING.projectile). */
export interface Projectile {
  kind: "rocket" | "grenade";
  pos: Vec3;
  vel: Vec3;
  /** Player index who fired it (credited for its knockouts; its own blast hurts them less). */
  owner: number;
  weapon?: WeaponId;
  /** Fuse time used before release, separate from flight age for owner collision grace. */
  cooked?: number;
  age: number;
  /** A homing rocket's lock: the index of the airborne player it is chasing. */
  target?: number;
  copterHuntLife?: number;
}

export interface PickupState {
  weapon: WeaponId | "health";
  pos: Vec3;
  taken: boolean;
  disabled?: boolean;
  respawn?: number;
}

const PM_M = 2147483647; // Park-Miller modulus (2^31 - 1)
const PM_A = 16807;
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class YeetSim {
  /** Every player in the room (index 0 = player 1). Single player: one. */
  readonly players: PlayerState[];
  /** Knockouts scored by each player on other players (duels). */
  readonly kos: number[];
  /** The player being stepped right now; between steps, the local player. Most rules read `this.player`. */
  private cur = 0;
  /** How hard each player was thrown by others this step (m/s, summed over hits and blasts): TUNING.tumble.knockedBy. */
  private knocked: { speed: number; by: number }[] = [];
  /** Which player is "you" on this screen (online: your slot). `sim.player` and `look()` mean them between steps. */
  localIndex = 0;
  readonly dummies: DummyState[];
  readonly balls: Ball[] = [];
  readonly pickups: PickupState[];
  /** The level's trucks, tanks and drums (hazards.ts): their health and wreck timers. */
  readonly explosives: ExplosiveState[];
  /** Rockets and grenades in flight. */
  readonly projectiles: Projectile[] = [];
  /** Simulated seconds since start. */
  time = 0;
  private seed: number;

  readonly t: Tuning;
  readonly level: Level;
  readonly yard: IndustrialYard;

  constructor(t: Tuning, level: Level, playerCount = 1) {
    this.t = t;
    // Moving scenery and explosive wrecks belong to this match, even when callers reuse a level.
    this.level = { ...level, arena: structuredClone(level.arena) };
    this.yard = new IndustrialYard(this.level);
    this.seed = Math.max(1, Math.floor(level.seed) % PM_M);
    this.players = [];
    for (let i = 0; i < Math.max(1, playerCount); i++) this.players.push(this.makePlayer(i));
    this.kos = this.players.map(() => 0);
    this.dummies = [];
    for (const spawn of level.arena.dummySpawns) this.addDummy(spawn);
    this.pickups = level.pickups.map((p) => ({ weapon: p.weapon, pos: copy(p.pos), taken: false }));
    this.explosives = makeExplosives(this.arena, t);
  }

  addDummy(spawn: Vec3): void {
    this.dummies.push({
      pos: copy(spawn), vel: vec(), spawn: copy(spawn), hp: this.t.dummy.hp, onGround: true, stun: 0, down: 0, tumble: 0,
      face: 0, aiming: 0, aiCooldown: 1.5 + this.dummies.length * 0.45,
    });
  }

  /** The player being stepped (between steps: the local player). */
  get player(): PlayerState {
    return this.players[this.cur];
  }

  /** Everything that changes during play, as plain data (a server snapshot; the base of client prediction). */
  exportState(): SimState {
    return structuredClone({
      time: this.time, seed: this.seed, players: this.players, dummies: this.dummies, balls: this.balls,
      pickups: this.pickups, kos: this.kos, explosives: this.explosives, projectiles: this.projectiles,
      ...(this.yard.props.length ? { yard: this.yard.state } : {}),
    });
  }

  /** Loads a state from exportState (same level and player count). Arrays keep their identity (views hold them). */
  importState(s: SimState): void {
    const c = structuredClone(s);
    this.time = c.time;
    this.seed = c.seed;
    this.players.splice(0, this.players.length, ...c.players);
    this.dummies.splice(0, this.dummies.length, ...c.dummies);
    this.balls.splice(0, this.balls.length, ...c.balls);
    this.pickups.splice(0, this.pickups.length, ...c.pickups);
    this.kos.splice(0, this.kos.length, ...c.kos);
    this.explosives.splice(0, this.explosives.length, ...(c.explosives ?? []));
    this.projectiles.splice(0, this.projectiles.length, ...(c.projectiles ?? []));
    this.yard.restore(c.yard);
    // the boxes follow: a wreck is low, a whole one full height
    for (const ex of this.explosives) {
      const b = this.arena.boxes[ex.box];
      b.max.y = ex.wreckT > 0 ? Math.min(ex.top, b.min.y + this.t.explosive[ex.kind].wreck) : ex.top;
    }
    this.cur = this.localIndex;
  }

  private spawnOf(i: number): { pos: Vec3; yaw: number } {
    const lv = this.level;
    return { pos: copy(lv.spawns?.[i] ?? lv.spawn), yaw: lv.spawnYaws?.[i] ?? lv.spawnYaw };
  }

  private makePlayer(i: number): PlayerState {
    const t = this.t;
    const level = this.level;
    const sp = this.spawnOf(i);
    return {
      sharkT: 0, swimT: 0, damage: 0, sharkBy: -1, swallowed: false, shielding: false,
      healthUses: 0, healing: 0, healCooldown: 0,
      pos: sp.pos, vel: vec(), yaw: sp.yaw, pitch: 0, spin: 0, onGround: true, stun: 0,
      weapon: level.startWeapons[0], owned: [...level.startWeapons], cooldown: 0, heat: 0, crashing: false,
      overheated: false, yeeted: false, hp: t.player.hp, dead: 0, tumbling: 0, tumbleAge: 0, tumbleRoll: 0, getUp: 0, getUpId: -1, tumbleCause: "self",
      stamina: t.sprint.stamina, sprinting: false, winded: false, sprintRest: 0,
      mag: this.fullMags(), reloading: 0,
      lastShotAt: -99, lastHitBy: -1, lastHitAt: -99, grenadeCd: 0, axeGrenades: t.axe.grenadeMag, axeGrenadeReload: 0, slashCd: 0, slashRecover: 0, combo: 0, lastSlashAt: -99,
      holdT: 0, holdUsed: false, hook: -1, hookT: 0, stance: false, slashHit: -1,
      stanceDashed: false, ultraLeft: 0, ultraT: 0, ultraRound: 0,
      backflipAir: false, heroLand: 0,
    };
  }

  /** A new occupant gets a fresh life at this slot's own spawn. */
  resetSlot(i: number): void {
    if (this.players[i]) this.players[i] = this.makePlayer(i);
  }

  private fullMags(): Record<WeaponId, number> {
    const out = {} as Record<WeaponId, number>;
    for (const id of this.t.weaponOrder) out[id] = this.t.weapons[id].mag;
    return out;
  }

  get arena() {
    return this.level.arena;
  }

  /** A number in [0, 1) from the run's seeded generator (deterministic). */
  rand(): number {
    this.seed = (this.seed * PM_A) % PM_M;
    return (this.seed - 1) / (PM_M - 1);
  }

  /** Mouse/stick look, applied between steps (rad). `who` = which player (default player 1). */
  look(dYaw: number, dPitch: number, who = this.localIndex): void {
    const pl = this.players[who] ?? this.player;
    pl.yaw += dYaw;
    pl.pitch = Math.max(-this.t.player.maxPitch, Math.min(this.t.player.maxPitch, pl.pitch + dPitch));
  }

  get weaponTuning(): WeaponTuning {
    return this.t.weapons[this.player.weapon === "shield" ? "pistol" : this.player.weapon];
  }

  /** No control right now (stunned, tumbling, getting up or knocked out). */
  get helpless(): boolean {
    const pl = this.player;
    return pl.stun > 0 || pl.tumbling > 0 || pl.getUp > 0 || pl.dead > 0 || ((pl.grenadeRecovery || pl.sniperBackFall) === true && pl.tumbleAge > 0);
  }

  eye(): Vec3 {
    const p = this.player.pos;
    return vec(p.x, p.y + this.t.player.eyeHeight - this.kneelDepth(), p.z);
  }

  /** How far the eye is down during a hero landing (m): quick drop, then a slower stand-up. */
  kneelDepth(pl: PlayerState = this.player): number {
    const h = this.t.reaper.heroLanding;
    if (pl.heroLand <= 0) return 0;
    const k = 1 - pl.heroLand / h.time; // 0 at touchdown .. 1 standing
    const down = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    return h.kneel * Math.max(0, Math.min(1, down));
  }

  /** One fixed step. One input (single player) or one per player (a duel). Events carry `p`, their player. */
  step(input: YeetInput | YeetInput[]): TaggedEvent[] {
    const inputs = Array.isArray(input) ? input : [input];
    const ev: TaggedEvent[] = [];
    const dt = this.t.step;
    // Establish each defender's aim before any attacker is stepped (no slot-order advantage).
    this.touchInputs = inputs;
    this.players.forEach((p, i) => { p.shielding = p.weapon === "shield" && (!!inputs[i]?.aiming || !!inputs[i]?.touch && !!p.touchGuard) && p.dead === 0 && p.healing === 0; });
    this.time += dt;
    this.knocked = this.players.map(() => ({ speed: 0, by: -1 }));
    for (const p of this.pickups) if (p.taken && p.respawn !== undefined) {
      p.respawn = Math.max(0, p.respawn - dt); if (p.respawn === 0) p.taken = false;
    }
    for (let i = 0; i < this.players.length; i++) {
      this.cur = i;
      const start = ev.length;
      const controls = inputs[i] ?? NO_INPUT;
      const interacting = this.yard.hold(i, this.player.pos, this.player.dead === 0 && !!controls.slashHeld, dt);
      this.stepPlayer(interacting ? { ...controls, slash: this.player.weapon === "shield" && controls.slash, slashHeld: false } : controls, dt, ev);
      for (let k = start; k < ev.length; k++) if (ev[k].p === undefined) ev[k].p = i;
    }
    this.cur = this.localIndex;
    this.dummies.forEach((d, i) => this.stepDummy(d, i, dt, ev));
    this.stepBalls(dt, ev);
    this.stepProjectiles(dt, ev);
    const suspended = this.yard.boxIndex(this.yard.state.crane.cargo);
    for (const ex of tickWrecks(this.explosives, this.arena, dt, (box, top) => box === suspended || this.someoneIn(box, top), this.t)) {
      ev.push({ type: "explosiveBack", index: this.explosives.indexOf(ex) });
    }
    this.stepYard(dt, ev);
    this.knockDowns(ev);
    for (const e of ev) {
      if (e.type === "pvpDown" || e.type === "environmentDown" || e.type === "playerDown" || e.type === "fire" || e.type === "blast" || e.type === "explode") e.time = this.time;
    }
    return ev;
  }

  /**
   * Anyone thrown hard enough by someone else this step goes down: a tumble with cause "hit", so it ends in a
   * "hit" get-up (operatorMoves.ts). Your own blasts (rocket jumps) and run-and-gun never count here.
   */
  private knockDowns(ev: TaggedEvent[]): void {
    const tt = this.t.tumble;
    this.knocked.forEach((k, j) => {
      const v = this.players[j];
      if (!v || k.speed < tt.knockedBy || v.dead > 0 || v.sharkT > 0 || v.tumbling > 0) return;
      const keepVel = copy(v.vel); // the hit's throw stands: the tumble adds its spin and roll, not its hop
      const keepSpin = v.spin;
      this.startTumble([], "hit", v);
      v.vel = keepVel;
      v.spin = keepSpin - tt.spin;
      ev.push({ type: "knockedDown", by: k.by, p: j });
      ev.push({ type: "tumble", p: j });
    });
  }

  private stepYard(dt: number, ev: TaggedEvent[]): void {
    if (!this.yard.props.length) return;
    const bodies = [
      ...this.players.map((p, i) => ({ pos: p.pos, dead: p.dead > 0 || p.sharkT > 0, code: PLAYER_CODE + i })),
      ...this.dummies.map((d, i) => ({ pos: d.pos, dead: d.down > 0, code: i })),
    ];
    this.yard.step(dt, bodies, this.t.player.halfWidth, this.t.player.height, (body, dir, owner, crush) => {
      const target = body.code - PLAYER_CODE;
      const previous = this.cur;
      this.cur = this.players[owner] ? owner : this.localIndex;
      this.hitTarget(body.code, dir, crush ? this.t.player.hp * 2 : 18, crush ? 0 : 19, copy(body.pos), ev, crush ? 0 : 5, false, true);
      this.cur = previous;
      if (target >= 0 && !crush) {
        this.knocked[target] = { speed: 20, by: owner };
      }
      ev.push({ type: "yardImpact", at: copy(body.pos), p: owner });
    }, (box, landed, owner) => {
      const index = this.explosives.findIndex((e) => e.box === box);
      if (index < 0) return;
      const ex = this.explosives[index], b = this.arena.boxes[box];
      if (!landed) ex.top = b.max.y;
      if (ex.wreckT > 0) b.max.y = Math.min(ex.top, b.min.y + this.t.explosive[ex.kind].wreck);
      if (landed && ex.wreckT <= 0) {
        this.blastEvents = ev;
        this.explode(index, ev, undefined, owner);
      }
    });
  }

  // ---- hazards: explosives and water (hazards.ts) -------------------------------------
  /** Is anyone (a player or a dummy) inside where this box would be at full height? */
  private someoneIn(box: number, top: number): boolean {
    const b = this.arena.boxes[box];
    const hw = this.t.player.halfWidth;
    const inside = (p: Vec3) => p.x + hw > b.min.x && p.x - hw < b.max.x && p.z + hw > b.min.z && p.z - hw < b.max.z &&
      p.y < top && p.y + this.t.player.height > b.min.y;
    return this.players.some((p) => inside(p.pos)) || this.dummies.some((d) => inside(d.pos));
  }

  /** Place a live explosive in the arena during a run. Replace the box list to rebuild its spatial index. */
  addExplosive(box: Box, kind: ExplosiveKind): number {
    const index = this.explosives.length;
    this.explosives.push({ box: this.arena.boxes.length, kind, hp: this.t.explosive[kind].hp, wreckT: 0, top: box.max.y });
    this.arena.boxes = [...this.arena.boxes, { ...box, prop: kind }];
    return index;
  }

  resetProp(i: number): void {
    const ex = this.explosives[i];
    if (ex && !this.someoneIn(ex.box, ex.top)) restoreExplosive(ex, this.arena, this.t);
  }

  /** Scripted detonation, used by the healing lesson and ?boom. */
  detonateProp(i: number, localHealthAfter?: number): YeetEvent[] {
    const ev: YeetEvent[] = [];
    const ex = this.explosives[i];
    if (!ex) return ev;
    if (ex.wreckT > 0 || ex.hp <= 0) {
      if (localHealthAfter === undefined) return ev;
      restoreExplosive(ex, this.arena, this.t);
    }
    this.blastEvents = ev;
    this.explode(i, ev, localHealthAfter);
    return ev;
  }

  /** The velocity a smashing body gives a door's pieces (else they fly away from the shooter). */
  private doorPush: Vec3 | null = null;

  /** A body about to hit a door leaf fast enough goes through it, a little slower; slower ones wear it down. */
  private smashDoors(pos: Vec3, vel: Vec3, dt: number, ev: YeetEvent[], by: number): void {
    const d = this.t.explosive.door, hw = this.t.player.halfWidth + 0.05, ht = this.t.player.height;
    this.explosives.forEach((ex, i) => {
      if (ex.kind !== "door" || ex.wreckT > 0) return;
      const b = this.arena.boxes[ex.box];
      const across = b.max.x - b.min.x < b.max.z - b.min.z ? "x" : "z"; // through the leaf's thin side
      const into = Math.abs(vel[across]);
      if (into < 1e-3) return;
      const x = pos.x + vel.x * dt, y = pos.y + vel.y * dt, z = pos.z + vel.z * dt;
      if (x + hw <= b.min.x || x - hw >= b.max.x || z + hw <= b.min.z || z - hw >= b.max.z || y >= b.max.y || y + ht <= b.min.y) return;
      const through = into >= d.smash;
      this.doorPush = through ? copy(vel) : addScaled(vec(), vel, 4 / into);
      this.damageExplosive(i, through ? ex.hp : d.shove * dt, ev, by);
      this.doorPush = null;
      if (through) {
        vel.x *= d.keep;
        vel.z *= d.keep;
      }
    });
  }

  /** A shot or a blast wears an explosive down; at 0 it blows up. */
  private damageExplosive(i: number, damage: number, ev: YeetEvent[], by: number, weapon?: WeaponId): void {
    this.blastEvents = ev;
    const ex = this.explosives[i];
    if (!ex || ex.wreckT > 0 || ex.hp <= 0) return;
    ex.hp -= damage;
    if (ex.hp <= 0) this.explode(i, ev, undefined, by, weapon);
  }

  /** The blast: everyone in reach is pushed away and up and hurt; other explosives in reach take the hit too. */
  private explode(i: number, ev: YeetEvent[], localHealthAfter?: number, by = this.cur, weapon?: WeaponId): void {
    const ex = this.explosives[i];
    const at = centerOf(ex, this.arena);
    wreck(ex, this.arena, this.t);
    if (ex.kind === "door") { // no blast: it flies apart, away from whoever broke it
      const from = this.players[by]?.pos ?? this.player.pos;
      ev.push({ type: "explode", index: i, kind: ex.kind, at, push: this.doorPush ?? addScaled(vec(), normalize(vec(at.x - from.x, 0, at.z - from.z)), 9) });
      return;
    }
    ev.push({ type: "explode", index: i, kind: ex.kind, at });
    this.blastAt(at, this.t.explosive[ex.kind], by, null, i, localHealthAfter, weapon);
  }

  /**
   * A blast at `at`: everyone in reach is pushed away and up and hurt, explosives in reach take the hit (a chain).
   * `by` is the player credited (whoever shot the drum, fired the rocket); `self` scales what the blast does to
   * them (a rocket jump: less damage, more push; null = full, as for a vehicle they shot). `skip`: an explosive
   * that is the blast itself.
   */
  private touchInputs: readonly YeetInput[] = [];

  private blastAt(at: Vec3, spec: BlastSpec, by: number, self: { damage: number; force: number } | null, skip = -1, localHealthAfter?: number, weapon?: WeaponId, grenade = false): void {
    const ev = this.blastEvents;
    const mid = this.t.player.height * 0.55;
    this.players.forEach((v, j) => {
      if (v.dead > 0 || v.sharkT > 0) return;
      const r = blast(at, vec(v.pos.x, v.pos.y + mid, v.pos.z), spec);
      if (r.damage <= 0) return;
      const mine = j === by;
      const guarded = this.guarded(v, normalize(copy(r.push)));
      const autoShield = this.touchInputs[j]?.touch && v.owned.includes("shield") && v.healing === 0 &&
        v.getUp === 0 && v.stun === 0 && v.tumbling === 0 && v.grenadeCook === undefined && !v.crashing;
      if (grenade && (v.shielding || autoShield)) {
        const delta = vec(at.x - v.pos.x, at.y - (v.pos.y + mid), at.z - v.pos.z);
        const aim = aimDir(v.yaw, v.pitch);
        if (autoShield || aim.x * delta.x + aim.y * delta.y + aim.z * delta.z > 0) {
          if (autoShield) {
            v.weapon = "shield";
            v.reloading = 0;
            v.shielding = true;
          }
          const proximity = Math.max(0, 1 - Math.hypot(delta.x, Math.max(0, Math.abs(delta.y) - mid), delta.z) / spec.radius);
          const launch = this.t.shield.slam.maxLaunch * proximity;
          v.vel.x = -delta.x * launch / spec.radius * .35;
          v.vel.z = -delta.z * launch / spec.radius * .35;
          v.vel.y = Math.max(v.vel.y, launch);
          v.onGround = false;
          v.slamAir = true;
          return;
        }
      }
      const thrown = mine ? 1 : this.ringOutScale(v, r.damage * (guarded ? (v.shielding ? this.t.shield.aimedBlastScale : this.t.shield.hipBlastScale) : 1));
      addScaled(v.vel, r.push, (mine && self ? self.force : 1) * (guarded ? this.t.shield.forceScale : 1) * thrown);
      if (!mine && this.knocked[j]) {
        this.knocked[j].speed += len(r.push) * (guarded ? this.t.shield.forceScale : 1) * thrown;
        this.knocked[j].by = by;
      }
      v.onGround = false;
      if (j === this.localIndex && localHealthAfter !== undefined) v.hp = localHealthAfter;
      else if (!this.level.infiniteHp && !this.level.invincible) v.hp -= r.damage * (mine && self ? self.damage : 1) *
        (guarded ? (v.shielding ? this.t.shield.aimedBlastScale : this.t.shield.hipBlastScale) : 1);
      if (!mine) {
        v.lastHitBy = by; // whoever set it off gets the knockout (and a later fall in the water)
        v.lastHitAt = this.time;
        v.lastHitWeapon = weapon;
      }
      if (v.hp <= 0) {
        this.knockOut(v);
        if (!mine && by >= 0) {
          this.kos[by]++;
          ev.push({ type: "pvpDown", by, target: j, how: "blast", weapon, environment: skip >= 0 ? copy(at) : undefined });
        } else {
          ev.push({ type: "environmentDown", target: j, how: "blast", at: copy(at) });
          if (mine) ev.push({ type: "selfDown", target: j, cause: "explosion" });
        }
      }
    });
    this.dummies.forEach((d, k) => {
      if (d.down > 0) return;
      const r = blast(at, vec(d.pos.x, d.pos.y + mid, d.pos.z), spec);
      if (r.damage > 0) this.hitDummy(k, normalize(r.push), r.damage, len(r.push), copy(d.pos), ev);
    });
    this.yard.hitBlast(at, spec.radius, spec.damage, by);
    this.explosives.forEach((other, k) => {
      if (k === skip || other.wreckT > 0) return;
      const r = blast(at, centerOf(other, this.arena), spec);
      if (r.damage > 0) this.damageExplosive(k, r.damage, ev, by, weapon); // a chain reaction
    });
  }

  /** Where blastAt writes its events (the step's event list). */
  private blastEvents: YeetEvent[] = [];

  // ---- projectiles: rockets and grenades ----------------------------------------------
  /** Fires a projectile from `from` along `dir` (unit), owned by the current player. */
  private launch(kind: Projectile["kind"], from: Vec3, dir: Vec3, speed: number, up = 0, cooked?: number, target?: number): void {
    const projectile: Projectile = { kind, pos: copy(from), vel: vec(dir.x * speed, dir.y * speed + up, dir.z * speed),
      owner: this.cur, weapon: this.player.weapon, cooked, age: 0 };
    if (kind === "rocket" && target !== undefined && target !== this.cur) {
      const flyer = this.players[target];
      if (flyer?.weapon === "copter" && flyer.dead === 0 && flyer.sharkT === 0 && !flyer.onGround) {
        const distance = Math.hypot(flyer.pos.x - from.x, flyer.pos.y - from.y, flyer.pos.z - from.z);
        projectile.target = target;
        projectile.copterHuntLife = Math.max(this.t.projectile.rocket.life, distance / speed + 1);
      }
    }
    this.projectiles.push(projectile);
  }

  /** Moves rockets (straight) and grenades (falling, bouncing); a hit, a body or the fuse sets them off. */
  private stepProjectiles(dt: number, ev: YeetEvent[]): void {
    this.blastEvents = ev;
    const t = this.t;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      const spec = t.projectile[p.kind];
      let boom: Vec3 | null = null;
      if (p.kind === "rocket") {
        if (p.weapon === "rocket") this.steerRocket(p, dt);
        const speed = len(p.vel);
        const dir = normalize(copy(p.vel));
        const reach = speed * dt + spec.radius;
        // rayArena answers its max when nothing is in the way: ask a little past the reach
        const wall = rayArena(this.arena, p.pos, dir, reach + 1);
        const body = this.bodyAlong(p.pos, dir, reach, p.owner, p.age);
        const hit = Math.min(wall, body);
        if (hit <= reach) boom = addScaled(copy(p.pos), dir, Math.max(0, hit - 0.05));
        else addScaled(p.pos, p.vel, dt);
        if (!boom && p.age >= (p.copterHuntLife ?? t.projectile.rocket.life)) boom = copy(p.pos);
      } else {
        const g = t.projectile.grenade;
        p.vel.y -= t.gravity * g.gravity * dt;
        const before = copy(p.vel);
        const res = moveBody(this.arena, p.pos, p.vel, dt, g.radius, g.radius * 2);
        // bounce: what the collision stopped comes back, weaker
        if (res.onGround && before.y < -1) {
          p.vel.y = -before.y * g.bounce;
          p.vel.x *= 0.7;
          p.vel.z *= 0.7;
          ev.push({ type: "bounce", at: copy(p.pos) });
        } else if (res.onGround) {
          p.vel.x *= Math.exp(-4 * dt); // rolling to a stop
          p.vel.z *= Math.exp(-4 * dt);
        }
        if (res.wallNormal && res.wallNormal.y === 0) {
          if (res.wallNormal.x !== 0) p.vel.x = -before.x * g.bounce;
          if (res.wallNormal.z !== 0) p.vel.z = -before.z * g.bounce;
        }
        const mid = vec(p.pos.x, p.pos.y + g.radius, p.pos.z);
        if (p.age + (p.cooked ?? 0) >= g.fuse || this.bodyNear(mid, g.radius, p.owner, p.age)) boom = mid;
      }
      if (!boom) continue;
      this.projectiles.splice(i, 1);
      ev.push({ type: "blast", kind: p.kind, at: boom, radius: spec.blast.radius, p: p.owner } as YeetEvent);
      this.blastAt(boom, spec.blast, p.owner, spec.self, -1, undefined, p.weapon ?? p.kind, p.kind === "grenade");
    }
  }

  /** Turns a Rocket Launcher rocket toward a player who is high in the air (TUNING.projectile.rocket.homing). */
  private steerRocket(p: Projectile, dt: number): void {
    const h = this.t.projectile.rocket.homing;
    const speed = len(p.vel);
    if (speed === 0) return;
    const dir = normalize(copy(p.vel));
    const down = vec(0, -1, 0);
    const chest = (v: PlayerState) => vec(v.pos.x, v.pos.y + this.t.player.height / 2, v.pos.z);
    const high = (j: number) => {
      const v = this.players[j];
      return !!v && j !== p.owner && v.dead === 0 && v.sharkT === 0 && !v.onGround &&
        rayArena(this.arena, vec(v.pos.x, v.pos.y + 0.05, v.pos.z), down, h.minHeight + 1) >= h.minHeight;
    };
    if (p.target !== undefined) {
      const target = this.players[p.target];
      const tracksCopter = p.copterHuntLife !== undefined && target?.weapon === "copter" &&
        !target.onGround && target.dead === 0 && target.sharkT === 0;
      if (!tracksCopter && !high(p.target)) p.target = undefined;
    }
    if (p.target === undefined) {
      let best = Math.cos(h.cone);
      this.players.forEach((v, j) => {
        if (!high(j)) return;
        const at = chest(v), to = vec(at.x - p.pos.x, at.y - p.pos.y, at.z - p.pos.z), dist = len(to);
        if (dist === 0 || dist > h.range) return;
        const n = normalize(to), facing = n.x * dir.x + n.y * dir.y + n.z * dir.z;
        if (facing < best || rayArena(this.arena, p.pos, n, dist + 1) < dist) return;
        best = facing;
        p.target = j;
      });
      if (p.target === undefined) return;
    }
    const at = chest(this.players[p.target]);
    const want = normalize(vec(at.x - p.pos.x, at.y - p.pos.y, at.z - p.pos.z));
    const angle = Math.acos(Math.max(-1, Math.min(1, want.x * dir.x + want.y * dir.y + want.z * dir.z)));
    const k = angle > 1e-6 ? Math.min(1, (h.turn * dt) / angle) : 1;
    const turned = normalize(vec(dir.x + (want.x - dir.x) * k, dir.y + (want.y - dir.y) * k, dir.z + (want.z - dir.z) * k));
    p.vel = vec(turned.x * speed, turned.y * speed, turned.z * speed);
  }

  /** Distance along a ray to the first standing body (players, dummies), or Infinity. The owner is skipped early on. */
  private bodyAlong(from: Vec3, dir: Vec3, max: number, owner: number, age: number): number {
    const t = this.t;
    const hw = t.player.halfWidth;
    let best = Infinity;
    const test = (pos: Vec3) => {
      const d = rayBox(from, dir, vec(pos.x - hw, pos.y, pos.z - hw), vec(pos.x + hw, pos.y + t.player.height, pos.z + hw));
      if (d < best && d <= max) best = d;
    };
    this.players.forEach((p, j) => {
      if (p.dead === 0 && !(j === owner && age < 0.25)) test(p.pos);
    });
    this.dummies.forEach((d) => d.down === 0 && test(d.pos));
    return best;
  }

  /** True if the point is within `r` m of a standing body's box (not the owner early on): a grenade touching someone. */
  private bodyNear(at: Vec3, r: number, owner: number, age: number): boolean {
    const hw = this.t.player.halfWidth + r;
    const h = this.t.player.height;
    const near = (pos: Vec3) => Math.abs(at.x - pos.x) <= hw && Math.abs(at.z - pos.z) <= hw && at.y >= pos.y - r && at.y <= pos.y + h + r;
    return this.players.some((p, j) => p.dead === 0 && !(j === owner && age < 0.4) && near(p.pos)) ||
      this.dummies.some((d) => d.down === 0 && near(d.pos));
  }

  /**
   * Who gets the knockout when the current player dies to a bonk or the water: the last player to hit them, if that
   * was within `window` s and they have not launched themselves since. Not whoever did the most damage.
   */
  private creditFor(pl: PlayerState, window: number): number {
    if (pl.lastHitBy < 0 || pl.lastHitBy === this.cur || this.time - pl.lastHitAt > window) return -1;
    if ((pl.selfLaunchAt ?? -Infinity) > pl.lastHitAt) return -1;
    return pl.lastHitBy;
  }

  /** A wall bonk hurts, more the harder you hit; a bonk knockout goes to whoever launched you lately (TUNING.bonk). */
  private bonkDamage(pl: PlayerState, impact: number, ev: YeetEvent[]): void {
    const b = this.t.bonk;
    if (this.level.invincible || pl.dead > 0 || pl.sharkT > 0) return;
    const damage = Math.min(b.damageMax, b.damage + b.damagePerSpeed * Math.max(0, impact - b.speed));
    if (this.level.infiniteHp) { this.ringOutScale(pl, damage); return; }
    pl.hp -= damage;
    if (pl.hp > 0) return;
    const by = this.creditFor(pl, this.t.bonk.credit);
    this.knockOut(pl);
    if (by >= 0) { this.kos[by]++; ev.push({ type: "pvpDown", by, target: this.cur, how: "bonk", weapon: pl.lastHitWeapon }); }
    else ev.push({ type: "environmentDown", target: this.cur, how: "bonk", at: copy(pl.pos) });
  }

  /** Feet below the surface while alive: paddling (swim) instead of running and jumping. */
  private swimming(pl: PlayerState): boolean {
    const w = this.level.water;
    return !!w && pl.dead === 0 && pl.pos.y < w.y - 0.05;
  }

  /**
   * Paddling: WASD steers toward a slow swim speed, water drag bleeds anything faster (a recoil launch still carries
   * you), and there is no jump: the way out is a gun's kick (BAMF69, 2026-11-27).
   */
  private swim(input: YeetInput, dt: number): void {
    const s = this.t.swim, pl = this.player;
    const fx = -Math.sin(pl.yaw), fz = -Math.cos(pl.yaw);
    let wx = fx * input.moveZ + -fz * input.moveX, wz = fz * input.moveZ + fx * input.moveX;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const drag = Math.exp(-s.drag * dt);
    if (lenXZ(pl.vel) > s.speed) { pl.vel.x *= drag; pl.vel.z *= drag; }
    if (pl.vel.y < 0) pl.vel.y *= drag;
    const dx = wx * s.speed - pl.vel.x, dz = wz * s.speed - pl.vel.z, dl = Math.hypot(dx, dz);
    if (lenXZ(pl.vel) <= s.speed + 0.01 && dl > 1e-6) {
      const k = Math.min(1, (s.accel * dt) / dl);
      pl.vel.x += dx * k; pl.vel.z += dz * k;
    }
  }

  /**
   * The water: you float with your head out and can swim or recoil back out, but the shark eats you once you have
   * been in for TUNING.shark.approach s (a knockout, credited to whoever hit you lately). Standing on land again
   * resets the count; a hop out over the water does not. The knocked-out are held under until they respawn.
   */
  private waterPlayer(pl: PlayerState, dt: number, ev: YeetEvent[]): void {
    const w = this.level.water;
    if (!w) return;
    if (pl.dead > 0) {
      if (pl.pos.y < w.y) { pl.pos.y = w.y - this.t.water.sink; pl.vel = vec(); }
      return;
    }
    if (pl.pos.y >= w.y) {
      if (pl.onGround) pl.swimT = 0;
      return;
    }
    if (pl.swimT === 0) {
      pl.sharkBy = this.creditFor(pl, this.t.water.credit);
      ev.push({ type: "sharkApproach", at: vec(pl.pos.x, w.y, pl.pos.z) });
    }
    pl.swimT += dt;
    pl.grenadeRecovery = false;
    pl.sniperBackFall = false;
    pl.tumbling = 0;
    pl.getUp = 0;
    pl.getUpId = -1;
    const floatAt = w.y - this.t.swim.float;
    if (pl.pos.y < floatAt) { pl.pos.y = floatAt; if (pl.vel.y < 0) pl.vel.y = 0; }
    if (pl.swimT < this.t.shark.approach) return;
    const by = pl.sharkBy;
    pl.swimT = 0;
    ev.push({ type: "eaten", who: "player", by, at: copy(pl.pos) });
    const at = vec(pl.pos.x, w.y, pl.pos.z);
    this.knockOut(pl); pl.swallowed = true;
    pl.pos.y = w.y - this.t.water.sink; pl.vel = vec();
    if (by >= 0) { this.kos[by]++; ev.push({ type: "pvpDown", by, target: this.cur, how: "shark", weapon: pl.lastHitWeapon, environment: at }); }
    else ev.push({ type: "environmentDown", target: this.cur, how: "shark", at });
  }

  private waterDummy(d: DummyState, i: number, ev: YeetEvent[]): void {
    const w = this.level.water;
    if (!w || d.pos.y >= w.y) return;
    if (d.down === 0) {
      d.down = this.level.dummyRespawn;
      d.hp = 0;
      d.aiming = 0;
      ev.push({ type: "eaten", who: i, by: -1, at: vec(d.pos.x, w.y, d.pos.z) });
    }
    d.pos.y = w.y - this.t.water.sink;
    d.vel = vec();
  }

  // ---- targets: dummies and (in a duel) the other players ------------------------------
  /** Calls fn for every standing target the current player could hit: dummies, then the other live players. */
  private eachTarget(fn: (code: number, pos: Vec3) => void): void {
    this.dummies.forEach((d, i) => {
      if (d.down === 0) fn(i, d.pos);
    });
    this.players.forEach((p, j) => {
      if (j !== this.cur && p.dead === 0) fn(PLAYER_CODE + j, p.pos);
    });
  }

  private bodyOf(code: number): { pos: Vec3; vel: Vec3; alive: boolean } | null {
    if (code >= PLAYER_CODE) {
      const p = this.players[code - PLAYER_CODE];
      return p ? { pos: p.pos, vel: p.vel, alive: p.dead === 0 } : null;
    }
    const d = this.dummies[code];
    return d ? { pos: d.pos, vel: d.vel, alive: d.down === 0 } : null;
  }

  private placeBody(code: number, pos: Vec3, vel: Vec3): void {
    if (code >= PLAYER_CODE) {
      const p = this.players[code - PLAYER_CODE];
      p.pos = pos;
      p.vel = vel;
      p.stun = Math.max(p.stun, 0.2); // hooked: helpless
      p.onGround = false;
      return;
    }
    const d = this.dummies[code];
    d.pos = pos;
    d.vel = vel;
    d.stun = Math.max(d.stun, 0.2);
    d.aiming = 0;
  }

  /** Set around a hit that is a named move (the YEETREAP), for the kill feed. */
  private hitHow: string | null = null;

  /** Damage and knock a target (a dummy, or another player in a duel). lift adds upward speed after the knock. */
  private hitTarget(code: number, dir: Vec3, damage: number, knockback: number, at: Vec3, ev: YeetEvent[], lift = 0, bullet = false, machinery = false, headshot = false): void {
    if (code < PLAYER_CODE) {
      this.hitDummy(code, dir, damage, knockback, at, ev, headshot);
      this.dummies[code].vel.y += lift;
      return;
    }
    const j = code - PLAYER_CODE;
    const v = this.players[j];
    if (!v || v.dead > 0 || v.sharkT > 0) return;
    let upward = this.t.dummy.lift * Math.min(1, knockback / 4);
    const blocked = bullet && this.guarded(v, dir);
    if (blocked) { damage = 0; knockback *= this.t.shield.forceScale; lift *= this.t.shield.forceScale; upward *= this.t.shield.forceScale; }
    v.lastHitBy = machinery && j === this.cur ? -1 : this.cur;
    v.lastHitWeapon = machinery ? undefined : this.players[this.cur].weapon;
    v.lastHitAt = this.time;
    const thrown = this.ringOutScale(v, damage);
    addScaled(v.vel, dir, knockback * thrown);
    v.vel.y += (upward + lift) * thrown;
    if (j !== this.cur && this.knocked[j]) {
      this.knocked[j].speed += Math.hypot(knockback * thrown, (upward + lift) * thrown);
      this.knocked[j].by = this.cur;
    }
    v.onGround = false;
    if (!this.level.infiniteHp && !this.level.invincible) v.hp -= damage;
    ev.push({ type: "pvpHit", by: this.cur, target: j, damage, at, ...(headshot && damage > 0 ? { headshot: true } as const : {}),
      ...(blocked ? { blocked: true } as const : {}) });
    if (v.hp <= 0) {
      this.knockOut(v);
      if (machinery && j === this.cur) {
        ev.push({ type: "selfDown", target: j, cause: "bonk" });
        return;
      }
      this.kos[this.cur]++;
      ev.push({ type: "pvpDown", by: this.cur, target: j, how: machinery ? "bonk" : this.hitHow ?? v.lastHitWeapon, weapon: v.lastHitWeapon, ...(headshot ? { headshot: true } as const : {}) });
    }
  }

  /** A player at 0 hp: knocked out, flying off in a tumble the third-person camera can watch, respawn later. */
  /**
   * Ring Out: adds the hit's damage to the target's percentage and returns how much harder it throws them
   * (1 elsewhere, where damage comes off hp as usual).
   */
  private ringOutScale(v: PlayerState, damage: number): number {
    if (!this.level.infiniteHp) return 1;
    v.damage += Math.max(0, damage);
    return 1 + v.damage * this.t.ringOut.perDamage;
  }

  private knockOut(v: PlayerState): void {
    v.hp = 0;
    v.damage = 0;
    v.healing = 0; v.shielding = false; v.touchGuard = false;
    v.slamAir = v.slamLand = false;
    v.dead = this.t.player.respawnAuto; // counts down; SPAWN works once respawnUnlock has passed
    v.crashing = false;
    v.koRoll = undefined;
    v.tumbling = this.t.player.respawnDelay;
    v.tumbleAge = 1e-6;
    v.bashDown = 0;
    v.bash = undefined;
    v.tumbleRoll = this.t.tumble.roll;
    v.vel.y += 5;
  }

  private guarded(v: PlayerState, incoming: Vec3): boolean {
    const forward = aimDir(v.yaw, 0);
    return v.weapon === "shield" && v.dead === 0 && v.sharkT === 0 && v.healing === 0 &&
      forward.x * incoming.x + forward.z * incoming.z < this.t.shield.frontalDot;
  }

  // ---- player ----------------------------------------------------------------
  private stepPlayer(input: YeetInput, dt: number, ev: YeetEvent[]): void {
    const t = this.t;
    const pl = this.player;
    if (input.touch && pl.weapon === "shield" && pl.touchGuard) input = { ...input, aiming: true };
    pl.shielding = pl.weapon === "shield" && input.aiming && !this.helpless && pl.healing === 0;
    if (pl.grenadeCook !== undefined && (this.helpless || pl.healing > 0)) this.dropCookedGrenade(ev);
    if (pl.sharkT > 0) {
      pl.sharkT = Math.max(0, pl.sharkT - dt); pl.vel = vec();
      if (pl.sharkT === 0) {
        const by = pl.sharkBy;
        ev.push({ type: "eaten", who: "player", by, at: copy(pl.pos) });
        this.knockOut(pl); pl.swallowed = true;
        if (by >= 0) { this.kos[by]++; ev.push({ type: "pvpDown", by, target: this.cur, how: "shark", weapon: pl.lastHitWeapon }); }
      }
      return;
    }
    if (input.reset && pl.dead === 0) {
      this.respawnPlayer(false);
      ev.push({ type: "playerRespawn" });
      return;
    }
    if (pl.dead > 0) {
      const manual = this.level.manualRespawn;
      pl.dead = manual ? Math.max(dt, pl.dead - dt) : pl.dead - dt;
      if (pl.dead <= 0 || (input.spawn && (manual || canSpawn(pl, t)))) {
        this.respawnPlayer(true);
        ev.push({ type: "playerRespawn" });
        return;
      }
    }
    if (pl.bashDown) pl.bashDown = Math.max(0, pl.bashDown - dt);
    if (pl.stun > 0) pl.stun = Math.max(0, pl.stun - dt);
    if (pl.tumbling > 0) {
      pl.tumbling = Math.max(0, pl.tumbling - dt);
      pl.tumbleAge += dt;
      pl.tumbleRoll *= Math.exp(-0.8 * dt);
    }
    if (pl.getUp > 0) {
      pl.getUp = Math.max(0, pl.getUp - dt);
      if (pl.getUp === 0) { pl.getUpId = -1; pl.grenadeRecovery = false; pl.getUpLength = undefined; pl.shortGetUp = false; pl.sniperBackFall = false; ev.push({ type: "recover" }); }
    }
    const control = !this.helpless;

    if (control && !pl.slamAir && !pl.slamLand && pl.grenadeCook === undefined && input.select >= 0 && input.select < t.weaponOrder.length && !pl.crashing) {
      const w = INPUT_WEAPONS[input.select];
      if (w !== pl.weapon && pl.owned.includes(w)) {
        pl.weapon = w;
        pl.touchGuard = false;
        pl.reloading = 0; // switching guns drops a reload in progress
        this.endHolds(ev);
        pl.cooldown = Math.max(pl.cooldown, 0.1);
        ev.push({ type: "switch", weapon: w });
      }
    }

    this.updateHealing(pl.grenadeCook === undefined ? input : { ...input, heal: false }, dt, ev);
    pl.shielding = pl.weapon === "shield" && input.aiming && !this.helpless && pl.healing === 0;
    if (pl.onGround) pl.copterGroundY = pl.pos.y;
    const speedBefore = lenXZ(pl.vel);
    if (pl.heroLand > 0) pl.heroLand = Math.max(0, pl.heroLand - dt);
    if (pl.heroLand === 0) pl.slamLand = false;
    // a hero landing: no moving, sprinting or jumping until you are back up (shooting and slashing still work)
    const legs = control && pl.heroLand === 0 ? input : NO_INPUT;
    this.updateSprint(legs, dt);
    if (this.rolling(pl)) this.rollAway(pl, dt); else if (this.swimming(pl)) this.swim(legs, dt); else this.runAndJump(legs, dt);
    const combat = control && pl.healing === 0 ? input : NO_INPUT;
    const weaponBeforeFire = pl.weapon;
    this.fireWeapons(combat, speedBefore, dt, ev);
    // A grenade can raise the shield. Its gesture is consumed by the throw.
    this.melee(weaponBeforeFire !== pl.weapon ? { ...combat, guardShake: false } : combat, speedBefore, dt, ev);
    if (!control || pl.weapon !== "shield" || pl.healing > 0) pl.bash = undefined;
    const bashFrom = pl.bash ? copy(pl.pos) : undefined;
    if (pl.bash) {
      const { direction, entrySpeed } = pl.bash;
      const along = pl.vel.x * direction.x + pl.vel.z * direction.z;
      const boost = Math.max(0, Math.max(t.shield.bash.lunge, entrySpeed) - along);
      addScaled(pl.vel, direction, boost);
    }

    // recoil twist: the camera and body turn, then settle
    pl.yaw += pl.spin * dt;
    pl.spin *= Math.exp(-t.player.spinDamping * dt);
    if (Math.abs(pl.spin) < 0.01) pl.spin = 0;
    if (pl.koRoll) { pl.yaw = pl.koRoll.yaw; pl.spin = 0; } // looking around does not steer a body

    pl.vel.y -= t.gravity * dt;
    this.smashDoors(pl.pos, pl.vel, dt, ev, this.cur);
    const res = moveBody(this.arena, pl.pos, pl.vel, dt, t.player.halfWidth, t.player.height);
    if (res.onGround && !pl.onGround && res.landSpeed > 4) ev.push({ type: "land", speed: res.landSpeed });
    if (res.onGround && pl.slamAir) {
      pl.slamAir = false;
      const speed = Math.hypot(pl.vel.x, res.landSpeed, pl.vel.z);
      if (speed >= t.shield.slam.minSpeed) {
        pl.slamLand = true;
        pl.heroLand = t.reaper.heroLanding.time;
        pl.vel.x *= .2; pl.vel.z *= .2;
        ev.push({ type: "yeetSlam", speed });
        this.eachTarget((code, pos) => {
          const offset = vec(pos.x - pl.pos.x, pos.y - pl.pos.y, pos.z - pl.pos.z);
          if (len(offset) <= t.shield.slam.radius) {
            this.hitTarget(code, normalize(offset), speed * t.shield.slam.damagePerSpeed, 8, copy(pos), ev, 3);
          }
        });
      }
    }
    if (res.onGround && !pl.onGround && pl.backflipAir) {
      pl.backflipAir = false;
      pl.heroLand = t.reaper.heroLanding.time;
      pl.vel.x *= 0.2; // the knee takes the landing
      pl.vel.z *= 0.2;
      ev.push({ type: "heroLanding" });
    }
    pl.onGround = res.onGround;

    // Coliseum's open sky keeps vertical launches, with an invisible continuation of its outer wall.
    const boundary = this.level.playerBoundaryRadius;
    const radius = boundary === undefined ? 0 : Math.hypot(pl.pos.x, pl.pos.z);
    if (boundary !== undefined && radius > boundary - t.player.halfWidth) {
      const nx = pl.pos.x / radius, nz = pl.pos.z / radius;
      pl.pos.x = nx * (boundary - t.player.halfWidth);
      pl.pos.z = nz * (boundary - t.player.halfWidth);
      const outward = pl.vel.x * nx + pl.vel.z * nz;
      if (outward > 0 && pl.koRoll) this.stopRoll(pl, -nx, -nz);
      else if (outward > 0) {
        pl.vel.x -= outward * (1 + t.bonk.bounce) * nx;
        pl.vel.z -= outward * (1 + t.bonk.bounce) * nz;
        if (outward >= t.bonk.speed) {
          pl.stun = Math.max(pl.stun, t.bonk.stun);
          ev.push({ type: "bonk", who: "player", at: copy(pl.pos), speed: outward });
        }
      }
    }

    if (res.wallImpact >= t.bonk.speed && res.wallNormal && res.wallNormal.y === 0) { // walls bonk; a ceiling just stops you
      pl.stun = Math.max(pl.stun, t.bonk.stun);
      addScaled(pl.vel, res.wallNormal, res.wallImpact * t.bonk.bounce);
      ev.push({ type: "bonk", who: "player", at: copy(pl.pos), speed: res.wallImpact });
      // A shield takes a wall hit on its face (front or glancing side, or any hit mid-bash lunge): the bonk still stuns, but costs no hp.
      const n = res.wallNormal, f = aimDir(pl.yaw, 0);
      const padded = pl.weapon === "shield" && (pl.bash !== undefined || f.x * n.x + f.z * n.z < t.shield.bonkGuardDot);
      if (!padded) this.bonkDamage(pl, res.wallImpact, ev);
    }
    // anything solid ends the roll: no sliding along a wall it met at an angle
    if (pl.koRoll && !pl.koRoll.stopped && res.wallImpact > 0 && res.wallNormal?.y === 0) this.stopRoll(pl, res.wallNormal.x, res.wallNormal.z);
    if (bashFrom) this.sweepShieldBash(bashFrom, dt, res.wallImpact > 0, ev);

    if (pl.crashing && pl.onGround) this.crashLand(ev);

    // a tumble ends once its time is up and you have landed: you lie where you fell and get up (a get-up picked
    // here, operatorMoves.ts), then "recover"; one that goes on too long in the air recovers straight away
    if (pl.tumbleAge > 0 && pl.dead === 0 && ((pl.tumbling === 0 && pl.onGround) || (!pl.grenadeRecovery && !pl.sniperBackFall && pl.tumbleAge >= t.tumble.maxDuration))) {
      const landed = pl.tumbling === 0 && pl.onGround;
      pl.tumbling = 0;
      pl.tumbleAge = 0;
      pl.tumbleRoll = 0;
      const lying = pl.grenadeRecovery ? "front" : pl.sniperBackFall ? "back" : null;
      const matching = lying ? GET_UPS.findIndex(g => g.from === lying && g.weight > 0) : -1;
      const id = landed && t.tumble.getUp
        ? (matching >= 0 ? matching : pickGetUp(Math.round(this.time * 1000) * 31 + this.cur * 7919 + this.seed, pl.tumbleCause ?? "self")) : -1;
      if (id >= 0) {
        pl.getUpId = id;
        pl.getUpLength = pl.shortGetUp ? .55 : undefined;
        pl.getUp = (pl.getUpLength ?? getUpSeconds(id)) + (pl.grenadeRecovery ? t.projectile.grenade.handBlast.extraGetUp : 0);
        pl.vel.x *= 0.3; // the body hits the ground and stops
        pl.vel.z *= 0.3;
        ev.push({ type: "getUp", id });
      } else {
        pl.grenadeRecovery = false;
        pl.sniperBackFall = false;
        ev.push({ type: "recover" });
      }
    }

    const speed = len(pl.vel);
    if (!pl.yeeted && speed >= t.yeetSpeed) {
      pl.yeeted = true;
      ev.push({ type: "yeet", speed });
    } else if (pl.yeeted && speed < t.yeetSpeed * 0.5) {
      pl.yeeted = false;
    }

    if (pl.dead === 0) this.checkPickups(ev);
    this.waterPlayer(pl, dt, ev);

    if (pl.pos.y < -30) {
      this.respawnPlayer(false);
      ev.push({ type: "playerRespawn" });
    }
  }

  /** Shift + moving forward on the ground: sprint while stamina lasts; it refills after a short rest. */
  private updateSprint(input: YeetInput, dt: number): void {
    const s = this.t.sprint;
    const pl = this.player;
    pl.sprinting = input.sprint && input.moveZ > 0.1 && pl.onGround && !pl.winded && pl.stamina > 0;
    if (pl.sprinting) {
      pl.stamina = Math.max(0, pl.stamina - dt);
      pl.sprintRest = 0;
      if (pl.stamina === 0) pl.winded = true;
    } else {
      pl.sprintRest += dt;
      if (pl.sprintRest >= s.regenDelay) pl.stamina = Math.min(s.stamina, pl.stamina + s.regen * dt);
      if (pl.winded && pl.stamina >= s.stamina * s.winded) pl.winded = false;
    }
  }

  /** A knocked out body on the ground, on levels where you do not get up where you fell (the Tutorial's do). */
  private rolling(pl: PlayerState): boolean {
    return pl.dead > 0 && pl.onGround && !this.level.reviveInPlace;
  }

  /** Rolls a knocked out body away, settling from the speed it landed with to the rolling speed. */
  private rollAway(pl: PlayerState, dt: number): void {
    const { speed, accel } = this.t.player.koRoll;
    pl.koRoll ??= { dir: pl.vel.x * -Math.sin(pl.yaw) + pl.vel.z * -Math.cos(pl.yaw) > 1 ? 1 : -1, yaw: pl.yaw };
    const along = pl.koRoll.stopped ? 0 : pl.koRoll.dir * speed;
    const dx = -Math.sin(pl.koRoll.yaw) * along - pl.vel.x, dz = -Math.cos(pl.koRoll.yaw) * along - pl.vel.z, d = Math.hypot(dx, dz);
    const k = d > 0 ? Math.min(1, (accel * dt) / d) : 0;
    pl.vel.x += dx * k;
    pl.vel.z += dz * k;
  }

  /** Ends the roll with a small bounce along the wall's normal; rollAway brakes it. */
  private stopRoll(pl: PlayerState, nx: number, nz: number): void {
    const { accel, rebound } = this.t.player.koRoll, v = Math.sqrt(2 * accel * rebound);
    if (pl.koRoll) pl.koRoll = { ...pl.koRoll, stopped: true };
    pl.vel.x = nx * v; pl.vel.z = nz * v;
  }

  private runAndJump(input: YeetInput, dt: number): void {
    const t = this.t.player;
    const pl = this.player;
    const runSpeed = pl.sprinting ? this.t.sprint.speed : t.runSpeed;
    // WASD relative to where the player faces (yaw only)
    const fx = -Math.sin(pl.yaw);
    const fz = -Math.cos(pl.yaw);
    let wx = fx * input.moveZ + -fz * input.moveX;
    let wz = fz * input.moveZ + fx * input.moveX;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }
    const h = lenXZ(pl.vel);
    if (pl.onGround) {
      if (h > runSpeed + 0.01) {
        // sliding from a launch: bleed speed, steer a little
        const drop = Math.min(h - runSpeed, t.groundFriction * this.t.step);
        const k = (h - drop) / h;
        pl.vel.x *= k;
        pl.vel.z *= k;
        this.airSteer(wx, wz, t.airAccel * 2, dt);
      } else {
        const tx = wx * runSpeed;
        const tz = wz * runSpeed;
        const dx = tx - pl.vel.x;
        const dz = tz - pl.vel.z;
        const dl = Math.hypot(dx, dz);
        const maxStep = t.groundAccel * dt;
        if (dl <= maxStep) {
          pl.vel.x = tx;
          pl.vel.z = tz;
        } else {
          pl.vel.x += (dx / dl) * maxStep;
          pl.vel.z += (dz / dl) * maxStep;
        }
      }
      if (input.jump) {
        pl.vel.y = Math.max(pl.vel.y, t.jumpSpeed);
        pl.onGround = false;
      }
    } else {
      this.airSteer(wx, wz, t.airAccel, dt);
      if (pl.slamAir && input.moveZ > 0) {
        const forward = wx * fx + wz * fz;
        const multiplier = this.t.shield.slam.forwardControl;
        const available = t.runSpeed * multiplier - (pl.vel.x * fx + pl.vel.z * fz);
        const extra = Math.max(0, Math.min(available, t.airAccel * dt * forward * (multiplier - 1)));
        pl.vel.x += fx * extra;
        pl.vel.z += fz * extra;
      }
      const k = Math.exp(-t.airDrag * dt);
      pl.vel.x *= k;
      pl.vel.z *= k;
      if (pl.vel.y > 0) pl.vel.y *= k;
    }
  }

  /** Quake-style air control: add speed along the wish direction only up to run speed along it. */
  private airSteer(wx: number, wz: number, accel: number, dt: number): void {
    if (wx === 0 && wz === 0) return;
    const pl = this.player;
    const along = pl.vel.x * wx + pl.vel.z * wz;
    const add = Math.min(this.t.player.runSpeed - along, accel * dt);
    if (add <= 0) return;
    pl.vel.x += wx * add;
    pl.vel.z += wz * add;
  }

  private fireWeapons(input: YeetInput, speedBefore: number, dt: number, ev: YeetEvent[]): void {
    const t = this.t;
    const pl = this.player;
    const w = this.weaponTuning;
    const gun = pl.weapon === "shield" ? "pistol" : pl.weapon;
    pl.cooldown = Math.max(0, pl.cooldown - dt);
    if (pl.healing > 0) return;
    const touchBash = input.touch && input.guardShake;
    if (pl.weapon === "shield" && (input.aiming || input.slash || touchBash)) return;
    if (pl.weapon === "axe" && input.slashHeld && input.firePressed) input = { ...input, firePressed: false }; // the grenade slash (melee)
    // reloading: count down, then a full magazine (reserve ammo is infinite for now)
    if (pl.reloading > 0) {
      pl.reloading = Math.max(0, pl.reloading - dt);
      if (pl.reloading === 0) {
        pl.mag[gun] = w.mag;
        ev.push({ type: "reloaded", weapon: gun });
      }
    } else if (gun !== "axe" && pl.grenadeCook === undefined && input.reload && pl.mag[gun] < w.mag && !pl.crashing) {
      this.startReload(ev);
    }
    const loaded = pl.reloading === 0 && pl.mag[gun] > 0;

    const copterFiring = pl.weapon === "copter" && input.fireHeld && !pl.crashing && !pl.overheated && loaded;
    if (copterFiring) {
      // continuous push opposite the aim: aim at the floor to lift, tilt to drift (wobbly by design)
      addScaled(pl.vel, aimDir(pl.yaw, pl.pitch), -t.copter.thrust * dt);
      const k = Math.exp(-t.copter.drag * dt);
      pl.vel.x *= k;
      pl.vel.y *= k;
      pl.vel.z *= k;
      // it fights you: turns you right and makes the aim wander (smooth, deterministic noise)
      const b = t.aim.braced;
      const tr = input.touch ? t.touch.recoil : null; // a thumb cannot fight it like a mouse hand
      pl.spin -= t.copter.torque * (input.aiming ? b.copterTurn : 1) * (tr ? tr.copterTurn : 1) * dt;
      const n = this.time;
      const wob = t.copter.wobble * (input.aiming ? b.copterWobble : 1) * (tr ? tr.wobble : 1) * (pl.onGround ? 1 : t.copter.airWobble) * dt;
      this.look(Math.cos(n * 5.7 + 1) * wob, (Math.sin(n * 7.3) + Math.sin(n * 12.1) * 0.5) * wob, this.cur);
      pl.heat += t.copter.heatPerSecond * dt;
      if (pl.heat >= t.copter.heatMax) {
        pl.heat = t.copter.heatMax;
        pl.crashing = true;
        pl.overheated = true;
        ev.push({ type: "overheat" });
      }
    } else if (!pl.crashing) {
      pl.heat = Math.max(0, pl.heat - t.copter.coolPerSecond * dt);
      if (pl.overheated && pl.heat === 0) pl.overheated = false;
    }
    if (pl.crashing) pl.spin = -t.copter.crashSpin;

    const grenadeShield = gun === "grenade" && input.touch && input.guardShake && pl.owned.includes("shield");
    if (!grenadeShield && pl.grenadeCook !== undefined && input.fireHeld) {
      pl.grenadeCook += dt;
      if (pl.grenadeCook + 1e-9 >= t.projectile.grenade.fuse) {
        this.burstCookedGrenade(ev);
      }
      return;
    } else if (!grenadeShield && pl.grenadeCook === undefined && gun === "grenade" && loaded && pl.cooldown === 0 && input.firePressed && input.fireHeld) {
      pl.grenadeCook = 0;
      ev.push({ type: "grenadePrimed" });
      return;
    }

    const wants = grenadeShield || pl.grenadeCook !== undefined || (w.auto ? input.fireHeld : input.firePressed);
    if (!wants || pl.cooldown > 0) return;
    if (!loaded) {
      // pulling the trigger on an empty gun: click, and start reloading
      if (pl.reloading === 0 && !pl.crashing && (input.firePressed || pl.weapon !== "copter")) {
        ev.push({ type: "dry", weapon: pl.weapon });
        this.startReload(ev);
      }
      return;
    }
    if (pl.weapon === "copter" && !copterFiring) return;
    pl.cooldown = w.cooldown;
    pl.mag[gun]--;
    this.shoot(w, input, speedBefore, ev);
    if (grenadeShield) {
      pl.weapon = "shield";
      pl.reloading = 0;
      pl.shielding = true;
      pl.touchGuard = true;
      ev.push({ type: "switch", weapon: "shield" });
    } else if (pl.mag[gun] === 0) this.startReload(ev); // the last round: reload on its own
  }

  private dropCookedGrenade(ev: YeetEvent[]): void {
    const pl = this.player;
    this.launch("grenade", this.eye(), vec(), 0, 0, pl.grenadeCook);
    pl.grenadeCook = undefined;
    pl.mag.grenade = 0;
    if (pl.dead === 0) this.startReload(ev);
  }

  private burstCookedGrenade(ev: YeetEvent[]): void {
    const pl = this.player;
    const { blast, handBlast } = this.t.projectile.grenade;
    const at = this.eye();
    pl.grenadeCook = undefined;
    pl.mag.grenade = 0;
    pl.cooldown = this.weaponTuning.cooldown;
    this.startReload(ev);
    ev.push({ type: "blast", kind: "grenade", at, radius: blast.radius });
    this.blastEvents = ev;
    this.blastAt(at, blast, this.cur, { damage: 0, force: 0 }, -1, undefined, "grenade");

    const direction = this.rand() * Math.PI * 2;
    pl.vel.x = Math.cos(direction) * handBlast.sideways;
    pl.vel.z = Math.sin(direction) * handBlast.sideways;
    this.startTumble(ev);
    pl.vel.y = Math.max(pl.vel.y, handBlast.up);
    pl.grenadeRecovery = true;
  }

  private startReload(ev: YeetEvent[]): void {
    const pl = this.player;
    pl.reloading = this.weaponTuning.reload;
    ev.push({ type: "reload", weapon: pl.weapon === "shield" ? "pistol" : pl.weapon });
  }

  /** One shot of the current gun: recoil and twist on the shooter, hitscan pellets, maybe a run-and-gun tumble. */
  private shoot(w: WeaponTuning, input: YeetInput, speedBefore: number, ev: YeetEvent[]): void {
    const t = this.t;
    const pl = this.player;
    const b = t.aim.braced;
    const aimed = input.aiming;
    const aim = aimDir(pl.yaw, pl.pitch);
    const grounded = pl.onGround;
    const velBefore = vec(pl.vel.x, 0, pl.vel.z);
    // Six-Shot Sakura: a shot during a slash's recovery cancels it and lunges you forward into the next cut
    const dash = pl.weapon === "sakura" && pl.stance;
    const lunge = pl.weapon === "sakura" && pl.slashRecover > 0 && !dash;
    const kick = addScaled(vec(), aim, lunge || dash ? 0 : -w.recoil * (aimed ? b.recoil : 1) * (grounded ? 1 : w.airRecoil));
    // Kaboomerax from the hip: the nozzle points at your feet, so the kick is straight up (aimed: as any gun, back)
    if (pl.weapon === "axe" && !aimed) {
      kick.x = 0;
      kick.z = 0;
      kick.y = t.axe.hipRecoil * (grounded ? 1 : w.airRecoil);
    }
    const bigFlip = pl.weapon === "reaper" && this.bigBackflip(aim);
    if (bigFlip && kick.y > 0) kick.y *= t.reaper.backflipLift;
    // mid-air, a small gun can slow your fall but not lift you past airLiftCap (no pistol jetpack)
    if (!grounded && kick.y > 0) kick.y = Math.min(kick.y, Math.max(0, w.airLiftCap - pl.vel.y));
    addScaled(pl.vel, kick, 1);
    const hop = grounded ? w.hop * (aimed ? b.hop : 1) : 0;
    if (hop > 0) {
      pl.vel.y = Math.max(pl.vel.y, 0) + hop;
      pl.onGround = false;
    }
    if (Math.hypot(kick.x, kick.y, kick.z) >= t.bonk.speed) pl.selfLaunchAt = this.time; // a kick that alone can bonk you
    if (w.recoil > 0 && pl.onGround && aim.y < 0) pl.onGround = false; // a floor shot leaves the floor this step
    // hip fire twists you right; aimed, the gun is centred; in mid-air, some guns twist harder (airTwist)
    if (pl.weapon !== "sniper") pl.spin -= w.twist * (aimed ? w.aimedTwist : 1) * (grounded ? 1 : w.airTwist);

    // Reaper's Kick with an enemy hooked: the YEETREAP lands first (the bullet would otherwise knock them out)
    if (pl.weapon === "reaper" && pl.hook >= 0) this.yeetreap(ev);
    const from = this.eye();
    const tracers: Tracer[] = [];
    const spread = w.spread * (aimed ? b.spread : 1);
    for (let i = 0; i < w.pellets; i++) {
      let dir = this.pelletDir(w, i, spread);
      // touch Gatling: the bullet bends onto an enemy near the crosshair; the aim (your flight) is left alone
      if (pl.weapon === "copter" && (input.touch || (!grounded && pl.pos.y - (pl.copterGroundY ?? pl.pos.y) > t.copter.flightRise))) {
        dir = this.bendOnto(from, dir, t.touch.copterBend);
      }
      const shot = pl.weapon === "shotgun" && i === 0 ? t.boomstickSlug : w;
      tracers.push(this.castPellet(from, dir, shot, ev));
    }
    if (w.projectile === "rocket") {
      // the launcher's rocket goes where you look; the axe's from the hip goes into your feet
      const down = pl.weapon === "axe" && !aimed;
      if (down) this.launch("rocket", vec(pl.pos.x, pl.pos.y + 0.7, pl.pos.z), vec(0, -1, 0), t.projectile.rocket.speed);
      else this.launch("rocket", addScaled(copy(from), aim, 0.6), aim, t.projectile.rocket.speed, 0, undefined, input.rocketTarget);
    } else if (w.projectile === "grenade") {
      const g = t.projectile.grenade;
      this.launch("grenade", addScaled(copy(from), aim, 0.5), aim, aimed ? g.aimedSpeed : g.speed, g.up, pl.grenadeCook);
      pl.grenadeCook = undefined;
    }
    ev.push({ type: "fire", weapon: pl.weapon === "shield" ? "pistol" : pl.weapon, tracers, aimed });
    pl.lastShotAt = this.time;
    if (pl.weapon === "reaper") {
      const kind = bigFlip ? "backflip" : this.flipKind(pl.yaw, velBefore, kick);
      if (bigFlip) pl.backflipAir = true; // only the big one ends in a hero landing
      const side = kind === "cartwheel" ? this.moveSide(pl.yaw, velBefore) : 0;
      const face = aimDir(pl.yaw, 0);
      if (side) addScaled(pl.vel, vec(-face.z * side, 0, face.x * side), t.reaper.flipLunge);
      else if (kind === "frontflip") addScaled(pl.vel, face, t.reaper.flipLunge);
      pl.lastFlip = { at: this.time, kind, side };
      ev.push({ type: "flip", kind, side, big: bigFlip });
    }
    if (dash) {
      // the blade held backwards: the revolver fires behind you and throws you forward
      // full speed forward; looking up adds an upward push, always smaller than the forward one
      const f = aimDir(pl.yaw, 0);
      const d = t.sakura.dash;
      pl.vel.x = f.x * d.speed;
      pl.vel.z = f.z * d.speed;
      pl.vel.y = Math.max(Math.sin(Math.max(0, pl.pitch)) * d.speed * d.up, 2);
      pl.onGround = false;
      pl.stanceDashed = true;
      ev.push({ type: "dash" });
    }
    if (lunge) {
      const f = aimDir(pl.yaw, 0);
      pl.vel.x = f.x * t.sakura.lungeSpeed;
      pl.vel.z = f.z * t.sakura.lungeSpeed;
      pl.vel.y = Math.max(pl.vel.y, 1);
      pl.onGround = false;
      pl.slashRecover = 0;
      pl.slashCd = 0;
      ev.push({ type: "lunge" });
    }
    if (pl.weapon === "sakura" && pl.mag.sakura === 0) this.finisher(ev); // the sixth round (the mag is counted down before the shot)

    // run-and-gun: firing while moving may send you tumbling (not the copter: it kicks you out of zoom instead)
    const moving = speedBefore >= t.tumble.minSpeed && Math.abs(input.moveX) + Math.abs(input.moveZ) > 0.1;
    // (the copter and the gunblades never tumble you: they are made to be used on the move)
    if (pl.weapon === "sniper") {
      const { minDegrees, maxDegrees, backFallChance } = t.sniperRecoil;
      const radians = (minDegrees + this.rand() * (maxDegrees - minDegrees)) * Math.PI / 180;
      const knockdown = this.rand() < backFallChance;
      if (knockdown) {
        const { spin, onGround, vel: { y } } = pl;
        this.startTumble(ev);
        pl.spin = spin;
        pl.vel.y = y;
        pl.onGround = onGround;
        pl.sniperBackFall = true;
      }
      // Integrate the same discrete spin decay as stepPlayer to get the rolled angle.
      pl.spin -= radians * -Math.expm1(-t.player.spinDamping * t.step) / t.step;
    } else if (moving && pl.weapon !== "copter" && pl.weapon !== "grenade" && !GUNBLADES.includes(pl.weapon) && pl.tumbling === 0) {
      const chance = this.tumbleChance(w, speedBefore, aimed, pl.sprinting);
      if (this.rand() < chance) this.startTumble(ev);
    }
  }

  /** Aimed at least bigBackflipDeg below level: the big backflip (more lift, a hero landing). */
  private bigBackflip(aim: Vec3): boolean {
    return aim.y <= -Math.sin((this.t.reaper.bigBackflipDeg * Math.PI) / 180);
  }

  /**
   * A Reaper's Kick flip that is not the big backflip: your main direction of travel as you see it. Faster sideways
   * than forward or back = cartwheel; still going forward after the kick = front-flip; otherwise (moving back, or
   * the kick stopped you, or standing) a backflip. (Playtest 2026-11-22: moving back and sideways gave a front-flip.)
   */
  private flipKind(yaw: number, velBefore: Vec3, kick: Vec3): FlipKind {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const fwd = velBefore.x * fx + velBefore.z * fz;
    const side = velBefore.x * -fz + velBefore.z * fx; // right of the facing (fx, fz) with +Y up is (-fz, fx)
    if (Math.hypot(fwd, side) >= 2 && Math.abs(side) > Math.abs(fwd)) return "cartwheel";
    const fwdAfter = (velBefore.x + kick.x) * fx + (velBefore.z + kick.z) * fz;
    return fwdAfter > 0.5 ? "frontflip" : "backflip";
  }

  /** +1 if you were moving to the right of where you look, -1 to the left (picks the cartwheel's direction). */
  private moveSide(yaw: number, vel: Vec3): number {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    return vel.x * -fz + vel.z * fx >= 0 ? 1 : -1;
  }

  // ---- gunblade melee (F) ---------------------------------------------------------
  private melee(input: YeetInput, speedBefore: number, dt: number, ev: YeetEvent[]): void {
    const t = this.t;
    const pl = this.player;
    pl.slashCd = Math.max(0, pl.slashCd - dt);
    pl.grenadeCd = Math.max(0, (pl.grenadeCd ?? 0) - dt);
    // The axe's grenade reload keeps counting down after a weapon switch. Its rocket auto-loads separately.
    if (pl.axeGrenadeReload > 0) {
      const previous = 1 - pl.axeGrenadeReload / t.axe.grenadeReload;
      pl.axeGrenadeReload = Math.max(0, pl.axeGrenadeReload - dt);
      if (pl.weapon === "axe") {
        const progress = 1 - pl.axeGrenadeReload / t.axe.grenadeReload;
        for (const [at, sound] of AXE_CANISTER_CUES) {
          if (previous < at && at <= progress) ev.push({ type: "axeCanisterCue", sound });
        }
      }
      if (pl.axeGrenadeReload === 0) pl.axeGrenades = t.axe.grenadeMag;
    } else if (pl.weapon === "axe" && input.reload && pl.axeGrenades < t.axe.grenadeMag && !pl.crashing) {
      pl.axeGrenadeReload = t.axe.grenadeReload;
    }
    pl.slashRecover = Math.max(0, pl.slashRecover - dt);
    this.ultraFlurry(dt, ev);
    this.holdMoves(input, dt, ev);
    if (pl.stance || pl.hook >= 0) return; // a hold move owns F until it is released
    if (pl.weapon === "axe" && input.slashHeld && input.firePressed && pl.grenadeCd <= 0 && pl.axeGrenades > 0 && pl.axeGrenadeReload === 0) {
      this.grenadeSlash(ev);
      return;
    }
    if (pl.weapon === "shield" && (input.slash || (input.aiming && input.firePressed) || (input.touch && input.guardShake)) && pl.slashCd === 0) {
      pl.bash = { remaining: t.shield.bash.lungeTime, direction: aimDir(pl.yaw, 0), entrySpeed: speedBefore,
        hit: [], charged: speedBefore + 1e-6 >= t.sprint.speed };
      pl.slashCd = t.shield.bash.cooldown;
      return;
    }
    if (!input.slash || !GUNBLADES.includes(pl.weapon) || pl.slashCd > 0) return;
    if (pl.weapon === "sakura" && pl.reloading > 0) return; // the spin-reload leaves you open
    if (pl.weapon === "axe") {
      const a = t.axe;
      const hits = this.meleeHits(a.slash.range, a.slash.arc, a.slash.damage, a.slash.knockback, a.slash.lift, ev);
      pl.slashCd = a.slash.cooldown;
      ev.push({ type: "slash", weapon: "axe", hits, reap: false, combo: 1 });
      return;
    }
    if (pl.weapon === "reaper") {
      const s = t.reaper.slash;
      const reap = this.time - pl.lastShotAt <= t.reaper.reapWindow;
      const hits = this.meleeHits(s.range, s.arc, s.damage * (reap ? t.reaper.reapMult : 1), s.knockback, s.lift, ev);
      pl.slashHit = this.lastMeleeHit;
      pl.slashCd = s.cooldown;
      ev.push({ type: "slash", weapon: "reaper", hits, reap, combo: 1 });
      return;
    }
    const s = t.sakura.slash;
    pl.combo = this.time - pl.lastSlashAt <= t.sakura.comboWindow && pl.combo < t.sakura.comboMax ? pl.combo + 1 : 1;
    pl.lastSlashAt = this.time;
    const hits = this.meleeHits(s.range, s.arc, s.damage, s.knockback, s.lift, ev);
    pl.slashRecover = s.recovery;
    pl.slashCd = pl.combo === t.sakura.comboMax ? s.recovery * 1.6 : s.recovery; // the last cut of a full combo lingers
    ev.push({ type: "slash", weapon: "sakura", hits, reap: false, combo: pl.combo });
  }

  private sweepShieldBash(previous: Vec3, dt: number, blocked: boolean, ev: YeetEvent[]): void {
    const pl = this.player;
    const { bash } = this.t.shield;
    const state = pl.bash;
    if (!state) return;
    const { direction: forward, entrySpeed, charged } = state;
    const first = state.remaining === bash.lungeTime;
    const traveled = Math.max(0, (pl.pos.x - previous.x) * forward.x + (pl.pos.z - previous.z) * forward.z);
    const victims: number[] = [];
    let hits = 0;
    this.eachTarget((code, pos) => {
      if (state.hit.includes(code)) return;
      const dx = pos.x - previous.x, dz = pos.z - previous.z;
      const ahead = dx * forward.x + dz * forward.z;
      const across = Math.abs(dx * forward.z - dz * forward.x);
      const half = this.t.player.halfWidth;
      if (ahead < -bash.behind - half || ahead > traveled + bash.reach + half || across > bash.halfWidth + half) return;
      const along = Math.max(0, Math.min(traveled, ahead));
      const fraction = traveled > 0 ? along / traveled : 0;
      const from = vec(previous.x + (pl.pos.x - previous.x) * fraction,
        previous.y + (pl.pos.y - previous.y) * fraction + 1, previous.z + (pl.pos.z - previous.z) * fraction);
      if (Math.abs(pos.y + 1 - from.y) > bash.height) return;
      const at = vec(pos.x, pos.y + 1, pos.z);
      const delta = vec(at.x - from.x, at.y - from.y, at.z - from.z);
      const distance = len(delta);
      if (distance > 0 && rayArena(this.arena, from, normalize(delta), distance) < distance - 0.01) return;
      const damage = Math.min(bash.maxDamage, bash.damage + entrySpeed * bash.damagePerSpeed);
      this.hitTarget(code, forward, damage, bash.knockback + (charged ? bash.chargedKnockback : 0), at, ev, bash.lift);
      state.hit.push(code);
      hits++;
      if (!charged) return;
      if (code < PLAYER_CODE) {
        const dummy = this.dummies[code];
        if (dummy.down === 0) {
          dummy.stun = Math.max(dummy.stun, bash.getup);
          dummy.tumble += this.t.tumble.roll;
        }
        return;
      }
      const slot = code - PLAYER_CODE, victim = this.players[slot];
      if (victim.dead === 0) {
        victim.bashDown = bash.getup;
        victim.shortGetUp = true;
        victim.tumbling = bash.getup;
        victim.tumbleAge = 1e-6;
        // spin while airborne, then lie on the back until the get-up: with no roll the body stood upright while down
        victim.tumbleRoll = this.t.tumble.roll;
        victim.sniperBackFall = true;
        victim.grenadeRecovery = false;
        victim.shielding = false;
      }
      victims.push(slot);
    });
    if (first || hits > 0) ev.push({ type: "shieldBash", hits, charged: charged && hits > 0, victims, ...(first ? {} : { followup: true }) });
    state.remaining -= dt;
    if (blocked || state.remaining <= 0) pl.bash = undefined;
  }

  /**
   * Kaboomerax, F held + Fire: the grenade slash. A cleave, a leap forward in a front flip, and a grenade fired out
   * of the back of the blade behind you (TUNING.axe).
   */
  private grenadeSlash(ev: YeetEvent[]): void {
    const t = this.t;
    const a = t.axe;
    const pl = this.player;
    const slash = a.grenadeSlash;
    const hits = this.meleeHits(a.slash.range * slash.rangeScale, a.slash.arc * slash.arcScale,
      a.slash.damage, a.slash.knockback, a.slash.lift, ev, slash.knockdownChance);
    const f = aimDir(pl.yaw, 0);
    pl.vel.x = f.x * a.leap;
    pl.vel.z = f.z * a.leap;
    pl.vel.y = Math.max(pl.vel.y, 0) + a.leapUp;
    pl.onGround = false;
    this.launch("grenade", addScaled(this.eye(), f, -0.7), vec(-f.x, 0.35, -f.z), a.grenadeSpeed);
    pl.slashCd = a.slash.cooldown;
    pl.grenadeCd = a.grenadeCooldown;
    pl.axeGrenades--;
    if (pl.axeGrenades === 0) pl.axeGrenadeReload = a.grenadeReload;
    ev.push({ type: "slash", weapon: "axe", hits, reap: false, combo: 1 });
    pl.lastFlip = { at: this.time, kind: "frontflip", side: 0 };
    ev.push({ type: "flip", kind: "frontflip", side: 0, big: false });
    ev.push({ type: "grenadeSlash" });
  }

  /** Hold F: past holdTime the scythe hooks an enemy / the katana goes into its dash stance; release ends it. */
  private holdMoves(input: YeetInput, dt: number, ev: YeetEvent[]): void {
    const t = this.t;
    const pl = this.player;
    const gunblade = GUNBLADES.includes(pl.weapon);
    if (!input.slashHeld || !gunblade) {
      if (pl.holdT > 0) this.releaseHold(ev);
      pl.holdT = 0;
      pl.holdUsed = false;
      pl.slashHit = -1;
      return;
    }
    pl.holdT += dt;
    if (pl.weapon === "reaper") {
      if (pl.hook < 0 && !pl.holdUsed && pl.holdT >= t.reaper.hook.holdTime) {
        pl.holdUsed = true;
        const h = t.reaper.hook;
        // the enemy your opening slash just hit (shoved away by it) is yanked back with extra reach
        const hit = pl.slashHit >= 0 ? this.bodyOf(pl.slashHit) : null;
        const yank = !!hit && hit.alive && Math.hypot(hit.pos.x - pl.pos.x, hit.pos.z - pl.pos.z) <= h.range * h.yankReach;
        const target = yank ? pl.slashHit : this.nearestInFront(h.range, h.arc);
        if (target >= 0) {
          pl.hook = target;
          pl.hookT = 0;
          ev.push({ type: "hook", dummy: target });
        }
      }
      if (pl.hook >= 0) this.holdHooked(dt, ev);
    } else if (pl.weapon === "sakura" && !pl.stance && !pl.holdUsed && pl.holdT >= t.sakura.dash.holdTime && pl.reloading === 0) {
      pl.holdUsed = true;
      pl.stance = true;
      pl.stanceDashed = false;
      ev.push({ type: "stance", on: true });
    }
  }

  /** Keeps the hooked dummy pinned at the scythe's end, moving with you; it cannot act. */
  private holdHooked(dt: number, ev: YeetEvent[]): void {
    const h = this.t.reaper.hook;
    const pl = this.player;
    const body = this.bodyOf(pl.hook);
    pl.hookT += dt;
    if (!body || !body.alive || pl.hookT > h.maxTime) {
      this.unhook(ev);
      return;
    }
    const f = aimDir(pl.yaw, 0);
    this.placeBody(pl.hook, vec(pl.pos.x + f.x * h.distance, pl.pos.y, pl.pos.z + f.z * h.distance), copy(pl.vel));
  }

  private unhook(ev: YeetEvent[]): void {
    const pl = this.player;
    const body = this.bodyOf(pl.hook);
    if (body && body.alive) {
      const f = aimDir(pl.yaw, 0);
      addScaled(body.vel, f, this.t.reaper.hook.release); // let go: a small shove away
    }
    ev.push({ type: "unhook", dummy: pl.hook });
    pl.hook = -1;
  }

  /** Fire with an enemy wrapped in the scythe: the shot goes through them point-blank. */
  private yeetreap(ev: YeetEvent[]): void {
    const y = this.t.reaper.yeetreap;
    const pl = this.player;
    const code = pl.hook;
    const body = this.bodyOf(code);
    pl.hook = -1;
    if (!body || !body.alive) return;
    const f = aimDir(pl.yaw, 0);
    const at = vec(body.pos.x, body.pos.y + 1, body.pos.z);
    this.hitHow = "yeetreap";
    try { this.hitTarget(code, vec(f.x, 0.25, f.z), y.damage, y.knockback, at, ev, y.lift); } finally { this.hitHow = null; }
    ev.push({ type: "yeetreap", dummy: code });
  }

  /** F let go: drop a hooked enemy; leave the dash stance with an ULTRASLASH if a round is left. */
  private releaseHold(ev: YeetEvent[]): void {
    const t = this.t;
    const pl = this.player;
    if (pl.hook >= 0) this.unhook(ev);
    if (!pl.stance) return;
    pl.stance = false;
    ev.push({ type: "stance", on: false });
    // ULTRASLASH only after a dash-fire, while still faster than a sprint, with rounds left
    const fast = lenXZ(pl.vel) >= t.sakura.ultra.minSpeed;
    if (pl.weapon !== "sakura" || !pl.stanceDashed || !fast || pl.reloading > 0 || pl.mag.sakura < 1) return;
    pl.ultraLeft = pl.mag.sakura;
    pl.ultraRound = 0;
    pl.ultraT = 0; // the first cut lands this step
    this.ultraFlurry(0, ev);
  }

  /** The ULTRASLASH flurry: every round left, one wide cut each, `interval` apart; reload after the last. */
  private ultraFlurry(dt: number, ev: YeetEvent[]): void {
    const pl = this.player;
    if (pl.ultraLeft <= 0) return;
    if (pl.weapon !== "sakura") {
      pl.ultraLeft = 0;
      return;
    }
    pl.ultraT -= dt;
    if (pl.ultraT > 0) return;
    const u = this.t.sakura.ultra;
    pl.ultraT = u.interval;
    pl.ultraLeft--;
    pl.ultraRound++;
    pl.mag.sakura = Math.max(0, pl.mag.sakura - 1);
    const last = pl.ultraLeft === 0;
    const f = aimDir(pl.yaw, 0);
    pl.vel.x += f.x * u.lunge;
    pl.vel.z += f.z * u.lunge;
    pl.vel.y = Math.max(pl.vel.y, 1);
    pl.onGround = false;
    const hits = this.meleeHits(u.range, u.arc, u.damage, last ? u.lastKnockback : u.knockback, u.lift, ev);
    pl.slashCd = this.t.sakura.slash.recovery;
    ev.push({ type: "ultraslash", hits, round: pl.ultraRound, last });
    if (last) this.startReload(ev);
  }

  /** Ends any hold move (switching weapons, respawning) without its release effect. */
  private endHolds(ev: YeetEvent[]): void {
    const pl = this.player;
    if (pl.hook >= 0) this.unhook(ev);
    if (pl.stance) ev.push({ type: "stance", on: false });
    pl.stance = false;
    pl.ultraLeft = 0;
    pl.holdT = 0;
    pl.holdUsed = true; // the key is probably still held: wait for a fresh press
  }

  /** The nearest standing target in front within range and the arc (a target code), or -1. */
  /**
   * A shot's direction bent onto the standing target whose middle is nearest it, if one is within `cone` rad and
   * `range` m (touch players' Gatling, TUNING.touch.copterBend); else the direction as it was. Walls still stop it.
   */
  private bendOnto(from: Vec3, dir: Vec3, bend: { cone: number; range: number }): Vec3 {
    let best: Vec3 | null = null;
    let bestAngle = bend.cone;
    const mid = this.t.player.height * 0.55;
    this.eachTarget((_code, pos) => {
      const to = vec(pos.x - from.x, pos.y + mid - from.y, pos.z - from.z);
      const dist = len(to);
      if (dist < 0.5 || dist > bend.range) return;
      const cos = (to.x * dir.x + to.y * dir.y + to.z * dir.z) / dist;
      const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
      if (angle >= bestAngle) return;
      bestAngle = angle;
      best = normalize(to);
    });
    return best ?? dir;
  }

  private nearestInFront(range: number, arc: number): number {
    const pl = this.player;
    const face = aimDir(pl.yaw, 0);
    let best = -1;
    let bestD = range + this.t.player.halfWidth;
    this.eachTarget((code, pos) => {
      const dx = pos.x - pl.pos.x;
      const dz = pos.z - pl.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestD || Math.abs(pos.y - pl.pos.y) > 1.9) return;
      const cos = dist < 0.01 ? 1 : (dx * face.x + dz * face.z) / dist;
      if (Math.acos(Math.max(-1, Math.min(1, cos))) > arc / 2) return;
      best = code;
      bestD = dist;
    });
    return best;
  }

  /** The first target the last meleeHits call hit (-1 = none): the scythe hook yanks it back. */
  private lastMeleeHit = -1;

  /** Hits every standing target in front of you within range and the arc (radians, centred on where you face). */
  private meleeHits(range: number, arc: number, damage: number, knockback: number, lift: number, ev: YeetEvent[], knockdown = 0): number {
    const pl = this.player;
    const face = aimDir(pl.yaw, 0);
    const hit: Array<[number, Vec3, Vec3]> = [];
    this.lastMeleeHit = -1;
    this.eachTarget((code, pos) => {
      const dx = pos.x - pl.pos.x;
      const dz = pos.z - pl.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + this.t.player.halfWidth || Math.abs(pos.y - pl.pos.y) > 1.9) return;
      const cos = dist < 0.01 ? 1 : (dx * face.x + dz * face.z) / dist;
      if (Math.acos(Math.max(-1, Math.min(1, cos))) > arc / 2) return;
      if (knockdown > 0 && dist > .01) {
        const offset = vec(dx, pos.y - pl.pos.y, dz);
        const distance = len(offset);
        if (rayArena(this.arena, vec(pl.pos.x, pl.pos.y + 1, pl.pos.z), normalize(offset), distance) < distance - .01) return;
      }
      const dir = dist < 0.01 ? vec(face.x, 0, face.z) : vec(dx / dist, 0, dz / dist);
      hit.push([code, dir, vec(pos.x, pos.y + 1, pos.z)]);
    });
    for (const [code, dir, at] of hit) {
      if (this.lastMeleeHit < 0) this.lastMeleeHit = code;
      this.hitTarget(code, dir, damage, knockback, at, ev, lift);
      const slot = code - PLAYER_CODE;
      const target = slot >= 0 ? this.players[slot] : undefined;
      if (target && target.dead === 0 && knockdown > 0 && (knockdown === 1 || this.rand() < knockdown)) {
        const events: YeetEvent[] = [];
        this.startTumble(events, "hit", target);
        target.tumbling = .35;
        target.shortGetUp = true;
        for (const event of events) ev.push({ ...event, p: slot } as TaggedEvent);
      }
    }
    return hit.length;
  }

  /** The Sakura's sixth round fired point-blank: the nearest dummy in front within reach is knocked flying. */
  private finisher(ev: YeetEvent[]): void {
    const t = this.t.sakura;
    const pl = this.player;
    const face = aimDir(pl.yaw, 0);
    let best = -1;
    let bestPos: Vec3 | null = null;
    let bestD = t.finisherRange + this.t.player.halfWidth;
    this.eachTarget((code, pos) => {
      const dx = pos.x - pl.pos.x;
      const dz = pos.z - pl.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestD || Math.abs(pos.y - pl.pos.y) > 1.9) return;
      if (dist > 0.01 && (dx * face.x + dz * face.z) / dist < 0.5) return; // roughly in front
      best = code;
      bestPos = pos;
      bestD = dist;
    });
    if (best < 0 || !bestPos) return;
    const bp: Vec3 = bestPos;
    const dir = normalize(vec(bp.x - pl.pos.x || face.x, 0, bp.z - pl.pos.z || face.z));
    this.hitTarget(best, dir, 0, t.finisherKnockback, vec(bp.x, bp.y + 1, bp.z), ev, t.finisherLift);
    ev.push({ type: "finisher", dummy: best });
  }

  /** The chance a shot fired at speed (m/s) knocks you into a tumble. */
  tumbleChance(w: WeaponTuning, speed: number, aimed: boolean, sprinting = false): number {
    const tt = this.t.tumble;
    const c = Math.min(tt.max, tt.base * (w.recoil / 15) * (speed / this.t.player.runSpeed));
    return Math.min(0.95, c * (aimed ? tt.aimed : 1) * (sprinting ? this.t.sprint.tumbleMult : 1));
  }

  /** Knocks the player into a tumble now (run-and-gun; also the ?tumble debug hook; cause "hit" for ?tumble=hit). */
  startTumble(ev: YeetEvent[], cause: TumbleCause = "self", who: PlayerState = this.player): void {
    const tt = this.t.tumble;
    const pl = who;
    pl.tumbleCause = cause;
    pl.sniperBackFall = false;
    pl.shortGetUp = false;
    pl.getUpLength = undefined;
    pl.grenadeRecovery = false;
    pl.getUp = 0;
    pl.getUpId = -1;
    pl.tumbling = tt.duration;
    pl.tumbleAge = 1e-6;
    pl.tumbleRoll = tt.roll;
    pl.vel.y = Math.max(pl.vel.y, 0) + tt.pop;
    pl.spin -= tt.spin;
    pl.onGround = false;
    ev.push({ type: "tumble" });
  }

  /** Deterministic pellet pattern: the centre, then two rings (no randomness, so runs replay). */
  private pelletDir(w: WeaponTuning, i: number, spread: number): Vec3 {
    const pl = this.player;
    if (i === 0 || spread === 0) {
      if (spread === 0 || w.pellets > 1) return aimDir(pl.yaw, pl.pitch);
      // auto guns: a small fixed wobble cycling with time, so the stream looks like a stream
      const k = Math.floor(this.time / this.t.step);
      return spreadDir(pl.yaw, pl.pitch, Math.sin(k * 2.39) * spread * 0.5, Math.cos(k * 1.71) * spread * 0.5);
    }
    const n = w.pellets - 1;
    const a = ((i - 1) / n) * Math.PI * 2;
    const r = spread * (i % 2 ? 1 : 0.55);
    return spreadDir(pl.yaw, pl.pitch, Math.cos(a) * r, Math.sin(a) * r);
  }

  private castPellet(from: Vec3, dir: Vec3, w: Pick<WeaponTuning, "range" | "damage" | "knockback">, ev: YeetEvent[]): Tracer {
    const t = this.t;
    let dist = rayArena(this.arena, from, dir, w.range);
    let target = -1;
    let headshot = false;
    const checkTarget = (pos: Vec3, code: number): void => {
      const hw = t.player.halfWidth;
      const hh = t.player.headHalfWidth;
      const top = pos.y + t.player.height;
      const neck = top - t.player.headHeight;
      const body = rayBox(from, dir, vec(pos.x - hw, pos.y, pos.z - hw), vec(pos.x + hw, neck, pos.z + hw));
      const head = rayBox(from, dir, vec(pos.x - hh, neck, pos.z - hh), vec(pos.x + hh, top, pos.z + hh));
      const hitT = Math.min(body, head);
      if (hitT < dist) {
        dist = hitT;
        target = code;
        headshot = head <= body;
      }
    };
    this.dummies.forEach((d, i) => {
      if (d.down === 0) checkTarget(d.pos, i);
    });
    // other players in a duel
    this.players.forEach((p, j) => {
      if (j !== this.cur && p.dead === 0) checkTarget(p.pos, PLAYER_CODE + j);
    });
    const to = addScaled(copy(from), dir, dist);
    if (target >= 0) {
      const damage = headshot ? w.damage : w.damage * t.player.bodyShotDamageScale;
      this.hitTarget(target, dir, damage, w.knockback, to, ev, 0, true, false, headshot);
    }
    else {
      this.yard.hitRay(from, dir, dist, w.damage, this.cur);
      this.explosives.forEach((ex, i) => {
        // The shot stopped at an explosive's box.
        if (ex.wreckT > 0) return;
        const b = this.arena.boxes[ex.box];
        if (Math.abs(rayBox(from, dir, b.min, b.max) - dist) < 0.02) this.damageExplosive(i, w.damage, ev, this.cur, this.player.weapon);
      });
    }
    return { from, to, hit: target >= 0 };
  }

  private hitDummy(i: number, dir: Vec3, damage: number, knockback: number, at: Vec3, ev: YeetEvent[], headshot = false): void {
    const d = this.dummies[i];
    addScaled(d.vel, dir, knockback);
    d.vel.y += this.t.dummy.lift * Math.min(1, knockback / 4);
    d.onGround = false;
    d.tumble += knockback * 0.8;
    d.hp -= damage;
    ev.push({ type: "hit", dummy: i, damage, at, ...(headshot ? { headshot: true } as const : {}) });
    if (d.hp <= 0 && d.down === 0) {
      d.down = this.level.dummyRespawn;
      d.aiming = 0;
      d.vel.y += 4; // one last comedic hop
      d.tumble += 10;
      ev.push({ type: "down", dummy: i });
    }
  }

  private crashLand(ev: YeetEvent[]): void {
    const c = this.t.copter;
    const pl = this.player;
    pl.crashing = false;
    pl.spin = -c.crashSpin * 0.5;
    const under: Array<[number, Vec3, Vec3]> = [];
    this.eachTarget((code, pos) => {
      const dx = pos.x - pl.pos.x;
      const dz = pos.z - pl.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > c.crashRadius || Math.abs(pos.y - pl.pos.y) > 2.5) return;
      under.push([code, dist > 0.01 ? vec(dx / dist, 0.6, dz / dist) : vec(0, 1, 0), copy(pos)]);
    });
    for (const [code, dir, at] of under) this.hitTarget(code, dir, c.crashDamage, c.crashKnockback, at, ev);
    const hits = under.length;
    ev.push({ type: "crash", at: copy(pl.pos), hits });
  }

  /** Damage and movement do not cancel treatment; death does. Cooldown starts on completion. */
  private updateHealing(input: YeetInput, dt: number, ev: YeetEvent[]): void {
    const p = this.player, s = this.t.supplies;
    const ringOut = this.level.infiniteHp;
    p.healCooldown = Math.max(0, p.healCooldown - dt);
    if (p.dead > 0 || p.sharkT > 0) { p.healing = 0; return; }
    if (p.healing > 0) {
      p.healing = Math.max(0, p.healing - dt);
      if (p.healing < 1e-8) {
        p.healing = 0;
        p.healCooldown = s.healCooldown;
        if (ringOut) {
          const amount = Math.min(p.damage, this.t.ringOut.healAmount);
          p.damage -= amount;
          ev.push({ type: "heal", amount, ringOut: true });
        } else {
          const amount = this.t.player.hp - p.hp;
          p.hp = this.t.player.hp;
          ev.push({ type: "heal", amount });
        }
      }
    } else if (input.heal && p.healthUses > 0 && p.healCooldown === 0 && (ringOut ? p.damage > 0 : p.hp < this.t.player.hp) && !this.helpless) {
      p.healthUses--; p.healing = s.applyTime; p.reloading = 0;
      this.endHolds(ev); ev.push({ type: "healing" });
    }
  }

  private checkPickups(ev: YeetEvent[]): void {
    const pl = this.player;
    const mid = vec(pl.pos.x, pl.pos.y + 0.85, pl.pos.z);
    for (const p of this.pickups) {
      if (p.taken || p.disabled) continue;
      const d = Math.hypot(mid.x - p.pos.x, mid.y - (p.pos.y + 0.5), mid.z - p.pos.z);
      if (d > this.t.pickupRadius) continue;
      if (p.weapon === "health") {
        if (pl.healthUses >= this.t.supplies.healthUses) continue;
        pl.healthUses = this.t.supplies.healthUses;
        p.taken = true; p.respawn = this.level.healthRespawn ?? this.t.supplies.healthRespawn;
        ev.push({ type: "healthPack" }); continue;
      }
      p.taken = true;
      p.respawn = p.weapon === "grenade" ? this.t.supplies.grenadeRespawn : this.t.supplies.weaponRespawn;
      if (!pl.owned.includes(p.weapon)) pl.owned.push(p.weapon);
      pl.mag[p.weapon] = this.t.weapons[p.weapon].mag;
      if (!pl.crashing) {
        pl.weapon = p.weapon;
        pl.cooldown = Math.max(pl.cooldown, 0.15);
      }
      ev.push({ type: "pickup", weapon: p.weapon });
    }
  }

  /** Back to the start. fullReset (after being knocked out): your guns and the level's pickups reset too. */
  respawnPlayer(fullReset: boolean): void {
    const pl = this.player;
    const lv = this.level;
    // Seeded shuffle among the safest candidates, avoiding the last spot and nearby live opponents.
    const candidates = (lv.spawns ?? [lv.spawn]).map((pos, i) => ({ i, distance: Math.min(...this.players.flatMap((p, j) => j !== this.cur && p.dead === 0 ? [Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z)] : [1000])) }))
      .filter(({ i }) => Math.hypot((lv.spawns?.[i] ?? lv.spawn).x - pl.pos.x, (lv.spawns?.[i] ?? lv.spawn).z - pl.pos.z) > 1);
    const safe = candidates.filter((c) => c.distance >= 8);
    const choices = safe.length ? safe : candidates.sort((a, b) => b.distance - a.distance).slice(0, 2);
    const sp = lv.reviveInPlace ? { pos: pl.pos, yaw: pl.yaw }
      : this.spawnOf(choices.length ? choices[Math.floor(this.rand() * choices.length)].i : this.cur);
    pl.pos = sp.pos;
    pl.vel = vec();
    pl.yaw = sp.yaw;
    if (!lv.reviveInPlace) pl.pitch = 0;
    pl.spin = 0;
    pl.stun = 0;
    pl.crashing = false;
    pl.tumbling = 0;
    pl.tumbleAge = 0;
    pl.tumbleRoll = 0;
    pl.getUp = 0;
    pl.getUpId = -1;
    pl.grenadeCook = undefined;
    pl.grenadeRecovery = false;
    pl.shortGetUp = false;
    pl.sniperBackFall = false;
    pl.getUpLength = undefined;
    pl.bashDown = 0;
    pl.bash = undefined;
    pl.dead = 0;
    pl.koRoll = undefined;
    pl.sharkT = 0; pl.swimT = 0; pl.damage = 0; pl.swallowed = false; pl.sharkBy = -1; pl.shielding = false;
    pl.hp = this.t.player.hp;
    pl.healing = 0; pl.healCooldown = 0;
    if (!lv.reviveInPlace) pl.onGround = true;
    else if (this.t.tumble.getUp) {
      // revived where you fell: you lay there, so get up from it (2026-12-17 playtest: the Tutorial stood you up
      // straight from lying down)
      const id = pickGetUp(Math.round(this.time * 1000) * 31 + this.cur * 7919 + this.seed, "hit");
      if (id >= 0) { pl.getUpId = id; pl.getUp = getUpSeconds(id); }
    }
    pl.stamina = this.t.sprint.stamina;
    pl.winded = false;
    pl.reloading = 0;
    pl.mag = this.fullMags();
    pl.axeGrenades = this.t.axe.grenadeMag; // the axe's grenade launcher refills too
    pl.axeGrenadeReload = 0;
    pl.slashCd = pl.slashRecover = 0;
    pl.combo = 0;
    pl.hook = -1;
    pl.stance = false;
    pl.ultraLeft = 0;
    pl.holdT = 0;
    pl.backflipAir = false;
    pl.heroLand = 0;
    pl.slamAir = pl.slamLand = false;
    pl.copterGroundY = pl.pos.y;
    if (fullReset && !lv.reviveInPlace) {
      pl.healthUses = 0;
      pl.owned = [...lv.startWeapons];
      if (!pl.owned.includes(pl.weapon)) pl.weapon = pl.owned[0];
      pl.heat = 0;
      pl.overheated = false;
      if (this.players.length === 1) {
        // Solo common supplies reset; rare supplies keep their timers, as they do in multiplayer.
        for (const p of this.pickups) if (p.weapon !== "grenade" && p.weapon !== "health") p.taken = false;
        this.balls.length = 0;
      }
    }
  }

  // ---- dummies ---------------------------------------------------------------
  private stepDummy(d: DummyState, i: number, dt: number, ev: YeetEvent[]): void {
    const t = this.t;
    if (d.down > 0) {
      d.down -= dt;
      if (d.down <= 0) {
        d.down = 0;
        d.pos = copy(d.spawn);
        d.vel = vec();
        d.hp = t.dummy.hp;
        d.tumble = 0;
        d.stun = 0;
        d.aiming = 0;
        d.aiCooldown = 1.5;
        ev.push({ type: "respawn", dummy: i });
        return;
      }
    }
    d.stun = Math.max(0, d.stun - dt);
    d.tumble *= Math.exp(-2.5 * dt);
    if (d.onGround) {
      const h = lenXZ(d.vel);
      if (h > 0) {
        const k = Math.max(0, h - t.player.groundFriction * 1.5 * dt) / h;
        d.vel.x *= k;
        d.vel.z *= k;
      }
    } else {
      const k = Math.exp(-t.player.airDrag * dt);
      d.vel.x *= k;
      d.vel.z *= k;
    }
    d.vel.y -= t.gravity * dt;
    this.smashDoors(d.pos, d.vel, dt, ev, this.localIndex);
    const res = moveBody(this.arena, d.pos, d.vel, dt, t.player.halfWidth, t.player.height);
    d.onGround = res.onGround;
    if (res.wallImpact >= t.bonk.speed && res.wallNormal && res.wallNormal.y === 0) { // walls bonk; a ceiling just stops you
      d.stun = t.bonk.stun * 2; // dummies stay dizzy a bit longer: it reads better from across the room
      addScaled(d.vel, res.wallNormal, res.wallImpact * t.bonk.bounce);
      ev.push({ type: "bonk", who: i, at: copy(d.pos), speed: res.wallImpact });
    }
    this.waterDummy(d, i, ev);
    if (d.pos.y < -30) {
      d.pos = copy(d.spawn);
      d.vel = vec();
    }
    if (this.level.dummiesFight && d.down === 0) this.think(d, i, dt, ev);
  }

  /** Fight Back: face the player, telegraph, throw a ball. Knocked about while glowing cancels the shot. */
  private think(d: DummyState, i: number, dt: number, ev: YeetEvent[]): void {
    const ai = this.t.ai;
    const pl = this.players[this.nearestPlayer(d)];
    const tx = pl.pos.x - d.pos.x;
    const tz = pl.pos.z - d.pos.z;
    const want = Math.atan2(-tx, -tz);
    const diff = wrapAngle(want - d.face);
    d.face = wrapAngle(d.face + Math.sign(diff) * Math.min(Math.abs(diff), ai.turnRate * dt));
    d.aiCooldown -= dt;
    const steady = d.onGround && d.stun === 0 && len(d.vel) < 2;
    if (pl.dead > 0 || !steady) {
      if (d.aiming > 0) d.aiCooldown = Math.max(d.aiCooldown, 1);
      d.aiming = 0;
      return;
    }
    if (d.aiming > 0) {
      d.aiming -= dt;
      if (d.aiming <= 0) {
        d.aiming = 0;
        this.throwBall(d, i, ev);
      }
      return;
    }
    if (d.aiCooldown <= 0 && this.sees(d, this.nearestPlayer(d))) {
      d.aiming = ai.telegraph;
      ev.push({ type: "dummyAim", dummy: i });
    }
  }

  private dummyEye(d: DummyState): Vec3 {
    return vec(d.pos.x, d.pos.y + 1.4, d.pos.z);
  }

  /** The live player nearest a dummy (its target). */
  private nearestPlayer(d: DummyState): number {
    let best = 0;
    let bestD = Infinity;
    this.players.forEach((p, j) => {
      const dist = p.dead > 0 ? Infinity : Math.hypot(p.pos.x - d.pos.x, p.pos.z - d.pos.z);
      if (dist < bestD) {
        bestD = dist;
        best = j;
      }
    });
    return best;
  }

  private playerChest(j = 0): Vec3 {
    const p = this.players[j].pos;
    return vec(p.x, p.y + 1.0, p.z);
  }

  /** In range of player j (default player 1) and nothing solid in between. */
  sees(d: DummyState, j = 0): boolean {
    const from = this.dummyEye(d);
    const to = this.playerChest(j);
    const delta = vec(to.x - from.x, to.y - from.y, to.z - from.z);
    const dist = len(delta);
    if (dist > this.t.ai.range || dist < 0.01) return false;
    return rayArena(this.arena, from, normalize(delta), dist) >= dist - 0.01;
  }

  private throwBall(d: DummyState, i: number, ev: YeetEvent[]): void {
    const ai = this.t.ai;
    const from = this.dummyEye(d);
    const to = this.playerChest(this.nearestPlayer(d));
    const dir = normalize(vec(to.x - from.x, to.y - from.y, to.z - from.z));
    this.balls.push({ pos: addScaled(copy(from), dir, 0.6), vel: addScaled(vec(), dir, ai.ballSpeed), life: ai.ballLife, owner: i });
    d.aiCooldown = ai.cooldown + ((i * 0.37) % 0.8);
    ev.push({ type: "dummyFire", dummy: i });
  }

  private stepBalls(dt: number, ev: YeetEvent[]): void {
    const t = this.t;
    const r = t.ai.ballRadius;
    const hw = t.player.halfWidth + r;
    for (let k = this.balls.length - 1; k >= 0; k--) {
      const b = this.balls[k];
      addScaled(b.pos, b.vel, dt);
      b.life -= dt;
      const p = b.pos;
      // any player (a box grown by the ball's radius)
      const j = this.players.findIndex((pl) => pl.dead === 0 && pl.sharkT === 0 && Math.abs(p.x - pl.pos.x) < hw && Math.abs(p.z - pl.pos.z) < hw && p.y > pl.pos.y - r && p.y < pl.pos.y + t.player.height + r);
      if (j >= 0) {
        this.hitPlayer(b, j, ev);
        this.balls.splice(k, 1);
        continue;
      }
      const solid = this.arena.boxes.some((bx) => p.x > bx.min.x && p.x < bx.max.x && p.y > bx.min.y && p.y < bx.max.y && p.z > bx.min.z && p.z < bx.max.z);
      if (solid) ev.push({ type: "ballPop", at: copy(p) });
      if (solid || b.life <= 0) this.balls.splice(k, 1);
    }
  }

  private hitPlayer(b: Ball, j: number, ev: TaggedEvent[]): void {
    const ai = this.t.ai;
    const pl = this.players[j];
    const dir = normalize(b.vel);
    const guarded = this.guarded(pl, dir);
    const damage = guarded ? 0 : ai.damage;
    const thrown = this.ringOutScale(pl, damage);
    addScaled(pl.vel, dir, ai.knockback * (guarded ? this.t.shield.forceScale : 1) * thrown);
    pl.vel.y += 1.5 * (guarded ? this.t.shield.forceScale : 1) * thrown;
    pl.onGround = false;
    if (!this.level.infiniteHp && !this.level.invincible) pl.hp -= damage;
    ev.push({ type: "playerHit", dummy: b.owner, damage, at: copy(b.pos), p: j });
    if (pl.hp <= 0) {
      this.knockOut(pl);
      addScaled(pl.vel, dir, ai.knockback);
      ev.push({ type: "playerDown", dummy: b.owner, p: j });
    }
  }
}
