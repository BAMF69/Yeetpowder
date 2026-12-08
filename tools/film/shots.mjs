// ---------------------------------------------------------------------------
// shots.mjs
// Purpose : The sizzle reel's takes: one staged fight per move, filmed by tools/film/capture.mjs. Imported twice, by
//           the capture script (query, length, checks) and by the page (the live functions, through install()).
// Notes   : Yaw y looks along (-sin y, -cos y). script/others run every fixed sim step (1/120 s); camera once per
//           output frame. Slow motion is speed() = 0.5 only: one whole sim step a frame, anything finer repeats frames.
//           Ultraslash is not here: its approved footage is locked (captures/film/locked, used by edit.py), only its
//           stamp is re-filmed (ultra_stamp).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5); restaged with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------

import { TUNING } from "../../src/core/yeet/tuning.ts";

const WEST = Math.PI / 2, EAST = -Math.PI / 2;
const v = (x, y, z) => ({ x, y, z });
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

function place(sim, j, pos, yaw, hp = 100) {
  const p = sim.players[j];
  p.pos = { ...pos }; p.vel = v(0, 0, 0); p.yaw = yaw; p.pitch = 0; p.hp = hp; p.spin = 0; p.onGround = true;
}
function arm(f, j, weapon) {
  const p = f.sim.players[j];
  if (!p.owned.includes(weapon)) p.owned.push(weapon);
  p.weapon = weapon;
  // your ammo is on screen in first person, so it is a real full magazine
  p.mag[weapon] = j === 0 ? TUNING.weapons[weapon].mag : Math.max(p.mag[weapon] ?? 0, 6);
  if (j === 0) f.world.give(weapon);
}
/** Puts the cast on their marks: [x, z, yaw, hp] per opponent seat. */
function cast(f, marks) {
  marks.forEach(([x, z, yaw, hp], i) => { place(f.sim, i + 1, v(x, 0, z), yaw, hp ?? 100); arm(f, i + 1, "pistol"); });
}
const aimAt = (sim, from, to, up = 1) => {
  const e = sim.players[from].pos, b = sim.players[to].pos;
  const dx = b.x - e.x, dy = b.y + up - (e.y + 1.55), dz = b.z - e.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
};
/** Opponents watch you and never shoot. */
const watch = (sim, k, j) => ({ aim: aimAt(sim, j, 0, 1.2) });
/** Camera at `pos` looking at `look`, both [x, y, z]. */
function cam(camera, pos, look, fov = 55) {
  camera.position.set(pos[0], Math.max(0.3, pos[1]), pos[2]); camera.lookAt(...look); camera.fov = fov; camera.updateProjectionMatrix();
}
/** A damped copy of a position, so the camera follows without jitter. */
function follow(ctx, key, p, rate) {
  const q = (ctx[key] ??= { x: p.x, y: p.y, z: p.z });
  q.x += (p.x - q.x) * rate; q.y += (p.y - q.y) * rate; q.z += (p.z - q.z) * rate;
  return q;
}

const ALL = ["navy", "samurai-titan", "t-pose-robot", "ninja", "shadow-vanguard", "alien-t-pose"];

// ---- GRENADE SLASH: cleave two, flip forward, the grenade goes off in the ones behind ----------------------------
const GSLASH = {
  query: "level=coliseum&players=6", operators: ALL, expect: "grenadeSlash",
  setup: (f) => {
    place(f.sim, 0, v(0, 0, 3), 0); arm(f, 0, "axe"); f.sim.players[0].axeGrenades = 2; f.world.kick(false);
    cast(f, [[-0.9, 0.9, Math.PI, 100], [1.2, 1.1, Math.PI, 100], [0.2, 9.5, 0, 60], [-2, 10.5, 0, 60], [2.2, 10.8, 0, 60]]);
  },
  script: (sim, k, c) => ({ aim: { yaw: 0, pitch: -0.05 }, input: { slashHeld: k >= 0.2, firePressed: c.once("s", k, 0.35) } }),
  others: watch,
};

