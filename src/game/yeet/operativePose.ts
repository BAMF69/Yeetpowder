// ---------------------------------------------------------------------------
// operativePose.ts
// Purpose : The third-person operative's poses as numbers, from what the player is doing: standing ready, running,
//           aiming, airborne, the Boomstick fling (legs thrown up as you fly), tumbling (limbs flailing), the hero
//           landing (one knee down, a fist on the ground) and knocked out (limp starfish). operative.ts applies them.
//           Also (2026-11-22, so you can read other players): the head and body follow the look up and down, the
//           legs tuck through a Reaper's Kick flip (the world spins the whole figure), and a gunblade slash sweeps
//           the blade across the body.
// Usage   : const t = targetPose(input, timeSeconds)   // joint angles (rad) and where the gun is held (m)
//           inputFromPlayer(pl, simTime, aim, kneel01) // PlayerState -> PoseInput
// Notes   : No three.js: pure maths, unit tested (tests/operativePose.test.ts). Angles follow the rig in
//           operative.ts: limbs hang along -Y; rotation.x < 0 swings a limb forward (+Z), a knee or elbow bends with
//           rotation.x > 0 (shin back) or < 0 (forearm forward); rotation.z > 0 swings a limb toward +X, which is
//           the figure's LEFT (it faces +Z). The gun holder is in torso space, metres, facing +Z (right hand at -X).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { BODY_MOTION, hitPush, koAge, koCause, koSeed, type HitPush, type KoCause } from "../../core/yeet/bodyMotion";
import type { PlayerState } from "../../core/yeet/sim";
import { getUpSeconds } from "../../core/yeet/operatorMoves";
import { firearmId, TUNING, type WeaponId } from "../../core/yeet/tuning";
import type { WeaponAnimationState } from "./gunModels";
import { koPose } from "./koPose";

export interface PoseInput extends WeaponAnimationState {
  /** A gameplay move with its own grip preset. */
  gripState?: string;
  /** The grip editor keeps the shield pistol visible while its transform is being edited. */
  previewShieldPistol?: boolean;
  reloadWristPreview?: { track: string; at: number; source: boolean };
  weapon: WeaponId | null;
  /** Horizontal speed, m/s. */
  speed: number;
  onGround: boolean;
  /** 0 (hip) .. 1 (aimed down the sights). */
  aim: number;
  /** Look pitch, rad (+ looks up). */
  pitch: number;
  /** 0..1: the Boomstick launch fling. */
  fling: number;
  /** 0..1: thrown backwards (recoil or a hit): hands and feet trail out in front. Missing = 0. */
  blown?: number;
  tumbling: boolean;
  dead: boolean;
  /** 0..1: how deep into the hero landing kneel. */
  kneel: number;
  /** 0..1 through a Reaper's Kick flip (tucks the legs; the world turns the figure), 0 = none. */
  flip?: number;
  /** 0..1 through a gunblade slash (a forehand sweep, right to left), 0 = none. */
  slash?: number;
  /** Reaper's Kick has an enemy hooked: the gunblade turns on its side (as in first person). */
  hook?: boolean;
  healing?: boolean;
  /** Progress of the current weapon reload (zero when idle). */
  reload?: number;
  /** Six-Shot Sakura's reversed hold in the grip preview. */
  stance?: boolean;
  /** Which way you move, relative to where you face (rad, 0 = forward, + = to your left): the leg clips. */
  moveAngle?: number;
  /** Getting up after a tumble: which get-up (operatorMoves.ts GET_UPS) and how long into it (s). */
  getUp?: { id: number; elapsed: number };
  /** Vertical speed (m/s, + up): the airborne pose, and how hard the landing is. Missing = one fixed air pose, no squash. */
  vy?: number;
  /** Knocked out by what, how long ago, and (from FigureMotion.finish) how the body lies. Missing = the plain starfish. */
  ko?: { cause: KoCause; age: number; seed: number; down?: number; back?: boolean };
  /** 0..1: how squashed by a landing (set by operative.ts for the leg clips). */
  squash?: number;
  /** The newest hit taken, as a push in the body's own frame: the flinch. */
  hit?: HitPush;
}

export type V3 = [number, number, number];

