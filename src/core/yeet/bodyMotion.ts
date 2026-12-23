// ---------------------------------------------------------------------------
// bodyMotion.ts
// Purpose : How a third-person body moves as a whole, as pure rules every world shares (YeetWorld, ArenaWorld,
//           replays): the knockout flight by cause and the stiff spin that follows it, the landing squash,
//           the flinch from a hit and the lean into speeding up or braking. Presentation only: it reads the sim's
//           state and never writes it.
// Usage   : const b = newBody(); each frame: stepBody(b, input, dt); root height = bodyHeight(b);
//           root rotation = facing(yaw) * rotateX(b.pitch) * rotateZ(b.side)      (game/yeet/figureMotion.ts does it)
//           koCause(players, slot, time) | landSquash(age, strength) | new Flinch() | new Sway()
// Notes   : Why the cause comes from the state and not from the pvpDown event: the state is in every snapshot and
//           replay frame, so live play, split screen, spectators and kill cams all agree, late joiners included.
//           All numbers are in BODY_MOTION. Tests: tests/bodyMotion.test.ts.
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import { getUpSeconds } from "./operatorMoves";
import { TUNING, type WeaponId } from "./tuning";

export type KoCause = "blast" | "bullet" | "bonk" | "slash";

/** Tunables (metres, seconds, radians). */
export const BODY_MOTION = {
  /** The figure's middle above the feet when upright (figures.ts PIVOT), and above the floor when lying. */
  stand: 0.85,
  lie: 0.24,
  /** How fast the drawn height takes to the ground, and leaves it again (s). */
  touchDown: 0.08,
  liftOff: 0.25,
  ko: {
    /** A hit this recent when the knockout came did it; otherwise it was a wall or the scenery (a bonk). */
    recentHit: 0.35, // online the clock runs ahead of the body drawn by the ping and the smoothing, so not tighter
    /** roll: times the sim's head-over-heels rate; side: corkscrew (rad/s); flop: ragdoll weight in the air. */
    causes: {
      blast: { roll: 1.3, side: 3.5, flop: 0.8 },
      bullet: { roll: 0.75, side: 0.8, flop: 0.6 },
      bonk: { roll: 0.5, side: 0, flop: 0.12 }, // stiff as a board: the joke is that nothing bends
      slash: { roll: 0.4, side: 10, flop: 0.6 },
    } satisfies Record<KoCause, { roll: number; side: number; flop: number }>,
    /** Used when the sim gave no tumble roll (rad/s). */
    defaultRoll: 8,
    /** Ragdoll weight in the spin: stiff. */
    groundFlop: 0.08,
    /**
     * From the first touch of the floor until the respawn the body spins stiffly, head over heels, at `rate` (rad/s),
     * reached at `ease` (1/s). BAMF69, 2026-12-23: the spin is how players tell a knockout from a knockdown, which
     * lies still. So a knocked out body never comes to rest.
     */
    spin: { rate: 8, ease: 6, headroom: 0.12 },
    /** The corkscrew straightens out in the spin at this rate (1/s). */
    straighten: 6,
    /** The body hops when it hits the floor: upward speed per m/s of impact above `from`, and what each hop keeps. */
    hop: { from: 4, per: 0.17, max: 2.4, keep: 0.35, stop: 0.5 },
    /** Seen for the first time this long after the knockout: already in the spin. */
    lateBy: 1.2,
  },
  land: {
    /** Fall speed (m/s) where a squash starts, and where it is as deep as it gets (a jump lands at about 7.5). */
    from: 4,
    full: 18,
    drop: [0.05, 0.36], // m the hips sink, light to heavy
    attack: 0.06,
    recover: [0.2, 0.5], // s back up, light to heavy
    lean: 0.42,
    head: 0.3, // the chin comes up as the chest goes down
    running: 0.45, // share of the drop lost at a full run
    fadeRun: 1.6, // how quickly the run clip gives the legs over to the squash
  },
  air: {
    rise: 6, // m/s upward that is a full jump pose
    fall: 11, // m/s downward that is a full falling pose
    pedal: { rate: 11, leg: 0.32, knee: 0.3 }, // a long fall makes the legs run on nothing
  },
  flinch: {
    /** How long after a hit it may still start (s): the state is polled, and remote players are drawn late. */
    window: 0.45,
    stiffness: 190,
    damping: 0.42, // of critical: one visible rebound
    kick: 11, // rad/s on the torso for a strength of 1
    head: -1.15, // the head stays behind the chest, then whips after it
    buckle: 0.5, // how much the knees give, as a landing strength
    limit: 0.5,
    weapon: { pistol: 0.55, copter: 0.3, shotgun: 1, sniper: 1.15, rocket: 1.2, grenade: 1.2, axe: 1.1, reaper: 0.9, sakura: 0.8, shield: 1 } as Partial<Record<WeaponId, number>>,
    other: 0.7,
  },
  sway: {
    follow: 7, // 1/s: how fast the body catches up with its own speed
    perSpeed: 0.034, // rad per m/s it has yet to catch up
    limit: 0.24,
  },
};