// ---- SHIELD BASH: a short sprint down the hall into two of them -----------------------------------------------------
const BASH = {
  query: "level=industrial&players=3&nodummies", operators: ["navy", "samurai-titan", "t-pose-robot"], expect: "vo_bashed",
  setup: (f) => {
    place(f.sim, 0, v(5.5, 0, -3), WEST); arm(f, 0, "shield"); f.world.kick(false);
    cast(f, [[-1.5, -3, EAST, 40], [-2.6, -3.9, EAST, 100]]);
  },
  script: (sim, k, c) => {
    const p = sim.players[0], b = sim.players[1].pos;
    const go = !c.bashed && Math.hypot(p.vel.x, p.vel.z) >= 10.5 && Math.hypot(b.x - p.pos.x, b.z - p.pos.z) < 3.1;
    if (go) c.bashed = true;
    return { aim: c.bashed ? undefined : aimAt(sim, 0, 1, 0.9), input: { moveZ: c.bashed ? 0 : 1, sprint: true, slash: go } };
  },
  others: watch,
};

// ---- BOOM, HEADSHOT: snap the scope onto the head and fire --------------------------------------------------------
const HEAD = {
  query: "level=island-party&players=2&nodummies", operators: ["navy", "shadow-vanguard"], expect: "vo_headshot",
  setup: (f) => {
    place(f.sim, 0, v(12, 0, 18), WEST); arm(f, 0, "sniper"); f.world.kick(false);
    cast(f, [[1, 18, EAST, 40]]);
  },
  script: (sim, k, c) => {
    let aim;
    if (k < 0.75) {
      aim = aimAt(sim, 0, 1, 1.55);
      aim.yaw += lerp(0.11, 0, ease(k / 0.5)) + Math.sin(k * 7) * 0.002; aim.pitch += lerp(-0.05, 0, ease(k / 0.5));
    }
    return { aim, input: { aiming: k < 0.8, firePressed: c.once("s", k, 0.7) } };
  },
  others: (sim, k, j) => (k < 0.7 ? watch(sim, k, j) : {}),
};

// ---- LOOK AT THAT AIR: Boomstick into the floor in the middle of a ring of them ------------------------------------
const AIR = {
  query: "level=coliseum&players=6", operators: ALL, expect: "vo_big_air",
  stamp: { on: "vo_big_air", text: "LOOK AT THAT AIR!" },
  setup: (f) => {
    place(f.sim, 0, v(0, 0, 0), 0); arm(f, 0, "shotgun"); f.world.kick(false);
    cast(f, [[-3.4, -2.4, 0, 100], [3.2, -2.8, 0, 100], [4, 1.8, 0, 100], [-4.1, 2, 0, 100], [0.4, -4.6, 0, 100]]);
  },
  script: (sim, k, c) => ({ aim: { yaw: 0, pitch: k < 0.55 ? -1.48 : lerp(-1.48, -1.15, ease((k - 0.55) / 0.8)) }, input: { firePressed: c.once("s", k, 0.3) } }),
  others: watch,
};

// ---- YEETREAP: hook, yank, fire ------------------------------------------------------------------------------------
const REAP = {
  query: "level=industrial&players=3&nodummies", operators: ["navy", "t-pose-robot", "ninja"], expect: "vo_yeetreap",
  setup: (f) => {
    place(f.sim, 0, v(3, 0, -3), WEST); arm(f, 0, "reaper"); f.world.kick(false);
    cast(f, [[1.2, -3, EAST, 100], [-3.5, -1.6, EAST, 100]]);
  },
  script: (sim, k, c) => ({
    aim: k < 0.8 ? aimAt(sim, 0, 1, 0.9) : undefined,
    input: { slash: c.once("h", k, 0.15), slashHeld: k >= 0.15 && k < 0.82, firePressed: c.once("s", k, 0.8) },
  }),
  others: (sim, k, j) => (k < 0.8 ? watch(sim, k, j) : {}),
};