export interface PoseTargets {
  /** Forward lean of the torso (rad, + leans forward) and its twist (rad). */
  lean: number;
  twist: number;
  /** Head tilt (rad, + looks up). */
  head: number;
  /** Left then right leg: hip angles and knee bend (+ bends the shin back). */
  legs: [{ hip: V3; knee: number }, { hip: V3; knee: number }];
  /** Where the gun is held (torso space) and its turn; null hides it (knocked out). */
  gun: { pos: V3; rot: V3 } | null;
  /** The left arm: on the gun's foregrip, or posed freely (shoulder angles, elbow bend: - bends forward). */
  leftArm: "fore" | { shoulder: V3; elbow: number };
  /** The right arm: on the gun's grip, or posed freely (when the gun is hidden). */
  rightArm: "grip" | { shoulder: V3; elbow: number };
  /** The left hand has let go of the gun (thrown): ignore any saved grip for it. */
  loose?: boolean;
}

/** Pose numbers (presentation only: gameplay never reads them). */
export const POSE = {
  hookRoll: Math.PI / 2, // Reaper's Kick hooking: the gunblade on its side
  runStride: 0.65, // thigh swing (rad) at full run
  runRate: 1.9, // stride radians per metre travelled
  runFull: 6, // m/s that counts as a full run
  ready: { pos: [-0.16, 0.2, 0.3] as V3, pitch: -0.35 }, // gun at the hip, barrel down
  axeReady: { pos: [-0.16, 0.42, 0.3] as V3 }, // the Kaboomerax from the hip: held up at chest height (playtest)
  axeAimed: { pos: [-0.22, 0.66, 0.12] as V3 }, // the Kaboomerax aimed: up above the right shoulder (right is -x)
  aimed: { pos: [-0.12, 0.38, 0.36] as V3 }, // gun at the shoulder, barrel along the look
  copter: { pos: [-0.17, -0.02, 0.06] as V3, pitch: 0.04 }, // Gatling: rear handle by the hip
  blade: { pos: [-0.2, 0.16, 0.28] as V3, pitch: 0.55 }, // Sakura: blade up and forward
  fling: { pos: [-0.1, 0.55, 0.32] as V3, pitch: 1.2, thigh: -1.35, knee: 0.35 },
  // blown backwards: folded at the hips, both legs and both arms left behind out in front. from: backward speed (m/s)
  // where it starts (above a run, and sprinting is forward only, so walking back stays a walk); full: ramp above
  // that; release: seconds the pose takes to leave, so the skid to a stop never turns into a backpedal
  blown: { from: 7.5, full: 2.5, release: 0.35,
    // the flail, as first person does it: legs kick out of step, the gun hand waves, the free arm windmills
    flail: { rate: 15, leg: 0.55, knee: 0.55, spread: 0.22, arm: 1.0, gun: 0.13, gunPitch: 0.4, lean: 0.14 }, pos: [-0.1, 0.4, 0.55] as V3, pitch: 0.35, lean: 0.4, thigh: -1.45, knee: 0.2, spread: 0.2, head: 0.15 },
  kneel: { lean: 1.26, back: 0.5, backKnee: 1.55, front: -1.73, frontKnee: 1.73 },
  flail: { rate: 9, arm: 0.9, leg: 0.7 },
  look: { head: 0.7, headMax: 0.75, lean: 0.18 }, // share of the look pitch the head and torso follow
  tuck: { thigh: -1.5, knee: 2.1, lean: 0.35 }, // knees to the chest through a flip
  // a forehand sweep: from the right (-X, rot y < 0) across to the left (+X); the torso turns with it
  slash: { from: -1.5, to: 1.5, x: [-0.42, 0.32], y: 0.36, z: 0.34, twist: 0.55, pitch: 0.15, roll: 1.35 }, // roll lays the blade flat
};