export interface KoSource {
  dead: number;
  lastHitAt: number;
  lastHitBy: number;
  lastHitWeapon?: WeaponId;
  lastSlashAt: number;
}

/** Seconds since this player was knocked out (0 while up). */
export const koAge = (p: { dead: number }): number => (p.dead > 0 ? Math.max(0, TUNING.player.respawnAuto - p.dead) : 0);

/** Which way this body lies, of the few there are: fixed for one knockout, the same live and in its replay. */
export const koSeed = (p: { lastHitAt: number }, slot: number): number => slot + Math.abs(Math.round(p.lastHitAt * 7));

/** What knocked player `slot` out, from the state alone. */
export function koCause(players: readonly KoSource[], slot: number, time: number): KoCause {
  const p = players[slot];
  if (!p || time - koAge(p) - p.lastHitAt > BODY_MOTION.ko.recentHit) return "bonk";
  switch (p.lastHitWeapon) {
    case "rocket": case "grenade": return "blast";
    case "shield": case undefined: return "bonk";
    case "axe": case "reaper": case "sakura": {
      // these both cut and shoot: a swing just before the hit means the blade did it
      const by = players[p.lastHitBy];
      const cut = !!by && Math.abs(p.lastHitAt - by.lastSlashAt) < 0.5;
      return cut ? "slash" : p.lastHitWeapon === "axe" ? "blast" : "bullet";
    }
    default: return "bullet";
  }
}

/** Lying still before a get-up: face down (a grenade in the hand) or on the back (a Spin Doctor fall, a shield bash). */
export function lying(p: { dead: number; grenadeRecovery?: boolean; sniperBackFall?: boolean; getUp: number; getUpId: number; onGround: boolean; tumbleAge: number }): "front" | "back" | null {
  if (p.dead > 0) return null;
  if (p.grenadeRecovery && p.getUp > getUpSeconds(p.getUpId)) return "front";
  return p.sniperBackFall && p.onGround && !p.getUp && p.tumbleAge > 0 ? "back" : null;
}

export interface BodyInput {
  dead: boolean;
  tumbling: boolean;
  onGround: boolean;
  /** The sim's head-over-heels rate (rad/s); 0 or missing uses the default. */
  tumbleRoll?: number;
  getUp?: boolean;
  /** Lying still before a get-up (a Spin Doctor fall, a grenade in the hand). */
  lie?: "front" | "back" | null;
  cause?: KoCause;
  /** Seconds since the knockout. */
  koAge?: number;
  /** Which way the sim rolls it over the ground (1 forward, -1 backward), once it has landed. */
  rollDir?: 1 | -1;
  /** Speed along the facing (m/s, + forward), over the ground, and up. */
  forward?: number;
  speed?: number;
  vy?: number;
}

export interface BodyState {
  mode: "up" | "tumble" | "ko" | "lie";
  /** Head over heels (+ forward) and the corkscrew about the chest's axis (rad). */
  pitch: number;
  side: number;
  pitchV: number;
  sideV: number;
  /** Which way a knocked out body goes over: 1 forward, -1 backward. */
  dir: 1 | -1;
  /** Knocked out and has touched the floor: in the stiff spin until the respawn. */
  landed: boolean;
  /** 0 in the air .. 1 on the ground. */
  down: number;
  hop: number;
  hopV: number;
  /** The fastest it has fallen since it left the ground (m/s). */
  fall: number;
}

