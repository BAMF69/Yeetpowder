// ---------------------------------------------------------------------------
// bot.ts
// Purpose : Bots that play like real players (easy, medium, hard). A bot is a normal player in the sim; this brain
//           only produces what a person produces: movement keys, jump, sprint, fire, aim (right mouse), weapon
//           switch and a turn of the view. Same guns, recoil, tumbles, bonks, ammo and hp as you; difficulty is how
//           human its hands and judgment are (TUNING.bot): how late it reacts, how fast and steadily it aims, whether
//           it picks the right gun, plants its feet, side-steps, and travels by Boomstick floor launch.
//           A persona (botPersonas.ts, 2026-12-16) adds a player's taste on top: favourite weapons it fetches from
//           the map and fights with (gunblades, rockets, grenades, the shield), a self-chosen name, health packs.
// Usage   : const brain = new BotBrain(TUNING, 1, "medium", seed); (a persona: new BotBrain(..., seed, "sword"))
//           each sim step: const out = brain.think(sim); sim.look(out.dYaw, out.dPitch, 1); inputs[1] = out.input
//           brain.debug: its state, target, goal and aim error (the ?debug view)
// Notes   : Without a persona: guns only (Pea Pistol, Boomstick, Spin Doctor, the Gatling pickup), as before.
//           Three layers (SOP-14): perception (line of sight, a reaction-delayed memory of where others were),
//           decision (an FSM, re-decided every TUNING.bot.decideEvery s), movement (steering with wall probes, plus
//           the launch maneuver). Engine-free and seeded: a bot match replays exactly (tests/bot.test.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
//
// Pseudocode
//   remember where everyone is now (a short history, for the reaction delay)
//   knocked out, tumbling or stunned -> "recover": no input
//   target = nearest living opponent; visible = in range and nothing in the line of sight
//   every decideEvery s: state = retreat (low hp, close) | gear (persona: a health pack or a kit weapon to fetch)
//     | gun (Gatling worth getting, no persona) | engage (visible) | hunt
//     + which gun suits the range, which way to side-step, whether to plant feet, aim down sights, or launch
//   act: goal and where to look from the state; the launch maneuver overrides the look (aim away + down, fire)
//   persona look: rockets at the feet with lead, grenades at the pitch whose arc lands on the target
//   aim: turn toward the look target (capped turn rate, gain, wobble); fire when the error is inside the cone
//   persona buttons: blade in reach -> slash (Sakura lunge, Kaboomerax grenade slash); shield up while closing in,
//     bash in reach; no rocket or grenade inside its own blast; the Kaboomerax fires aimed (hip fire hits its feet)
//   steer: goal direction -> wall probes -> WASD relative to where it faces; jump low obstacles

import { rayArena } from "./arena";
import { nextWaypoint, walkable } from "./botNav";
import { bodyLanding, shotLanding, solidGround } from "./botFooting";
import { corner, perches, type Perch } from "./botPerch";
import { PERSONA_DATA, type KitEntry, type PersonaCraft, type PersonaId } from "./botPersonas";
import { grenadeLanding } from "./grenadeAim";
import { NO_INPUT, type PlayerState, type YeetInput, type YeetSim } from "./sim";
import { GUNBLADES, INPUT_WEAPONS, type Tuning, type WeaponId } from "./tuning";
import { aimDir, type Vec3 } from "./vec";

export type BotSkill = "easy" | "medium" | "hard";
export type BotState = "recover" | "engage" | "hunt" | "gun" | "gear" | "camp" | "retreat";
export const BOT_SKILLS: BotSkill[] = ["easy", "medium", "hard"];

export interface BotOutput {
  input: YeetInput;
  dYaw: number;
  dPitch: number;
}

export interface BotDebug {
  state: BotState;
  target: number;
  visible: boolean;
  goal: Vec3 | null;
  aimError: number;
  launching: boolean;
  persona: PersonaId | null;
}

/** The guns a bot without a persona uses. */
const BOT_GUNS: WeaponId[] = ["pistol", "shotgun", "sniper", "copter"];
/** A persona fires these too (each has its own rules in personaButtons). */
const PERSONA_GUNS: WeaponId[] = [...BOT_GUNS, "reaper", "sakura", "rocket", "grenade", "axe", "shield"];
const GEAR_PATIENCE = 15; // s walking to one pickup before giving it up for GEAR_COOLDOWN (it may be across water)
const GEAR_COOLDOWN = 25;
// Sniper King camping (BAMF69, 2026-12-17): with its Spin Doctor it settles on a perch or in a corner and holds still
const CAMP_FIGHT = 9; // m: an enemy this close is fought (Reaper's Kick), not sniped from the spot
const CAMP_RANGE = 45; // m: farthest perch it goes for
const CAMP_PATIENCE = 20; // s: a spot not reached in this long is given up (perch -> corner -> right here)
const CAMP_CORNER = 16; // m: how far it looks for a corner
const CAMP_ARRIVE = 1; // m: this close to the spot counts as there
const CAMP_TRIES = 4; // nearest perches checked for a launch pad
const CAMP_LAND = 3;
/** Launch-pad candidates tried per perch (nearest the bot first), and the answers kept per arena. */
const PAD_TRIES = 24;
/** s after a Reaper's Kick flip (past the spin and its reaction) to bring the aim back on: a player's re-aim. */
const FLIP_REAIM = 0.25;
const PAD_CACHE = new WeakMap<object, Map<string, { pos: Vec3; pitch: number } | null>>(); // m: a launch landing on the perch's top this close to the spot is good (it walks the rest)
const BLAST_MARGIN = 1.5; // m outside its own rocket or grenade blast before it fires one
const SLASH_REACH = 0.9; // of a blade's range: close enough to swing
const SLASH_ARC = 0.5; // rad off the target it still swings
const CHEST = 1.1; // m above the feet: where it aims
const HALF_WIDTH = 0.45; // m: a player's half width, for the fire cone
const LOW_PROBE = 0.35; // m above the feet: wall probe for steering
/**
 * How far below the jump's peak (jumpSpeed^2 / 2g) the hop probe sits. A wall clear at that height is low enough to
 * hop with margin; anything taller is steered round. (The probe used to sit at 1.75 m, above the 1.28 m peak, so a
 * bot would hop forever against a 1.4 m car or skip: 2026-11-26 level pass.)
 */