/** Drop of the body root below standing height, given the sim's landing depth in metres. */
export const heroLandingBodyDrop = (depth: number): number => depth * 0.73;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerp3 = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** The joint targets for an input at time t (s; drives the run cycle and the flailing). */
export function targetPose(p: PoseInput, t: number, stridePhase: number): PoseTargets {
  if (p.dead && p.ko) return koPose({ ...p.ko, down: p.ko.down ?? 0, back: p.ko.back ?? true }, t);
  if (p.dead) {
    // limp starfish: arms out, legs apart, the gun dropped
    return {
      lean: -0.1, twist: 0, head: 0,
      legs: [{ hip: [0, 0, 0.45], knee: 0.2 }, { hip: [0, 0, -0.45], knee: 0.25 }],
      gun: null,
      leftArm: { shoulder: [0, 0, 1.35], elbow: -0.2 },
      rightArm: { shoulder: [0, 0, -1.35], elbow: -0.25 },
    };
  }
  const run = p.onGround ? Math.min(1, p.speed / POSE.runFull) : 0;
  const swing = Math.sin(stridePhase) * POSE.runStride * run;
  // knees bend most as each leg passes under you
  const kneeL = (0.15 + Math.max(0, Math.sin(stridePhase + Math.PI / 2)) * 0.9) * run;
  const kneeR = (0.15 + Math.max(0, Math.sin(stridePhase - Math.PI / 2)) * 0.9) * run;
  let legs: PoseTargets["legs"] = [
    { hip: [-swing, 0, 0.04], knee: kneeL + 0.05 },
    { hip: [swing, 0, -0.04], knee: kneeR + 0.05 },
  ];
  let lean = 0.15 * run;
  if (!p.onGround) {
    legs = [{ hip: [-0.5, 0, 0.08], knee: 0.7 }, { hip: [-0.1, 0, -0.08], knee: 1.0 }]; // airborne tuck
    lean = 0.05;
    if (p.vy !== undefined) ({ legs, lean } = airborne(p.vy, t));
    if (p.hit) lean = 0; // knocked off its feet, not jumping: a jump's forward lean would hide the flinch
  }

  // the gun: ready at the hip, raised to the shoulder when aiming; the Gatling low; the Sakura up
  let gunPos: V3 = POSE.ready.pos;
  let pitch = lerp(POSE.ready.pitch, p.pitch, p.aim);
  // Kaboomerax: from the hip the butt points down at the feet (the blade forward); aimed, level over the shoulder
  if (p.weapon === "axe") pitch = lerp(-1.45, p.pitch, p.aim);
  if (p.weapon === "copter") {
    gunPos = POSE.copter.pos;
    pitch = p.onGround ? POSE.copter.pitch + p.pitch * .3 : p.pitch;
    if (!p.onGround) {
      lean = .15 - p.pitch * (1 - POSE.look.lean);
      const swing = Math.sin(stridePhase);
      legs = [
        { hip: [-.4 + swing * .62, 0, .22], knee: .64 + swing * .46 },
        { hip: [-.4 - swing * .62, 0, -.22], knee: .64 - swing * .46 },
      ];
    }
  } else if (p.weapon === "sakura") {
    gunPos = POSE.blade.pos;
    pitch = POSE.blade.pitch;
  } else if (p.weapon === "axe") {
    gunPos = lerp3(POSE.axeReady.pos, POSE.axeAimed.pos, p.aim); // hip: held up high; aimed: up above the right shoulder
  } else {
    gunPos = lerp3(POSE.ready.pos, POSE.aimed.pos, p.aim);
  }
  let gunYaw = 0;
  if (p.stance && p.weapon === "sakura") gunYaw = -Math.PI * 0.85;
  let gunRoll = 0;
  let twist = 0;
  // a gunblade slash: the blade sweeps across, right to left, the shoulders turning with it
  const sl = p.slash ?? 0;
  if (sl > 0 && (p.weapon === "reaper" || p.weapon === "sakura" || p.weapon === "axe")) {
    const s = POSE.slash;
    const e = sl * sl * (3 - 2 * sl);
    gunYaw = lerp(s.from, s.to, e);
    gunPos = [lerp(s.x[0], s.x[1], e), s.y, s.z];
    pitch = s.pitch;
    twist = lerp(-s.twist, s.twist, e);
    gunRoll = s.roll;
  }
  // Reaper's Kick hooking: the gunblade rolled a quarter turn counter-clockwise as its holder sees it (the gun
  // points along +Z, away from them, so that is a negative roll here; first person's is positive)
  if (p.hook && p.weapon === "reaper") gunRoll -= POSE.hookRoll;
  const oneHanded = p.weapon === "pistol" || p.weapon === "sakura";
  let leftArm: PoseTargets["leftArm"] = oneHanded ? { shoulder: [-0.15 - swing * 0.6, 0, 0.12], elbow: -0.35 } : "fore";

  // off the ground the free hand goes out for balance, and higher the faster you drop
  if (!p.onGround && p.vy !== undefined && leftArm !== "fore") {
    const falling = Math.min(1, Math.max(0, -p.vy / BODY_MOTION.air.fall));
    leftArm = { shoulder: [lerp(-0.45, -0.2, falling), 0, lerp(0.75, 1.9, falling) + Math.sin(t * BODY_MOTION.air.pedal.rate) * 0.3 * falling], elbow: -0.4 };
  }

  // Boomstick launch: the gun and arms thrown up, the legs swing up in front as you fly
  if (p.fling > 0) {
    gunPos = lerp3(gunPos, POSE.fling.pos, p.fling);
    pitch = lerp(pitch, POSE.fling.pitch, p.fling);
    legs = legs.map((l) => ({
      hip: [lerp(l.hip[0], POSE.fling.thigh, p.fling), l.hip[1], l.hip[2]] as V3,
      knee: lerp(l.knee, POSE.fling.knee, p.fling),
    })) as PoseTargets["legs"];
    lean = lerp(lean, -0.2, p.fling);
  }

  // thrown backwards: this takes over from the run, the airborne tuck and the fling (not the Gatling's flight)
  const blown = p.weapon === "copter" ? 0 : p.blown ?? 0;
  let loose = false;
  if (blown > 0) {
    const w = POSE.blown;
    gunPos = lerp3(gunPos, w.pos, blown);
    pitch = lerp(pitch, w.pitch, blown);
    legs = legs.map((l, i) => ({
      hip: [lerp(l.hip[0], w.thigh + (i === 0 ? -0.12 : 0.12), blown), l.hip[1], lerp(l.hip[2], i === 0 ? w.spread : -w.spread, blown)] as V3,
      knee: lerp(l.knee, w.knee, blown),
    })) as PoseTargets["legs"];
    lean = lerp(lean, w.lean, blown);
    // nothing holds still while you fly: each limb on its own beat
    const f = w.flail;
    const wave = (mult: number, phase: number) => Math.sin(t * f.rate * mult + phase) * blown;
    legs = legs.map((l, i) => ({
      hip: [l.hip[0] + wave(1, i * Math.PI) * f.leg, l.hip[1], l.hip[2] + wave(0.7, i * 2.1) * f.spread] as V3,
      knee: Math.max(0, l.knee + (0.5 * blown + wave(1.25, 1.3 + i * Math.PI)) * f.knee),
    })) as PoseTargets["legs"];
    gunPos = [gunPos[0] + wave(0.8, 0.6) * f.gun * 0.5, gunPos[1] + wave(1.15, 0) * f.gun, gunPos[2] + wave(0.9, 2) * f.gun * 0.6];
    pitch += wave(1.05, 1) * f.gunPitch;
    lean += wave(0.55, 0.4) * f.lean;
    // the left hand lets go and windmills
    if (blown > 0.5) {
      leftArm = { shoulder: [-1.5 + wave(1.1, 2.4) * f.arm, 0, 0.55 + wave(0.85, 0.9) * f.arm * 0.6], elbow: -0.45 + wave(1.3, 0) * 0.45 };
      loose = true;
    }
  }

  // a Reaper's Kick flip: knees to the chest and back out again
  const fl = p.flip ?? 0;
  if (fl > 0 && fl < 1) {
    const k = Math.sin(Math.PI * fl);
    const u = POSE.tuck;
    legs = legs.map((l, i) => ({
      hip: [lerp(l.hip[0], u.thigh, k), l.hip[1], i === 0 ? 0.12 : -0.12] as V3,
      knee: lerp(l.knee, u.knee, k),
    })) as PoseTargets["legs"];
    lean = lerp(lean, u.lean, k);
  }

  // the look: the head tilts most of the way, the torso a little (not while flailing or down on a knee)
  let head = Math.max(-POSE.look.headMax, Math.min(POSE.look.headMax, p.pitch * POSE.look.head));
  lean -= p.pitch * POSE.look.lean;
  head = lerp(head, POSE.blown.head, blown);

  // tumbling: everything flails (the body's head-over-heels spin is the world's)
  if (p.tumbling) {
    const f = POSE.flail;
    const a = Math.sin(t * f.rate);
    const b = Math.sin(t * f.rate * 1.3 + 1);
    legs = [{ hip: [-0.6 + a * f.leg, 0, 0.35], knee: 0.6 + b * 0.4 }, { hip: [-0.2 - a * f.leg, 0, -0.35], knee: 0.5 - b * 0.4 }];
    leftArm = { shoulder: [-1.2 + b * f.arm, 0, 1.0 + a * 0.4], elbow: -0.5 };
    gunPos = [-0.25 + a * 0.08, 0.45 + b * 0.1, 0.2];
    pitch = 0.6 + a * 0.5;
    lean = -0.15;
    head = 0;
  }

  // the hero landing: back knee down, front foot planted, the free fist on the ground
  if (p.kneel > 0) {
    const k = POSE.kneel;
    const n = p.kneel;
    legs = [
      { hip: [lerp(legs[0].hip[0], k.front, n), 0, 0.06], knee: lerp(legs[0].knee, k.frontKnee, n) },
      { hip: [lerp(legs[1].hip[0], k.back, n), 0, -0.06], knee: lerp(legs[1].knee, k.backKnee, n) },
    ];
    lean = lerp(lean, k.lean, n);
    if (oneHanded) leftArm = { shoulder: [lerp(-0.15, -0.55, n), 0, 0.15], elbow: -0.1 };
    gunPos = lerp3(gunPos, [-0.22, 0.2, 0.32], n);
    pitch = lerp(pitch, k.lean + 0.05, n); // counter the torso's lean to keep the blade clear of the floor
    head = lerp(head, 0, n);
  }

  if (p.healing) return { lean, twist, head, legs, gun: null,
    leftArm: { shoulder: [-1.1, 0, 0.15], elbow: -1.1 }, rightArm: { shoulder: [-1.1, 0, -0.15], elbow: -1.1 } };
  return { lean, twist, head, legs, gun: { pos: gunPos, rot: [pitch, gunYaw, gunRoll] }, leftArm, rightArm: "grip", loose };
}