export const newBody = (): BodyState => ({ mode: "up", pitch: 0, side: 0, pitchV: 0, sideV: 0, dir: 1, landed: false, down: 0, hop: 0, hopV: 0, fall: 0 });

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Advances a body by dt seconds. */
export function stepBody(b: BodyState, p: BodyInput, dt: number): BodyState {
  const K = BODY_MOTION.ko;
  const touching = p.onGround && b.hop <= 0;
  if (p.dead) {
    const how = K.causes[p.cause ?? "bullet"];
    if (b.mode !== "ko") {
      b.dir = p.rollDir ?? ((p.forward ?? 0) > 1 ? 1 : -1); // backwards unless thrown forwards, as sim.rollAway
      b.landed = false; b.hop = 0; b.hopV = 0; b.fall = 0;
      b.sideV = how.side;
      if (b.mode !== "tumble") { b.pitch = 0; b.side = 0; b.down = 0; }
      b.mode = "ko";
      if ((p.koAge ?? 0) > K.lateBy && p.onGround) { b.landed = true; b.pitchV = b.dir * K.spin.rate; b.sideV = 0; b.down = 1; }
    }
    if (p.rollDir) b.dir = p.rollDir;
    if (p.onGround || b.landed) {
      if (!b.landed) {
        b.landed = true;
        b.hopV = clamp((b.fall - K.hop.from) * K.hop.per, 0, K.hop.max);
        b.fall = 0;
      }
      b.pitchV += (b.dir * K.spin.rate - b.pitchV) * (1 - Math.exp(-K.spin.ease * dt));
      b.pitch += b.pitchV * dt;
      b.sideV = 0;
      b.side = Math.atan2(Math.sin(b.side), Math.cos(b.side)) * Math.exp(-K.straighten * dt);
    } else {
      b.pitchV = b.dir * Math.abs(p.tumbleRoll || K.defaultRoll) * how.roll;
      b.pitch += b.pitchV * dt;
      b.fall = Math.max(b.fall, -(p.vy ?? 0));
    }
    b.side += b.sideV * dt;
    if (b.hop > 0 || b.hopV > 0) {
      b.hopV -= TUNING.gravity * dt;
      b.hop += b.hopV * dt;
      if (b.hop <= 0) { b.hop = 0; b.hopV = -b.hopV * K.hop.keep > K.hop.stop ? -b.hopV * K.hop.keep : 0; }
    }
  } else if (p.lie) {
    Object.assign(b, newBody(), { mode: "lie", pitch: p.lie === "front" ? Math.PI / 2 : -Math.PI / 2, down: 1 });
    return b;
  } else if (p.tumbling) {
    if (b.mode !== "tumble") Object.assign(b, newBody(), { mode: "tumble" });
    b.pitch += (p.tumbleRoll || K.defaultRoll) * dt;
  } else {
    // up again. A get-up clip lies the body down itself, so the root stands: a body near lying snaps under the
    // clip's lying pose; a small tilt eases out
    const tilt = Math.atan2(Math.sin(b.pitch), Math.cos(b.pitch));
    const ease = p.getUp && b.mode !== "lie" && Math.abs(tilt) < 1 && Math.abs(tilt) > 1e-3;
    const pitch = ease ? tilt * Math.exp(-25 * dt) : 0;
    Object.assign(b, newBody(), { pitch });
    return b;
  }
  b.down = clamp(b.down + (touching || (b.landed && p.onGround) ? dt / BODY_MOTION.touchDown : -dt / BODY_MOTION.liftOff), 0, 1);
  return b;
}

/** The figure's middle above the sim's feet position: standing height in the air; on the ground, whatever touches it. */
export function bodyHeight(b: BodyState): number {
  const { stand, lie } = BODY_MOTION;
  const upright = Math.abs(Math.cos(b.pitch) * Math.cos(b.side));
  // in the knockout spin the body rides over the floor like a wheel with one spoke: higher as it comes upright,
  // with room for a head or a pair of boots, so nothing goes through the ground
  const tall = stand + (b.landed ? BODY_MOTION.ko.spin.headroom : 0);
  return lerp(stand, lerp(lie, tall, upright), b.down) + b.hop;
}

// ---- landings ------------------------------------------------------------------
/** 0..1: how hard a landing at this fall speed is. */
export const landStrength = (fall: number): number => clamp((fall - BODY_MOTION.land.from) / (BODY_MOTION.land.full - BODY_MOTION.land.from), 0, 1);

/** 0..1: how squashed the body is `age` seconds after landing: down fast, up slower, longer for a harder one. */
export function landSquash(age: number, strength: number): number {
  const L = BODY_MOTION.land;
  if (age < 0 || strength <= 0) return 0;
  if (age < L.attack) return Math.sin((age / L.attack) * Math.PI / 2);
  const k = (age - L.attack) / lerp(L.recover[0], L.recover[1], strength);
  return k >= 1 ? 0 : 1 - k * k * (3 - 2 * k);
}