// ---- GATLING COPTER: straight up over a crowd, raining on them -----------------------------------------------------
const COPTER = {
  query: "level=coliseum&players=6", operators: ALL, expect: "vo_gatling_copter",
  stamp: { at: 16, text: "GATLING COPTER!" },
  setup: (f) => {
    place(f.sim, 0, v(0, 0, 3), 0); arm(f, 0, "copter"); f.world.kick(false);
    cast(f, [[-1.9, 1.8, 0, 8], [1.8, 1.4, 0, 8], [1.4, 4.8, 0, 8], [-1.5, 4.9, 0, 8], [0.1, 0.9, 0, 8]]);
  },
  script: (sim, k, c) => {
    if (c.once("say", k, 0.1)) c.f.world.announce("gatling_copter");
    if (k < 0.2) return { aim: { yaw: 0, pitch: lerp(-0.2, -1.4, ease(k / 0.2)) } };
    // walk the stream from head to head, steep enough to keep climbing
    const up = sim.players.map((q, n) => n).filter((n) => n && sim.players[n].hp > 0);
    const n = up.length ? up[Math.floor(k / 0.22) % up.length] : 1;
    const want = aimAt(sim, 0, n, 0.9), p = sim.players[0];
    // ease onto each target: a snapping aim jerks the first-person view and reads as a stutter
    const turn = Math.atan2(Math.sin(want.yaw - c.yaw), Math.cos(want.yaw - c.yaw));
    c.yaw = c.yaw === undefined || Number.isNaN(turn) ? p.yaw : c.yaw + turn * 0.045;
    c.pitch = (c.pitch ?? -1.4) + (Math.min(want.pitch, -0.95) - (c.pitch ?? -1.4)) * 0.045;
    return { aim: { yaw: c.yaw, pitch: c.pitch }, input: { fireHeld: true } };
  },
  others: (sim, k, j) => {
    const aim = aimAt(sim, j, 0, 1);
    aim.yaw += j % 2 ? 0.22 : -0.22; // they fire up at the flying maniac and miss
    return { aim, input: { firePressed: (k * 1.6 + j * 0.37) % 1.1 < 0.011 } };
  },
};

// ---- ULTRASLASH: only its stamp, with the locked take's own timing, to lay over the approved footage -----------------
const ULTRA = {
  query: "level=island-party&players=2&nodummies", operators: ["navy", "navy"], expect: "vo_ultraslash", stampOnly: true,
  setup: (f) => { place(f.sim, 0, v(9, 0, 18), WEST); arm(f, 0, "sakura"); f.world.kick(false); cast(f, [[0, 18, EAST, 100]]); },
  script: (sim, k, c) => ({ aim: k < 0.9 ? aimAt(sim, 0, 1, 0.6) : undefined, input: { slash: c.once("a", k, 0.2), slashHeld: k >= 0.2 && k < 0.66, firePressed: c.once("s", k, 0.5) } }),
  others: (sim, k, j) => (k < 0.64 ? watch(sim, k, j) : {}),
};

/** Half speed for `n` output frames from the first frame the sound or game event `cue` has happened. */
const slowOn = (cue, delay, n) => (i, ctx, f) => {
  if (ctx.slowFrom === undefined && [...f.sounds, ...f.events].some((s) => s[1].startsWith(cue))) ctx.slowFrom = i + delay;
  return ctx.slowFrom !== undefined && i >= ctx.slowFrom && i < ctx.slowFrom + n ? 0.5 : 1;
};