/**
 * Legs and lean off the ground by vertical speed: driving off one leg on the way up, tucked at the top, reaching for
 * the floor on the way down, and running on nothing in a long fall.
 */
export function airborne(vy: number, t: number): { legs: PoseTargets["legs"]; lean: number } {
  const A = BODY_MOTION.air;
  const up = Math.min(1, Math.max(0, vy / A.rise)), falling = Math.min(1, Math.max(0, -vy / A.fall));
  const pose = (tuck: number, rise: number, fall: number) => lerp(lerp(tuck, rise, up), fall, falling);
  const pedal = falling * falling, s = Math.sin(t * A.pedal.rate), c = Math.cos(t * A.pedal.rate);
  return {
    lean: pose(0.12, 0.2, 0.02),
    legs: [
      { hip: [pose(-0.75, -1.0, -0.45) + s * A.pedal.leg * pedal, 0, pose(0.08, 0.06, 0.16)], knee: Math.max(0, pose(1.0, 1.15, 0.45) + c * A.pedal.knee * pedal) },
      { hip: [pose(-0.2, 0.4, -0.15) - s * A.pedal.leg * pedal, 0, pose(-0.08, -0.05, -0.16)], knee: Math.max(0, pose(1.05, 0.5, 0.5) - c * A.pedal.knee * pedal) },
    ],
  };
}