/** How far the hips sink for a landing of this strength (m). */
export const landDrop = (strength: number): number => strength <= 0 ? 0 : lerp(BODY_MOTION.land.drop[0], BODY_MOTION.land.drop[1], strength);

/** Hip and knee angles that lower the hips by `drop` with the foot still under them (segment lengths in the same unit). */
export function crouch(drop: number, thigh: number, shin: number): { hip: number; knee: number } {
  const d = clamp(thigh + shin - drop, Math.abs(thigh - shin) + 1e-3, thigh + shin);
  const hip = Math.acos(clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1));
  const knee = Math.PI - Math.acos(clamp((thigh * thigh + shin * shin - d * d) / (2 * thigh * shin), -1, 1));
  return { hip, knee };
}

// ---- hits ----------------------------------------------------------------------
/** A push on the body in its own frame: f forward, l to its left, each -1..1, times the strength. */
export interface HitPush { at: number; f: number; l: number; strength: number }

/** The newest hit on player `slot` as a push in that body's own frame; undefined when there is no fresh one. */
export function hitPush(players: readonly (KoSource & { pos: { x: number; z: number }; yaw: number })[], slot: number, time: number): HitPush | undefined {
  const p = players[slot], by = p && players[p.lastHitBy];
  if (!p || !by || by === p || time - p.lastHitAt > BODY_MOTION.flinch.window) return undefined;
  const weapon = p.lastHitWeapon;
  return pushFrom(p.lastHitAt, p, by.pos, (weapon && BODY_MOTION.flinch.weapon[weapon]) ?? BODY_MOTION.flinch.other);
}

/** The same from plain positions (replays keep no more than who and when). */
export function pushFrom(at: number, p: { pos: { x: number; z: number }; yaw: number }, from: { x: number; z: number }, strength: number): HitPush {
  const dx = p.pos.x - from.x, dz = p.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw); // forward (-sin, -cos), left (-cos, sin)
  return { at, f: (-sin * dx - cos * dz) / d, l: (-cos * dx + sin * dz) / d, strength };
}

/** Two damped springs that jolt the chest away from a hit and let it swing back. Added over the pose, aim included. */
export class Flinch {
  f = 0;
  l = 0;
  private vf = 0;
  private vl = 0;
  private last = -Infinity;

  /** Starts a flinch for a hit not seen yet. True when it did. */
  hit(p: HitPush | undefined): boolean {
    if (!p || p.at === this.last) return false;
    this.last = p.at;
    this.vf += p.f * p.strength * BODY_MOTION.flinch.kick;
    this.vl += p.l * p.strength * BODY_MOTION.flinch.kick;
    return true;
  }

  step(dt: number): void {
    const { stiffness: k, damping, limit } = BODY_MOTION.flinch, c = 2 * Math.sqrt(k) * damping;
    const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.vf += (-k * this.f - c * this.vf) * h;
      this.vl += (-k * this.l - c * this.vl) * h;
      this.f = clamp(this.f + this.vf * h, -limit, limit);
      this.l = clamp(this.l + this.vl * h, -limit, limit);
    }
  }

  clear(): void { this.f = this.l = this.vf = this.vl = 0; }
}

// ---- starts and stops ------------------------------------------------------------
/** Leans the body into speeding up and back from braking: it follows its own speed a beat late. */
export class Sway {
  f = 0;
  l = 0;
  private vf = 0;
  private vl = 0;

  /** Speed along the facing and to the left (m/s). Off the ground the lean fades. */
  step(forward: number, left: number, grounded: boolean, dt: number): void {
    const S = BODY_MOTION.sway, k = 1 - Math.exp(-S.follow * dt);
    this.vf += (forward - this.vf) * k;
    this.vl += (left - this.vl) * k;
    const to = (v: number) => grounded ? clamp(v * S.perSpeed, -S.limit, S.limit) : 0;
    const e = 1 - Math.exp(-14 * dt);
    this.f += (to(forward - this.vf) - this.f) * e;
    this.l += (to(left - this.vl) - this.l) * e;
  }

  clear(): void { this.f = this.l = 0; }
}

// ---------------------------------------------------------------------------
// End of bodyMotion.ts
// ---------------------------------------------------------------------------