export const SHOTS = {
  // from in front and low: the flip comes at the lens, the grenade goes up behind it
  gslash_tp: { ...GSLASH, frames: 190, view: "third", speed: slowOn("grenadeSlash", 8, 36), camera: (c, sim, k, x) => {
    const p = follow(x, "a", sim.players[0].pos, 0.2), back = ease((k - 0.45) / 0.6);
    cam(c, [lerp(3.2, 2.2, back), lerp(0.9, 1.3, back), Math.min(p.z - 4.6, -2)], [p.x * 0.6, 1.2 + p.y * 0.6, p.z + lerp(0, 4, back)], lerp(60, 66, back)); } },
  bash_fp: { ...BASH, frames: 160 },
  bash_tp: { ...BASH, frames: 170, view: "third", speed: slowOn("vo_bashed", 4, 30), camera: (c, sim, k, x) => {
    const p = sim.players[0].pos, b = follow(x, "a", sim.players[1].pos, 0.2);
    cam(c, [Math.min(-5, b.x - 3.4), 0.7, -1.3], [lerp(p.x, b.x, 0.8), 1.1, -3.2], 62); } },
  head_fp: { ...HEAD, frames: 120, aim: true },
  head_tp: { ...HEAD, frames: 170, view: "third", speed: slowOn("vo_headshot", 2, 54), camera: (c, sim, k, x) => {
    const b = follow(x, "a", sim.players[1].pos, 0.12);
    cam(c, [b.x + 2.6 - ease(k / 2) * 0.8, 0.7, b.z + 3], [b.x - 0.2, 0.9 + b.y * 0.8, b.z], 52); } },
  // starts on the floor, then rides up beside them looking down on the ring
  air_tp: { ...AIR, frames: 150, view: "third", camera: (c, sim, k, x) => {
    const p = sim.players[0].pos, up = ease((k - 0.45) / 0.7);
    cam(c, [p.x + lerp(2.9, 1.5, up), lerp(0.45, p.y + 2.1, ease((k - 0.3) / 0.35)), p.z + lerp(4.4, 2.6, up)], [p.x, p.y + lerp(1, -0.2, up), p.z], 68); } },
  air_fp: { ...AIR, frames: 150 },
  reap_fp: { ...REAP, frames: 170 },
  reap_tp: { ...REAP, under: { hide: "HOOKED", when: "YEETREAP" }, frames: 190, view: "third", speed: slowOn("vo_yeetreap", 3, 30), camera: (c, sim, k, x) => {
    const b = follow(x, "a", sim.players[1].pos, 0.3);
    cam(c, [b.x + 2.5, Math.min(0.8 + b.y * 0.75, 3.8), b.z + 2.9], [b.x, 0.9 + b.y * 0.95, b.z], 60); } },
  copter_tp: { ...COPTER, frames: 220, view: "third", camera: (c, sim, k) => {
    const p = sim.players[0].pos, a = 0.6 + k * 0.9, up = ease((k - 0.25) / 0.7);
    cam(c, [p.x + Math.sin(a) * lerp(4, 2.6, up), p.y + lerp(0.2, 2.3, up), p.z + Math.cos(a) * lerp(4, 2.6, up)], [p.x, p.y + lerp(0.8, -0.5, up), p.z], 70); } },
  copter_fp: { ...COPTER, frames: 220 },
  ultra_stamp: { ...ULTRA, frames: 140 },
};

/** What other take files (socialShots.mjs) stage their sets with. */
export { place, arm, cast, aimAt, watch, cam, follow, ease, lerp, v, ALL, AIR, COPTER };

/** Page side: wires a take to the capture hook. */
export function install(f, id, shots = SHOTS) {
  const shot = shots[id];
  const ctx = { t0: null, done: new Set(), f };
  /** True on the first step at or after `at` seconds into the take. */
  ctx.once = (key, k, at) => { if (k < at || ctx.done.has(key)) return false; ctx.done.add(key); return true; };
  const k = (t) => (ctx.t0 === null ? -1 : t - ctx.t0);
  f.operators = shot.operators ?? [];
  f.names = shot.names ?? [];
  f.view = shot.view ?? "first";
  f.clean = false; // the HUD is on for its stamps; capture.mjs hides everything else
  return {
    start() {
      f.manual = true;
      f.sim.time = 100; f.sim.seed = 4242; // the same clock and dice for both angles of a move
      f.world.quiet(); // one headline stamp per shot, no pickups, no health bars
      shot.setup(f);
      f.script = (sim, t) => (ctx.t0 !== null ? shot.script(sim, k(t), ctx) : {});
      f.others = (sim, t, j) => (ctx.t0 !== null ? shot.others(sim, k(t), j, ctx) : {});
      f.camera = shot.camera ? (camera, sim, t) => shot.camera(camera, sim, Math.max(0, k(t)), ctx) : null;
    },
    roll() { ctx.t0 = f.sim.time; f.sounds.length = 0; f.events.length = 0; f.frame = 0; },
    speed(i) { return shot.speed?.(i, ctx, f) ?? 1; },
  };
}

// ---------------------------------------------------------------------------
// end of shots.mjs
// ---------------------------------------------------------------------------