/** Seconds a Boomstick fling pose lasts after the shot (rise, hold, fall). */
const FLING_TIME = { rise: 0.08, hold: 0.3, fall: 0.35 };

/** 0..1: the launch pose `since` s after a shot (the Boomstick, the Rocket Launcher and the Kaboomerax launch you). */
export function flingAmount(weapon: WeaponId, since: number): number {
  if ((weapon !== "shotgun" && weapon !== "rocket" && weapon !== "axe") || since < 0) return 0; // lastShotAt starts at -99
  const { rise, hold, fall } = FLING_TIME;
  return since < rise ? since / rise : since < rise + hold ? 1 : Math.max(0, 1 - (since - rise - hold) / fall);
}

export function weaponAnimationState(pl: PlayerState): WeaponAnimationState {
  return {
    alternateReload: pl.weapon === "axe" && pl.axeGrenadeReload > 0 ? 1 - pl.axeGrenadeReload / TUNING.axe.grenadeReload : 0,
    grenadeCook: pl.weapon === "grenade" ? pl.grenadeCook : undefined,
  };
}

/** The pose input for a player (their sim state, the sim's clock, how far they aim, the hero-landing kneel 0..1). */
/** How far through its slash a blade is (0..1), `since` seconds after the slash; 0 when not slashing. */
export function slashProgress(weapon: WeaponId, since: number): number {
  const duration = weapon === "sakura" ? TUNING.sakura.slash.recovery : weapon === "reaper" ? TUNING.reaper.slash.cooldown : weapon === "axe" ? TUNING.axe.slash.cooldown : 0;
  return duration && since >= 0 && since < duration ? since / duration : 0;
}