const HOP_MARGIN = 0.05;
const LAUNCH_PITCH = -0.75; // rad: Boomstick aimed down and back: the push goes up and forward
const GEAR_LAUNCH_LAND = 4; // m: a kit-fetching launch must come to rest this close to the pickup
const GEAR_LAUNCH_FLAT = -0.45; // rad: the flattest kit-fetching launch it considers
const GEAR_LAUNCH_GAIN = 8; // m: ...and save at least this much walking
const LAUNCH_UP_PITCH = -1.35; // rad: nearly straight down: a mostly vertical pop onto a ledge right in front
const GUN_PATIENCE = 12; // s chasing the Gatling before giving it up for GUN_COOLDOWN (it may sit on a roof)
const GUN_COOLDOWN = 20;
const LAUNCH_ALIGN = 0.08; // rad: fire the launch when the view is this close
const LAUNCH_TIMEOUT = 1.2; // s: give up a launch that never lines up
const PLANT_SPEED = 2; // m/s: slow enough to fire a heavy gun with planted feet
const AVOID = [0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]; // rad: turns tried when the way ahead is blocked

interface Snap {
  t: number;
  pos: Vec3;
  vel: Vec3;
}

const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const perchKey = (p: Perch) => `${p.pos.x.toFixed(1)},${p.pos.y.toFixed(1)},${p.pos.z.toFixed(1)}`;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Park-Miller, like the sim's: seeded, so a bot match replays exactly. */
function rng(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Yaw and pitch that look from `from` at `to` (the sim's convention: yaw 0 faces -Z, pitch + is up). */
export function lookAngles(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** WASD (strafe x, forward z, each -1..1) that walks in world direction (dx, dz) while facing `yaw`. */
export function keysFor(dx: number, dz: number, yaw: number): { moveX: number; moveZ: number } {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  return { moveX: clamp(dx * rx + dz * rz, -1, 1), moveZ: clamp(dx * fx + dz * fz, -1, 1) };
}

export class BotBrain {
  readonly debug: BotDebug = { state: "hunt", target: -1, visible: false, goal: null, aimError: 0, launching: false, persona: null };
  private readonly rand: () => number;
  private state: BotState = "hunt";
  private nextDecision = 0;
  private readonly history = new Map<number, Snap[]>();
  private lastSeen: { pos: Vec3; t: number } | null = null;
  private seenSince = -1;
  private wantGun: WeaponId = "pistol";
  private strafeDir = 1;
  private strafeUntil = 0;
  private plant = false;
  private aimDown = false;
  /** `still`: stop and fire from a standstill, so the shot matches its predicted landing (kit-fetching launches). */
  private launch: { yaw: number; until: number; pitch: number; still?: boolean } | null = null;
  private gunSince = -1;
  private gunBlockedUntil = 0;
  private roam: Vec3 | null = null;
  private roamUntil = 0;
  /** A level waypoint (botNav.ts) toward the goal when the straight walk is blocked, re-planned each decision. */
  private via: { to: Vec3 | null; goal: Vec3; until: number } | null = null;
  private readonly wobble: [number, number, number, number];
  /** Persona: the pickup it is walking to (a kit weapon or a health pack) and since when, and pickups given up on. */
  private gear: { pos: Vec3; key: string; since: number } | null = null;
  /** Where the Sniper King camps: a perch (launch onto it), a corner, or right where it stood. */
  private camp: { pos: Vec3; perch: Perch | null; corner: boolean; since: number; pad?: { pos: Vec3; pitch: number } } | null = null;
  private readonly campBlocked = new Set<string>();
  private readonly gearBlocked = new Map<string, number>();
  /** Persona: this decision's rolls for its craft (raise the shield or scope, try a trick). */
  private guard = false;
  private trick = false;
  /** Persona: the grenade pitch that lands on the target, re-solved each decision. */
  private grenadePitch: number | null = null;
  /** Hunting a Gatling Copter flyer with homing rockets (set each step), and it is above the blast's reach. */
  private flyerShot = false;
  private flyerAbove = false;

  constructor(private readonly t: Tuning, readonly me: number, readonly skill: BotSkill, seed: number,
    readonly persona: PersonaId | null = null) {
    this.rand = rng(seed * 7919 + me * 104729 + BOT_SKILLS.indexOf(skill) * 31);
    // two slow drifts per axis, at rates and phases of their own: a hand on a mouse, not a sine wave
    this.wobble = [0.7 + this.rand() * 0.6, this.rand() * 6.28, 0.9 + this.rand() * 0.7, this.rand() * 6.28];
    this.debug.persona = persona;
  }

  private get craft(): PersonaCraft | null {
    return this.persona ? PERSONA_DATA[this.persona].craft[this.skill] : null;
  }

  private get k() {
    return this.t.bot.skills[this.skill];
  }

  think(sim: YeetSim): BotOutput {
    const now = sim.time;
    const pl = sim.players[this.me];
    this.remember(sim, now);
    if (!pl || pl.dead > 0 || pl.tumbling > 0 || pl.stun > 0) {
      this.state = this.debug.state = "recover";
      this.launch = null;
      if (pl?.dead > 0) this.camp = null; // a respawn starts somewhere else: pick a new spot
      this.seenSince = -1;
      // a bot presses SPAWN every step it is down: it comes back the moment the button unlocks
      return { input: { ...NO_INPUT, spawn: pl?.dead > 0 }, dYaw: 0, dPitch: 0 };
    }
    const eye = v3(pl.pos.x, pl.pos.y + this.t.player.eyeHeight, pl.pos.z);
    const target = this.nearestOpponent(sim, pl);
    const tp = target >= 0 ? sim.players[target] : null;
    this.flyerShot = this.rocketsForFlyer(pl, tp);
    const visible = !!tp && this.canSee(sim, eye, tp, this.flyerShot);
    if (visible && tp) {
      if (this.seenSince < 0) this.seenSince = now;
      this.lastSeen = { pos: { ...tp.pos }, t: now };
    } else {
      this.seenSince = -1;
    }
    const seen = target >= 0 ? this.perceived(target, now) : null;
    const dist = seen ? Math.hypot(seen.pos.x - pl.pos.x, seen.pos.z - pl.pos.z) : Infinity;
    this.flyerAbove = this.flyerShot && !!tp && tp.pos.y - pl.pos.y > this.t.projectile.rocket.blast.radius;

    if (now >= this.nextDecision) {
      this.nextDecision = now + this.t.bot.decideEvery;
      this.decide(sim, pl, visible, dist, now);
      this.grenadePitch = this.persona && visible && seen && pl.weapon === "grenade" ? this.solveGrenade(sim, eye, seen.pos) : null;
    }

    // where to go and where to look
    const goal = this.goalFor(sim, pl, seen, dist, now);
    let look = seen && visible ? lookAngles(eye, v3(seen.pos.x, seen.pos.y + CHEST, seen.pos.z)) : null;
    if (!look && goal) look = { yaw: Math.atan2(-(goal.x - pl.pos.x), -(goal.z - pl.pos.z)), pitch: 0 };
    if (!look) look = { yaw: pl.yaw, pitch: 0 };
    if (this.persona && look && seen && visible) look = this.personaLook(pl, eye, seen, dist, look);

    const input: YeetInput = { ...NO_INPUT };
    if (this.flyerShot && visible) this.launch = null;
    let gun = this.flyerShot ? "rocket" : this.wantGun;
    let firing = false;
    const settling = !!this.launch?.still;
    if (this.launch) {
      // the launch: Boomstick, aimed away from the goal and down; fire once lined up, then fly
      gun = "shotgun";
      look = { yaw: this.launch.yaw, pitch: this.launch.pitch };
      const lined = Math.abs(wrap(look.yaw - pl.yaw)) < LAUNCH_ALIGN && Math.abs(look.pitch - pl.pitch) < LAUNCH_ALIGN;
      const stopped = !this.launch.still || Math.hypot(pl.vel.x, pl.vel.z) <= PLANT_SPEED;
      if (lined && stopped && pl.weapon === "shotgun" && pl.cooldown <= 0 && pl.mag.shotgun > 0 && pl.reloading === 0 && pl.onGround) {
        input.firePressed = true; // over water, the footing check below can still call it off
        this.launch = null;
      } else if (now > this.launch.until) {
        this.launch = null;
      }
    } else if (visible && seen && (this.flyerShot ? pl.weapon === "rocket" :
      this.state === "engage" || this.state === "retreat" || this.state === "camp")) {
      firing = this.shouldFire(pl, look, dist, now);
    }
    this.debug.launching = !!this.launch || input.firePressed;

    // weapon switch (a key press, like a player's 1-4)
    if (pl.weapon !== gun && pl.owned.includes(gun)) input.select = INPUT_WEAPONS.indexOf(gun);

    // aim: turn toward the look target with this difficulty's hands
    const k = this.k;
    const w = this.wobble;
    const wob = this.launch ? 0 : k.wobble;
    const wantYaw = look.yaw + wob * Math.sin(w[0] * now + w[1]);
    const wantPitch = clamp(look.pitch + wob * 0.6 * Math.sin(w[2] * now + w[3]), -this.t.player.maxPitch, this.t.player.maxPitch);
    const dt = this.t.step;
    const maxTurn = k.turnRate * dt;
    const yawErr = wrap(wantYaw - pl.yaw);
    const pitchErr = wantPitch - pl.pitch;
    const dYaw = clamp(yawErr * Math.min(1, k.aimGain * dt), -maxTurn, maxTurn);
    const dPitch = clamp(pitchErr * Math.min(1, k.aimGain * dt), -maxTurn, maxTurn);
    this.debug.aimError = Math.hypot(yawErr, pitchErr);

    // fire: semi-auto guns need a press, the Gatling is held
    if (firing && !input.firePressed) {
      if (this.t.weapons[pl.weapon === "shield" ? "pistol" : pl.weapon].auto) input.fireHeld = true;
      else input.firePressed = true;
      input.aiming = this.aimDown;
    } else if (this.aimDown && visible && (pl.weapon === "sniper" || pl.weapon === "pistol")) {
      input.aiming = true;
    }
    if (this.persona && (this.state === "engage" || this.state === "retreat" || this.state === "camp") && visible && seen) {
      this.personaButtons(pl, input, dist, Math.abs(wrap(look.yaw - pl.yaw)), now);
    }

    // move: steer toward the goal (planting the feet for a heavy shot, if this bot does that)
    const holdStill = this.plant && visible && (pl.weapon === "shotgun" || pl.weapon === "sniper") && this.state === "engage";
    if (goal && !holdStill && !settling) {
      const steer = this.steer(sim, pl, goal);
      if (steer) {
        const keys = keysFor(steer.dx, steer.dz, pl.yaw);
        input.moveX = keys.moveX;
        input.moveZ = keys.moveZ;
        input.jump = steer.jump;
      }
      const far = Math.hypot(goal.x - pl.pos.x, goal.z - pl.pos.z) > 8;
      input.sprint = k.sprint && far && (this.state === "hunt" || this.state === "gun" || this.state === "gear" || this.state === "camp");
      // the sword guy runs at you (a sprinting shield bash hits harder)
      if (this.persona === "sword" && k.sprint && this.state === "engage" && dist > 6) input.sprint = true;
    }
    if (holdStill && input.firePressed && Math.hypot(pl.vel.x, pl.vel.z) > PLANT_SPEED && pl.onGround) {
      input.firePressed = false; // still sliding: wait a moment so the shot does not tumble it
    }
    // Retreat and strafe are checked in world space too: backing away from an enemy must not mean backing into water.
    if (sim.level.water && pl.onGround) {
      const safe = (x: number, z: number) => solidGround(sim, x, z, pl.pos.y + 0.7);
      const yaw = pl.yaw + dYaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const dx = Math.cos(yaw) * input.moveX + fx * input.moveZ, dz = -Math.sin(yaw) * input.moveX + fz * input.moveZ;
      if (!safe(pl.pos.x + dx * 2.5 + pl.vel.x * 0.25, pl.pos.z + dz * 2.5 + pl.vel.z * 0.25)) {
        const retreat = sim.level.spawns?.filter((p) => safe(p.x, p.z)).sort((a, b) => Math.hypot(a.x - pl.pos.x, a.z - pl.pos.z) - Math.hypot(b.x - pl.pos.x, b.z - pl.pos.z))[0] ?? sim.level.spawn;
        // a unit direction: keysFor clamps each key, so a raw 10 m delta would skew toward where it faces
        const rx = retreat.x - pl.pos.x, rz = retreat.z - pl.pos.z, rd = Math.max(1e-6, Math.hypot(rx, rz));
        const keys = keysFor(rx / rd, rz / rd, yaw);
        input.moveX = keys.moveX; input.moveZ = keys.moveZ; input.sprint = false; input.jump = false;
        // Still sliding above run speed? Keys there only air-steer (and add speed), so it cannot turn: let go and
        // friction drops it to walking speed in a step, where the feet stop it at once (sim.ts move).
        if (Math.hypot(pl.vel.x, pl.vel.z) > this.t.player.runSpeed) { input.moveX = 0; input.moveZ = 0; }
        // A recoil-heavy shot near the edge can be as dangerous as walking backwards.
        input.firePressed = false; input.fireHeld = false; this.launch = null;
        // the Gatling is across water (Shark Island's is on a platform): walking cannot reach it, so drop it now
        if (this.state === "gun") { this.gunBlockedUntil = now + GUN_COOLDOWN; this.gunSince = -1; }
        if (this.state === "gear" && this.gear) { this.gearBlocked.set(this.gear.key, now + GEAR_COOLDOWN); this.gear = null; }
      }
    }
    if (sim.level.water) this.keepFooting(sim, pl, input, pl.yaw + dYaw, pl.pitch + dPitch);

    this.debug.state = this.state;
    this.debug.target = target;
    this.debug.visible = visible;
    this.debug.goal = goal;
    if (pl.weapon === "shield" && !this.persona) input.aiming = false; // offensive shield use is the hip Pea Pistol
    input.heal = pl.hp < this.t.player.hp && pl.healthUses > 0 && pl.healCooldown === 0 && pl.healing === 0;
    if (this.flyerShot && visible && pl.weapon === "rocket" && input.firePressed) input.rocketTarget = target;
    return { input, dYaw, dPitch };
  }

  /**
   * On a level with water: drop a jump or shot whose motion would end in the sea (botFooting.ts). The jump is
   * judged first; a shot on the same step is then an air shot (the sim jumps before it shoots), with air recoil.
   */
  private keepFooting(sim: YeetSim, pl: PlayerState, input: YeetInput, yaw: number, pitch: number): void {
    const jumpVel = { ...pl.vel, y: Math.max(pl.vel.y, this.t.player.jumpSpeed) };
    // A hop while still sliding fast (after a shot's kick) turns friction's stop into a flight off the shore.
    if (input.jump && pl.onGround && !bodyLanding(sim, pl.pos, jumpVel, false)) input.jump = false;
    const jumping = input.jump && pl.onGround;
    // the Kaboomerax grenade slash is no shot: it leaps forward (sim.ts grenadeSlash), so judge the leap instead
    if (pl.weapon === "axe" && input.slashHeld && input.firePressed) {
      const f = aimDir(yaw, 0), a = this.t.axe;
      if (!bodyLanding(sim, pl.pos, { x: f.x * a.leap, y: Math.max(pl.vel.y, 0) + a.leapUp, z: f.z * a.leap }, false)) {
        input.slashHeld = false;
        input.firePressed = false;
      }
      return;
    }
    // Any shot (a launch, recoil away from an enemy inland, a mid-air shot's doubled kick) must leave it on land.
    if ((input.firePressed || input.fireHeld) && !shotLanding(sim, pl.pos, jumping ? jumpVel : pl.vel, yaw, pitch,
      pl.weapon, input.aiming, pl.onGround && !jumping)) {
      input.firePressed = false;
      input.fireHeld = false;
      this.launch = null;
      // a big-kick gun at the shore would never fire: fall back to the light Pea Pistol so it still fights
      if (pl.weapon !== "pistol" && pl.owned.includes("pistol")) this.wantGun = "pistol";
    }
  }

  // ---- perception ------------------------------------------------------------------
  private remember(sim: YeetSim, now: number): void {
    const keep = this.k.reaction + 0.2;
    sim.players.forEach((p, i) => {
      if (i === this.me) return;
      let h = this.history.get(i);
      if (!h) this.history.set(i, (h = []));
      h.push({ t: now, pos: { ...p.pos }, vel: { ...p.vel } });
      while (h.length > 2 && h[1].t <= now - keep) h.shift();
    });
  }

  /** Where it believes player i is: where they were `reaction` s ago (hard leads by that much). */
  private perceived(i: number, now: number): Snap | null {
    const h = this.history.get(i);
    if (!h || h.length === 0) return null;
    const at = now - this.k.reaction;
    let s = h[0];
    for (const x of h) if (x.t <= at) s = x;
    if (!this.k.lead) return s;
    const lag = now - s.t;
    return { t: s.t, vel: s.vel, pos: v3(s.pos.x + s.vel.x * lag, s.pos.y + s.vel.y * lag * 0.5, s.pos.z + s.vel.z * lag) };
  }

  /** A player up in a Gatling Copter: the one target a homing rocket is for (the Boomstick cannot reach it). */
  private copterFlyer(p: PlayerState): boolean {
    return p.weapon === "copter" && !p.onGround && p.dead === 0 && p.sharkT === 0;
  }

  /** The King Explosion with a rocket in hand and a copter flyer in homing range: it hunts that player first. */
  private rocketsForFlyer(pl: PlayerState, p: PlayerState | null): boolean {
    if (this.persona !== "boom" || !p || !pl.owned.includes("rocket") || !this.copterFlyer(p)) return false;
    return Math.hypot(p.pos.x - pl.pos.x, p.pos.z - pl.pos.z) <= this.t.projectile.rocket.homing.range;
  }

  private nearestOpponent(sim: YeetSim, pl: PlayerState): number {
    let best = -1;
    let bestD = Infinity;
    sim.players.forEach((p, i) => {
      if (i === this.me || p.dead > 0) return;
      // a flyer in range outranks anyone nearer: 1000 m is a head start no ground player can match
      const d = Math.hypot(p.pos.x - pl.pos.x, p.pos.z - pl.pos.z) - (this.rocketsForFlyer(pl, p) ? 1000 : 0);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  private canSee(sim: YeetSim, eye: Vec3, p: PlayerState, ignoreDistance = false): boolean {
    const to = v3(p.pos.x - eye.x, p.pos.y + CHEST - eye.y, p.pos.z - eye.z);
    const d = Math.hypot(to.x, to.y, to.z);
    if ((!ignoreDistance && d > this.t.bot.sightRange) || d < 1e-3) return d < 1e-3;
    const dir = v3(to.x / d, to.y / d, to.z / d);
    return rayArena(sim.arena, eye, dir, d) >= d - 0.3;
  }

  // ---- decision ----------------------------------------------------------------------
  private decide(sim: YeetSim, pl: PlayerState, visible: boolean, dist: number, now: number): void {
    const k = this.k;
    const hp = pl.hp / this.t.player.hp;
    const gatlingRange = sim.level.id.startsWith("industrial") ? this.t.bot.industrialGatlingRange : this.t.bot.gatlingRange;
    const gatling = sim.pickups.find((p) => p.weapon === "copter" && !p.taken
      && Math.hypot(p.pos.x - pl.pos.x, p.pos.z - pl.pos.z) <= gatlingRange);
    const gear = this.persona ? this.gearGoal(sim, pl, visible, dist, now) : null;
    if (k.retreatHp > 0 && hp < k.retreatHp && visible && dist < 12) this.state = "retreat";
    else if (gear) this.state = "gear";
    else if (this.wantsCamp(sim, pl, visible, dist, now)) this.state = "camp";
    else if (!this.persona && k.gatling && gatling && !pl.owned.includes("copter") && (!visible || dist > 16) && now >= this.gunBlockedUntil) this.state = "gun";
    else if (visible) this.state = "engage";
    else this.state = "hunt";
    // a Gatling on a roof the bot cannot reach must not hold it at the wall all match
    if (this.state !== "gun") this.gunSince = -1;
    else if (this.gunSince < 0) this.gunSince = now;
    else if (now - this.gunSince > GUN_PATIENCE) { this.gunBlockedUntil = now + GUN_COOLDOWN; this.gunSince = -1; this.state = visible ? "engage" : "hunt"; }

    if (this.state === "gear" && gear) {
      if (this.gear?.key !== gear.key) this.gear = { ...gear, since: now };
      else if (now - this.gear.since > GEAR_PATIENCE) { this.gearBlocked.set(gear.key, now + GEAR_COOLDOWN); this.gear = null; this.state = visible ? "engage" : "hunt"; }
    } else this.gear = null;
    if (this.rand() < k.switchSkill || !pl.owned.includes(this.wantGun)) this.wantGun = this.bestGun(pl, dist);
    if (this.flyerShot) this.wantGun = "rocket"; // homing rockets bring a Gatling Copter down; nothing else does
    const craft = this.craft;
    if (craft) { this.guard = this.rand() < craft.guard; this.trick = this.rand() < craft.tricks; }
    if (now >= this.strafeUntil) {
      this.strafeDir = this.rand() < 0.5 ? -1 : 1;
      this.strafeUntil = now + 0.4 + this.rand() * 1.2;
    }
    this.plant = this.rand() < k.plantFeet;
    if (!visible) this.aimDown = this.rand() < k.aimed;

    // travel by recoil: a Boomstick floor launch toward a far goal (personas launch eagerly to fetch their kit)
    // only from below it (on its level: walk the rest) and within pad range (each try flies several predictions)
    const below = this.camp?.perch && pl.pos.y < this.camp.perch.pos.y - 1
      && Math.hypot(this.camp.perch.pos.x - pl.pos.x, this.camp.perch.pos.z - pl.pos.z) <= 16;
    const perch = this.state === "camp" && below && !this.atCamp(pl) ? this.camp!.perch : null;
    const launchRate = this.state === "gear" && craft ? craft.gearLaunch : k.launch;
    if (perch && !this.launch && pl.onGround && pl.owned.includes("shotgun") && pl.mag.shotgun > 0) {
      // up to the perch: from its launch pad (or anywhere a launch already lands on its top), stop and fire
      const away = Math.atan2(perch.pos.x - pl.pos.x, perch.pos.z - pl.pos.z);
      const pad = this.camp!.pad;
      const onPad = pad && Math.hypot(pad.pos.x - pl.pos.x, pad.pos.z - pl.pos.z) <= CAMP_ARRIVE;
      const pitch = this.perchLaunchPitch(sim, pl.pos, perch, away) ?? (onPad ? pad.pitch : null);
      if (pitch !== null) this.launch = { yaw: away, until: now + LAUNCH_TIMEOUT, pitch, still: true };
    }
    if (!this.launch && (this.state === "hunt" || this.state === "gun" || this.state === "gear") && pl.onGround
        && pl.owned.includes("shotgun") && pl.mag.shotgun > 0 && this.rand() < launchRate * this.t.bot.decideEvery * 10) {
      const goal = this.goalFor(sim, pl, null, dist, now);
      const flat = goal ? Math.hypot(goal.x - pl.pos.x, goal.z - pl.pos.z) : 0;
      // ...or a mostly vertical pop onto a ledge just ahead that a jump cannot reach (a roof, the crusher)
      const ledge = goal && goal.y - pl.pos.y > this.t.player.jumpSpeed ** 2 / (2 * this.t.gravity) && flat > 1.5 && flat < this.t.bot.launchFrom;
      // the push is opposite the aim: face away from the goal to fly toward it
      const away = goal ? Math.atan2(goal.x - pl.pos.x, goal.z - pl.pos.z) : 0;
      if (goal && this.state === "gear") {
        // fetching kit: only a launch predicted to come down near the pickup (a flat-out launch overshoots ~15 m)
        const pitch = this.gearLaunchPitch(sim, pl, goal, away, flat);
        if (pitch !== null) this.launch = { yaw: away, until: now + LAUNCH_TIMEOUT, pitch, still: true };
      } else if (goal && (flat >= this.t.bot.launchFrom || ledge)) {
        this.launch = { yaw: away, until: now + LAUNCH_TIMEOUT, pitch: ledge ? LAUNCH_UP_PITCH : LAUNCH_PITCH };
      }
    }
  }

  /**
   * The Boomstick pitch whose launch (shotLanding: kick, hop, flight, slide) settles nearest a pickup at `goal`, or
   * null when none is worth it: it must land within GEAR_LAUNCH_LAND of the pickup and save GEAR_LAUNCH_GAIN m of
   * walking. Steeper aims go higher and shorter, so the scan trades distance for a softer arc.
   */
  private gearLaunchPitch(sim: YeetSim, pl: PlayerState, goal: Vec3, away: number, flat: number): number | null {
    if (flat < GEAR_LAUNCH_GAIN) return null;
    // shallow to steep: the first arc that comes down close enough is the quickest trip
    for (let pitch = GEAR_LAUNCH_FLAT; pitch >= LAUNCH_UP_PITCH; pitch -= 0.075) {
      const land = shotLanding(sim, pl.pos, { x: 0, y: 0, z: 0 }, away, pitch, "shotgun", false, true); // fired standing still
      if (!land) continue;
      const miss = Math.hypot(land.x - goal.x, land.z - goal.z);
      if (miss <= GEAR_LAUNCH_LAND && flat - miss >= GEAR_LAUNCH_GAIN) return pitch;
    }
    return null;
  }

  /**
   * Sniper King with its Spin Doctor camps (unless someone is close enough to fight). Keeps a spot, and gives up one
   * it cannot reach in CAMP_PATIENCE: a perch, then a corner, then right where it is.
   */
  private wantsCamp(sim: YeetSim, pl: PlayerState, visible: boolean, dist: number, now: number): boolean {
    if (this.persona !== "sniper" || !pl.owned.includes("sniper") || (visible && dist < CAMP_FIGHT)) return false;
    if (this.camp && this.atCamp(pl)) this.camp.since = now; // patience counts time spent failing to get there
    else if (this.camp && now - this.camp.since > CAMP_PATIENCE) {
      if (this.camp.perch) this.campBlocked.add(perchKey(this.camp.perch));
      const next = this.camp.perch ? corner(sim, pl.pos, CAMP_CORNER) : null;
      this.camp = next ? { pos: next, perch: null, corner: true, since: now } : { pos: { ...pl.pos }, perch: null, corner: false, since: now };
    }
    if (!this.camp) {
      // the nearest perches it can launch onto (a pad on its floor); a perch with no pad is skipped for good
      const near = perches(sim)
        .filter((p) => !this.campBlocked.has(perchKey(p)) && Math.hypot(p.pos.x - pl.pos.x, p.pos.z - pl.pos.z) <= CAMP_RANGE)
        .sort((a, b) => Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z) - Math.hypot(b.pos.x - pl.pos.x, b.pos.z - pl.pos.z));
      for (const perch of near.slice(0, CAMP_TRIES)) {
        const pad = pl.owned.includes("shotgun") ? this.launchPad(sim, pl, perch) : null;
        if (pad) { this.camp = { pos: perch.pos, perch, corner: false, since: now, pad }; break; }
        this.campBlocked.add(perchKey(perch));
      }
      if (!this.camp) {
        const spot = corner(sim, pl.pos, CAMP_CORNER);
        this.camp = { pos: spot ?? { ...pl.pos }, perch: null, corner: !!spot, since: now };
      }
    }
    return true;
  }

  private atCamp(pl: PlayerState): boolean {
    const c = this.camp;
    return !!c && pl.onGround && Math.hypot(c.pos.x - pl.pos.x, c.pos.z - pl.pos.z) <= CAMP_ARRIVE && Math.abs(pl.pos.y - c.pos.y) < 0.5;
  }

  /** The flattest Boomstick pitch (fired standing still at `from`) that lands on the perch's top near its spot, or null. */
  private perchLaunchPitch(sim: YeetSim, from: Vec3, perch: Perch, away: number): number | null {
    for (let pitch = GEAR_LAUNCH_FLAT; pitch >= -1.5; pitch -= 0.05) { // finer than kit launches: a narrow band clears a ledge's edge
      const land = shotLanding(sim, from, { x: 0, y: 0, z: 0 }, away, pitch, "shotgun", false, true);
      if (land && Math.abs(land.y - perch.pos.y) < 0.3 && Math.hypot(land.x - perch.pos.x, land.z - perch.pos.z) <= CAMP_LAND) return pitch;
    }
    return null;
  }

  /**
   * A floor spot (the bot's own floor height) 3-15 m from the perch, nearest the bot first, from which a standing
   * launch lands on the perch's top: where to walk before launching. Null when none of the PAD_TRIES nearest works.
   * Cached per arena, perch and floor (the answer never changes; the search runs moveBody flights, so it is costly).
   */
  private launchPad(sim: YeetSim, pl: PlayerState, perch: Perch): { pos: Vec3; pitch: number } | null {
    const floor = Math.round(pl.pos.y * 10) / 10;
    let cache = PAD_CACHE.get(sim.arena);
    if (!cache) PAD_CACHE.set(sim.arena, cache = new Map());
    const key = `${perchKey(perch)}@${floor}`;
    if (cache.has(key)) return cache.get(key) ?? null;
    const spots: { pos: Vec3; d: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (let r = 3; r <= 15; r += 2) {
        const pos = v3(perch.pos.x + Math.sin(a) * r, floor, perch.pos.z + Math.cos(a) * r);
        if (!solidGround(sim, pos.x, pos.z, floor + 0.05)) continue;
        if (sim.arena.boxes.some((b) => b.min.y < floor + 1.6 && b.max.y > floor + 0.1
          && b.min.x <= pos.x + 0.4 && b.max.x >= pos.x - 0.4 && b.min.z <= pos.z + 0.4 && b.max.z >= pos.z - 0.4)) continue; // inside something
        spots.push({ pos, d: Math.hypot(pos.x - pl.pos.x, pos.z - pl.pos.z) });
      }
    }
    spots.sort((p, q) => p.d - q.d);
    let found: { pos: Vec3; pitch: number } | null = null;
    for (const { pos } of spots.slice(0, PAD_TRIES)) {
      const pitch = this.perchLaunchPitch(sim, pos, perch, Math.atan2(perch.pos.x - pos.x, perch.pos.z - pos.z));
      if (pitch !== null) { found = { pos, pitch }; break; }
    }
    cache.set(key, found);
    return found;
  }

  /** The gun this bot would pick for a fight at this range (from the guns it owns). */
  private bestGun(pl: PlayerState, dist: number): WeaponId {
    const kit = this.kitFor(pl, dist);
    if (kit) return kit.weapon;
    const r = this.t.bot.ranges;
    const owns = (w: WeaponId) => pl.owned.includes(w) && BOT_GUNS.includes(w);
    if (dist < r.shotgun && owns("shotgun")) return "shotgun";
    if (dist < 30 && owns("copter")) return "copter";
    if (dist < r.pistol && owns("pistol")) return "pistol";
    if (owns("sniper")) return "sniper";
    return owns("pistol") ? "pistol" : pl.weapon;
  }

  private goalFor(sim: YeetSim, pl: PlayerState, seen: Snap | null, dist: number, now: number): Vec3 | null {
    const k = this.k;
    if (this.state === "gun") {
      const g = sim.pickups.find((p) => p.weapon === "copter" && !p.taken);
      if (g) return g.pos;
    }
    if (this.state === "gear" && this.gear) return this.gear.pos;
    if (this.state === "camp" && this.camp) {
      if (this.atCamp(pl)) return null; // there: hold still
      // below a perch: to its launch pad first (on the perch's own level, walk the rest)
      const pad = this.camp.pad;
      return pad && pl.pos.y < this.camp.pos.y - 0.5 ? pad.pos : this.camp.pos;
    }
    if ((this.state === "engage" || this.state === "retreat") && seen) {
      const dx = seen.pos.x - pl.pos.x;
      const dz = seen.pos.z - pl.pos.z;
      const d = Math.max(0.01, Math.hypot(dx, dz));
      const hold = (this.persona ? this.kitFor(pl, d, pl.weapon)?.hold : undefined)
        ?? this.t.bot.hold[pl.weapon as keyof typeof this.t.bot.hold] ?? 10;
      // in or out along the line to the target, plus a side-step
      const radial = this.state === "retreat" ? -1 : clamp((d - hold) / 4, -1, 1);
      const side = this.strafeDir * k.strafe;
      const mx = (dx / d) * radial + (-dz / d) * side;
      const mz = (dz / d) * radial + (dx / d) * side;
      return v3(pl.pos.x + mx * 4, pl.pos.y, pl.pos.z + mz * 4);
    }
    if (this.lastSeen && now - this.lastSeen.t < this.t.bot.eyeMemory) return this.lastSeen.pos;
    // nothing to chase: roam between the places a player would check (spawns, pickups, the middle)
    if (!this.roam || now > this.roamUntil || Math.hypot(this.roam.x - pl.pos.x, this.roam.z - pl.pos.z) < 2) {
      const spots: Vec3[] = [v3(0, 0, 0), ...(sim.level.spawns ?? [sim.level.spawn]), ...sim.pickups.map((p) => p.pos)];
      this.roam = spots[Math.floor(this.rand() * spots.length) % spots.length];
      this.roamUntil = now + 4 + this.rand() * 3;
    }
    void dist;
    return this.roam;
  }

  // ---- action --------------------------------------------------------------------------
  /** Fire now? `want` is where it means to look (the chest; a persona's rocket or grenade aim). */
  private shouldFire(pl: PlayerState, want: { yaw: number; pitch: number }, dist: number, now: number): boolean {
    const w = this.t.weapons[pl.weapon === "shield" ? "pistol" : pl.weapon];
    if (!(this.persona ? PERSONA_GUNS : BOT_GUNS).includes(pl.weapon)) return false;
    if (now - this.seenSince < this.k.reaction) return false; // still taking in what it just saw
    // rockets and grenades have no hitscan range: the persona's kit says how far it lobs them
    const range = this.flyerShot && pl.weapon === "rocket" ? this.t.projectile.rocket.homing.range
      : w.range > 0 ? w.range : this.kitFor(pl, dist, pl.weapon)?.max ?? 0;
    if (pl.cooldown > 0 || pl.reloading > 0 || pl.mag[pl.weapon === "shield" ? "pistol" : pl.weapon] <= 0 || dist > range) return false;
    const pitch = this.flyerShot ? clamp(want.pitch, -this.t.player.maxPitch, this.t.player.maxPitch) : want.pitch;
    const err = Math.hypot(wrap(want.yaw - pl.yaw), pitch - pl.pitch);
    const cone = this.k.fireCone * Math.atan2(HALF_WIDTH, Math.max(1, dist));
    return err < cone;
  }

  // ---- persona ------------------------------------------------------------------------
  /**
   * The kit entry for this range (only weapons it owns), or for `weapon` alone. No band fits (between two)? The owned
   * entry whose band is nearest. Null without a persona or with none of its kit in hand.
   */
  private kitFor(pl: PlayerState, dist: number, weapon?: WeaponId): KitEntry | null {
    if (!this.persona) return null;
    const kit = PERSONA_DATA[this.persona].kit.filter((e) => pl.owned.includes(e.weapon) && (!weapon || e.weapon === weapon));
    const gap = (e: KitEntry) => Math.max(0, e.min - dist, dist - e.max);
    return kit.find((e) => gap(e) === 0) ?? [...kit].sort((a, b) => gap(a) - gap(b))[0] ?? null;
  }

  /** A pickup worth walking to: a health pack when hurt and out of heals, else the nearest kit weapon it lacks. */
  private gearGoal(sim: YeetSim, pl: PlayerState, visible: boolean, dist: number, now: number): { pos: Vec3; key: string } | null {
    const craft = this.craft!;
    const near = (want: (w: WeaponId | "health") => boolean) => sim.pickups
      .map((p, i) => ({ p, key: `${p.weapon}@${i}`, d: Math.hypot(p.pos.x - pl.pos.x, p.pos.z - pl.pos.z) }))
      .filter(({ p, key, d }) => want(p.weapon) && !p.taken && !p.disabled && d <= craft.gearRange && now >= (this.gearBlocked.get(key) ?? 0))
      .sort((a, b) => a.d - b.d)[0];
    if (pl.hp / this.t.player.hp < craft.healthSeek && pl.healthUses === 0 && (!visible || dist > 6)) {
      const pack = near((w) => w === "health");
      if (pack) return { pos: pack.p.pos, key: pack.key };
    }
    if (visible && dist < 16) return null; // mid-fight: fight with what it has
    // the nearest kit weapon it lacks (a player grabs what is close first, not the far one on its wish list)
    const missing = PERSONA_DATA[this.persona!].kit.map((e) => e.weapon).filter((w) => !pl.owned.includes(w));
    const pick = near((w) => missing.includes(w as WeaponId));
    return pick ? { pos: pick.p.pos, key: pick.key } : null;
  }

  /** Where a persona looks to hit with the gun in hand: rockets at the feet (with lead), grenades along their arc. */
  private personaLook(pl: PlayerState, eye: Vec3, seen: Snap, dist: number, look: { yaw: number; pitch: number }): { yaw: number; pitch: number } {
    const blade = GUNBLADES.includes(pl.weapon) && dist <= this.bladeRange(pl.weapon) * 1.5;
    // a flyer: the chest, led by its flight; the rocket homes in over the last stretch
    if (pl.weapon === "rocket" && this.flyerShot) {
      const lag = Math.hypot(seen.pos.x - eye.x, seen.pos.y - eye.y, seen.pos.z - eye.z) / this.t.projectile.rocket.speed;
      return lookAngles(eye, v3(seen.pos.x + seen.vel.x * lag, seen.pos.y + CHEST + seen.vel.y * lag, seen.pos.z + seen.vel.z * lag));
    }
    if (pl.weapon === "rocket" || (pl.weapon === "axe" && !blade)) {
      const lag = dist / this.t.projectile.rocket.speed;
      return lookAngles(eye, v3(seen.pos.x + seen.vel.x * lag, seen.pos.y + 0.2, seen.pos.z + seen.vel.z * lag));
    }
    if (pl.weapon === "grenade" && this.grenadePitch !== null) return { yaw: look.yaw, pitch: this.grenadePitch };
    return look;
  }

  /** The hip-throw pitch whose grenade lands nearest `at` (grenadeAim.ts flies the real arc), or null if none is close. */
  private solveGrenade(sim: YeetSim, eye: Vec3, at: Vec3): number | null {
    const yaw = Math.atan2(-(at.x - eye.x), -(at.z - eye.z));
    let best: { pitch: number; miss: number } | null = null;
    for (let pitch = -0.3; pitch <= 1.0; pitch += 0.1) {
      const path = grenadeLanding(sim.arena, eye, aimDir(yaw, pitch), this.t, false);
      const end = path[path.length - 1];
      if (!end) continue;
      const miss = Math.hypot(end.x - at.x, end.z - at.z);
      if (!best || miss < best.miss) best = { pitch, miss };
    }
    return best && best.miss < 4 ? best.pitch : null;
  }

  private bladeRange(w: WeaponId): number {
    return w === "reaper" ? this.t.reaper.slash.range : w === "sakura" ? this.t.sakura.slash.range : w === "axe" ? this.t.axe.slash.range : 0;
  }

  /** The persona's own buttons on top of plain shooting: blades, the shield, explosives kept outside their blast. */
  private personaButtons(pl: PlayerState, input: YeetInput, dist: number, yawErr: number, now: number): void {
    const w = pl.weapon;
    // Reaper's Kick flips a player's whole view for flipTime; they find the target again before the next shot. The
    // bot's aim never spins, so it waits the same (2026-12-17 playtest: it fired on the bare 0.7 s cooldown)
    if (w === "reaper" && now - pl.lastShotAt < this.t.reaper.flipTime + this.k.reaction + FLIP_REAIM) {
      input.firePressed = false;
      input.fireHeld = false;
    }
    const reacted = now - this.seenSince >= this.k.reaction;
    const ready = reacted && yawErr < SLASH_ARC && pl.slashCd === 0;
    const reach = this.bladeRange(w);
    if (w === "shield") {
      const bash = this.t.shield.bash.reach;
      if (ready && dist <= bash * SLASH_REACH) { input.slash = true; input.firePressed = false; input.aiming = false; }
      else if (this.guard && dist > bash) { input.aiming = true; input.firePressed = false; } // raised: no shooting
      return;
    }
    if (GUNBLADES.includes(w) && dist <= reach * SLASH_REACH) {
      input.firePressed = false;
      input.fireHeld = false;
      if (w === "axe" && this.trick && reacted && pl.grenadeCd <= 0 && pl.axeGrenades > 0 && pl.axeGrenadeReload === 0) {
        input.slashHeld = true; // F held + fire: the grenade slash, a leap through them
        input.firePressed = true;
      } else if (ready) input.slash = true;
      return;
    }
    // the Sakura: a shot during a swing's recovery lunges into the next cut
    if (w === "sakura" && this.trick && reacted && pl.slashRecover > 0 && dist < 6 && pl.mag.sakura > 0) input.firePressed = true;
    // never inside its own blast; the Kaboomerax's rocket only from the shoulder (from the hip it goes into its feet)
    if ((w === "rocket" || w === "axe") && dist < this.t.projectile.rocket.blast.radius + BLAST_MARGIN && !(w === "rocket" && this.flyerAbove)) input.firePressed = false;
    if (w === "grenade" && (dist < this.t.projectile.grenade.blast.radius + BLAST_MARGIN || this.grenadePitch === null)) input.firePressed = false;
    if (w === "grenade") input.aiming = false; // the pitch was solved for a hip throw
    if (w === "axe" && input.firePressed) input.aiming = true;
    if (w === "sniper" && this.guard) input.aiming = true;
  }

  /** The direction to walk toward `goal`, turned away from walls; jump when a low wall is in the way. */
  private steer(sim: YeetSim, pl: PlayerState, target: Vec3): { dx: number; dz: number; jump: boolean } | null {
    const goal = this.route(sim, pl, target);
    let dx = goal.x - pl.pos.x;
    let dz = goal.z - pl.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.6) return null;
    dx /= d;
    dz /= d;
    const probe = Math.min(this.t.bot.probe, d);
    const blocked = (ax: number, az: number, h: number) =>
      rayArena(walkable(sim.arena), v3(pl.pos.x, pl.pos.y + h, pl.pos.z), v3(ax, 0, az), probe) < probe - 0.05;
    if (!blocked(dx, dz, LOW_PROBE)) return { dx, dz, jump: false };
    const hop = this.t.player.jumpSpeed ** 2 / (2 * this.t.gravity) - HOP_MARGIN;
    if (!blocked(dx, dz, hop) && pl.onGround) return { dx, dz, jump: true }; // a low wall the jump clears: hop it
    for (const a of AVOID) {
      const c = Math.cos(a * this.strafeDir);
      const s = Math.sin(a * this.strafeDir);
      const ax = dx * c - dz * s;
      const az = dx * s + dz * c;
      if (!blocked(ax, az, LOW_PROBE)) return { dx: ax, dz: az, jump: false };
    }
    return { dx, dz, jump: pl.onGround };
  }

  /** The level's waypoint toward `goal` when walls stand in the way (maps without waypoints: the goal itself). */
  private route(sim: YeetSim, pl: PlayerState, goal: Vec3): Vec3 {
    const nav = sim.level.nav;
    if (!nav?.length) return goal;
    const v = this.via;
    const reached = v?.to && Math.hypot(v.to.x - pl.pos.x, v.to.z - pl.pos.z) < 1.2;
    // a plan (including "walk straight": to = null) holds until the next decision, the goal moves or the point is reached
    if (!v || reached || sim.time >= v.until || Math.hypot(v.goal.x - goal.x, v.goal.z - goal.z) > 3) {
      this.via = { to: nextWaypoint(sim.arena, nav, pl.pos, goal), goal: { ...goal }, until: sim.time + this.t.bot.decideEvery };
    }
    return this.via?.to ?? goal;
  }
}