/** `players` (with this state in its own slot) adds what only the others know: the flinch's direction, a blade or a bullet. */
export function inputFromPlayer(pl: PlayerState, simTime: number, aim: number, kneel: number, players: readonly PlayerState[] = [pl], slot = Math.max(0, players.indexOf(pl))): PoseInput {
  const all = players[slot] === pl ? players : players.map((p, i) => (i === slot ? pl : p));
  return {
    weapon: pl.weapon,
    ...weaponAnimationState(pl),
    stance: pl.weapon === "sakura" && pl.stance,
    slash: slashProgress(pl.weapon, simTime - pl.lastSlashAt),
    speed: Math.hypot(pl.vel.x, pl.vel.z),
    onGround: pl.onGround,
    aim: pl.weapon === "shield" ? Number(pl.shielding || pl.slamAir || pl.slamLand) : aim,
    healing: pl.healing > 0,
    reload: pl.reloading > 0 ? 1 - pl.reloading / TUNING.weapons[firearmId(pl.weapon)].reload : 0,
    pitch: pl.slamAir || pl.slamLand ? -Math.PI / 2 : pl.pitch,
    fling: flingAmount(pl.weapon, simTime - pl.lastShotAt),
    blown: blownBack(pl.vel.x, pl.vel.z, pl.yaw),
    tumbling: pl.tumbling > 0,
    dead: pl.dead > 0,
    ko: pl.dead > 0 ? { cause: koCause(all, slot, simTime), age: koAge(pl), seed: koSeed(pl, slot) } : undefined,
    hit: hitPush(all, slot, simTime),
    vy: pl.vel.y,
    kneel,
    hook: pl.weapon === "reaper" && pl.hook >= 0,
    moveAngle: moveAngle(pl.vel.x, pl.vel.z, pl.yaw),
    // the sim may still count a get-up down for a knocked out player: the body stays down.
    // getUp/getUpId are missing from a state sent by an older build: no get-up then
    getUp: pl.dead <= 0 && (pl.getUp ?? 0) > 0 && (pl.getUpId ?? -1) >= 0 ? { id: pl.getUpId, elapsed: Math.max(0, getUpSeconds(pl.getUpId) * (1 - pl.getUp / (pl.getUpLength ?? getUpSeconds(pl.getUpId)))) } : undefined,
  };
}

/** 0..1: how hard a body is being thrown backwards, from its velocity against the way it faces. */
export function blownBack(vx: number, vz: number, yaw: number): number {
  const back = Math.sin(yaw) * vx + Math.cos(yaw) * vz; // forward is (-sin yaw, -cos yaw)
  return Math.max(0, Math.min(1, (back - POSE.blown.from) / POSE.blown.full));
}

/** The blown-back amount a figure shows this frame: it follows a new throw at once and leaves over `release`. Going
 * forwards again (a new launch the other way), knocked out or tumbling ends it at once. */
export function blownHold(held: number, p: PoseInput, dt: number): number {
  const forwards = p.speed > 2 && Math.abs(p.moveAngle ?? 0) < Math.PI / 2;
  if (p.dead || p.tumbling || forwards) return 0;
  return Math.max(p.blown ?? 0, held - dt / POSE.blown.release);
}

/** The direction of a ground velocity relative to a yaw (rad, 0 = forward, + = to the left). Forward is
 * (-sin yaw, -cos yaw) on x/z (the sim's aim), left is (-cos yaw, sin yaw). */
export function moveAngle(vx: number, vz: number, yaw: number): number {
  const fwd = -Math.sin(yaw) * vx - Math.cos(yaw) * vz;
  const left = -Math.cos(yaw) * vx + Math.sin(yaw) * vz;
  return Math.hypot(fwd, left) < 1e-6 ? 0 : Math.atan2(left, fwd);
}
