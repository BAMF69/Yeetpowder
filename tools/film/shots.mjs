// ---------------------------------------------------------------------------
// shots.mjs
// Purpose : The sizzle reel's takes (tools/film/capture.mjs). One stage, one scripted action per move; a move
//           filmed from two views uses the same script, so the two cut together on the same take frame.
// Notes   : Functions are sent to the page as source (see PAGE below): they see only their arguments, the PAGE
//           helpers and `ctx`. script(sim, t) runs every fixed sim step; camera(cam, sim, t) every output frame.
//           Forward for yaw y is (-sin y, -cos y). Ultraslash is not here: its approved footage is locked
//           (captures/film/locked, used by edit.py).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5); restaged with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------

// Open sand on Shark Island with palms framing the view (picked with tools/film/scout.mjs).
const STAGE = { x: 9, z: 18, yaw: Math.PI / 2 };

function setup(f) {
  const pl = f.sim.player, bot = f.sim.players[1];
  const fx = -Math.sin(ctx.stage.yaw), fz = -Math.cos(ctx.stage.yaw);
  f.world.quiet();
  pl.pos = { x: ctx.stage.x - fx * (ctx.back ?? 0), y: 0, z: ctx.stage.z - fz * (ctx.back ?? 0) };
  pl.yaw = ctx.stage.yaw; pl.pitch = 0; pl.hp = 100; pl.vel = { x: 0, y: 0, z: 0 };
  pl.mag[ctx.weapon] = 99;
  f.world.give(ctx.weapon);
  ctx.home = { ...pl.pos };
  // the stand-in opponent: ahead (and a little aside), or out of the way when the move needs none
  const d = ctx.dist ?? 60, a = pl.yaw + (ctx.side ?? 0);
  ctx.botAt = ctx.dist
    ? { x: pl.pos.x - Math.sin(a) * d, y: 0, z: pl.pos.z - Math.cos(a) * d }
    : { x: pl.pos.x - fx * 14, y: 0, z: pl.pos.z - fz * 14 };
  if (bot) { bot.pos = { ...ctx.botAt }; bot.vel = { x: 0, y: 0, z: 0 }; bot.hp = 100; bot.yaw = pl.yaw + Math.PI; }
  f.clean = false; // the HUD is on for its stamps; capture.mjs hides everything else
  f.rolling = () => { ctx.t0 = -1; ctx.c = null; ctx.bashed = false; if (ctx.say) f.world.announce(ctx.say); };
  f.rolling();
}

const PAGE = {
  clock: (t) => { if (ctx.t0 < 0) ctx.t0 = t; return t - ctx.t0; },
  at: (k, x) => k >= x && k < x + 1 / 120,
  ease: (a, b, u) => { const c = Math.max(0, Math.min(1, u)); return a + (b - a) * c * c * (3 - 2 * c); },
  holdBot: (sim, k) => {
    const bot = sim.players[1];
    if (!bot) return;
    for (const w in bot.mag) bot.mag[w] = 0; // never shoots first
    bot.reloading = 5;
    if (k < (ctx.release ?? 0)) { bot.pos = { ...ctx.botAt }; bot.vel = { x: 0, y: 0, z: 0 }; bot.yaw = ctx.stage.yaw + Math.PI; }
  },
  aimAtBot: (sim, up) => {
    const e = sim.eye(), b = sim.players[1].pos;
    const dx = b.x - e.x, dy = b.y + up - e.y, dz = b.z - e.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  },
};

// LOOK AT THAT AIR: a beat to see the beach, tip the Boomstick down, fire, ride it up looking at your feet.
function airScript(sim, t) {
  const k = clock(t); holdBot(sim, k);
  const pitch = k < 1.1 ? ease(0, -1.45, (k - 0.45) / 0.6) : ease(-1.45, -1.05, (k - 1.6) / 1.2);
  return { aim: { yaw: ctx.stage.yaw, pitch }, input: { firePressed: at(k, 1.15) } };
}

// GATLING COPTER: point down, hold the trigger, climb in a slow turn.
function copterScript(sim, t) {
  const k = clock(t); holdBot(sim, k);
  return { aim: { yaw: ctx.stage.yaw + ease(0, 1.1, (k - 0.8) / 3), pitch: ease(0, -1.35, (k - 0.1) / 0.5) }, input: { fireHeld: k >= 0.55 } };
}

// YEETREAP: hook (hold F), a beat on the hooked enemy, fire.
function reapScript(sim, t) {
  const k = clock(t); holdBot(sim, k);
  const aim = k < 1.2 ? aimAtBot(sim, 0.9) : undefined;
  if (aim) { aim.yaw += Math.sin(k * 4) * 0.02; aim.pitch += Math.sin(k * 6) * 0.008; } // hands are never dead still
  return { aim, input: { slash: at(k, 0.7), slashHeld: k >= 0.7 && k < 1.22, firePressed: at(k, 1.2) } };
}

// BOOM, HEADSHOT: scope up, drift onto the head, hold, fire.
function headshotScript(sim, t) {
  const k = clock(t); holdBot(sim, k);
  let aim;
  if (k < 1.5) {
    aim = aimAtBot(sim, 1.55);
    aim.yaw += ease(0.09, 0, k / 1.1) + Math.sin(k * 7) * 0.0022; aim.pitch += ease(-0.035, 0, k / 1.1) + Math.sin(k * 11) * 0.0012;
  }
  return { aim, input: { aiming: k > 0.15 && k < 1.53, firePressed: at(k, 1.45) } };
}

// SHIELD BASH: sprint in, bash on contact.
function bashScript(sim, t) {
  const k = clock(t); holdBot(sim, k);
  const b = sim.players[1].pos, p = sim.player.pos;
  const fast = Math.hypot(sim.player.vel.x, sim.player.vel.z) >= 10.9;
  const go = !ctx.bashed && fast && Math.hypot(b.x - p.x, b.z - p.z) < 3.2;
  if (go) ctx.bashed = true;
  return { aim: ctx.bashed ? undefined : aimAtBot(sim, 0.9), input: { moveZ: !ctx.bashed && k > 0.35 ? 1 : 0, sprint: true, slash: go } };
}

// ULTRASLASH: only its stamp is filmed, with the locked take's exact timing, to lay over the approved footage.
function ultraScript(sim, t) {
  const k = clock(t); holdBot(sim, k);
  return { aim: k < 0.9 ? aimAtBot(sim, 0.6) : undefined, input: { slash: at(k, 0.2), slashHeld: k >= 0.2 && k < 0.66, firePressed: at(k, 0.5) } };
}

// Third-person director camera: orbit angle `a` from behind (positive swings right), eased dolly, damped follow.
function director(cam, sim, t) {
  const pl = sim.player, bot = sim.players[1];
  ctx.c ??= { t, p: null };
  const k = t - ctx.c.t;
  const who = ctx.watch === "bot" ? bot.pos : pl.pos;
  const mix = ctx.watch === "both" ? 0.5 : 0;
  const want = {
    x: who.x + (bot.pos.x - who.x) * mix,
    y: who.y * (ctx.rise ?? 1) + 1,
    z: who.z + (bot.pos.z - who.z) * mix,
  };
  const aimY = ctx.watch === "bot" ? bot.pos.y + 1 : pl.pos.y + 1;
  const p = ctx.c.p ?? { ...want, ly: aimY };
  const lag = ctx.lag ?? 0.12;
  p.x += (want.x - p.x) * lag; p.y += (want.y - p.y) * lag; p.z += (want.z - p.z) * lag; p.ly += (aimY - p.ly) * 0.35;
  ctx.c.p = p;
  const a = ctx.stage.yaw + ease(ctx.a0, ctx.a1 ?? ctx.a0, k / 3);
  const r = ease(ctx.r0, ctx.r1 ?? ctx.r0, k / 3);
  cam.position.set(p.x + Math.sin(a) * r, Math.max(0.35, p.y + (ctx.h ?? 0.8)), p.z + Math.cos(a) * r);
  cam.lookAt(p.x, ctx.tilt ? p.ly : p.y + (ctx.lookUp ?? 0), p.z);
  cam.fov = ctx.fov ?? 55; cam.updateProjectionMatrix();
}

const helpers = Object.entries(PAGE).map(([n, fn]) => `const ${n} = ${fn};`).join("\n");
const wrap = (fn) => ({ toString: () => `(() => {\n${helpers}\nreturn ${fn};\n})()` });

const take = (id, script, frames, ctx, extra = {}) => ({
  id, query: "level=island-party&bot=easy", frames, preroll: 30, script: wrap(script), setup,
  view: ctx.a0 === undefined ? "first" : "third", camera: ctx.a0 === undefined ? null : wrap(director),
  ctx: { stage: STAGE, ...ctx }, ...extra,
});

const AIR = { weapon: "shotgun" };
const COPTER = { weapon: "copter" };
const REAP = { weapon: "reaper", dist: 1.8, release: 1.21 };
const HEAD = { weapon: "sniper", dist: 11, release: 1.46, back: 3 };
const BASH = { weapon: "shield", dist: 11, release: 9, back: 5 };

export const SHOTS = [
  // ground-level camera that tilts up after the player: the height is the subject
  take("ultra_stamp", ultraScript, 140, { weapon: "sakura", dist: 9, release: 0.64 }, { expect: "vo_ultraslash", stampOnly: true }),
  // ground-level camera that tilts up after the player: the height is the subject
  take("air_tp", airScript, 270, { ...AIR, a0: -1.35, a1: -1.05, r0: 4.2, r1: 3.8, h: -0.2, lag: 0.3, rise: 0.92, tilt: true, fov: 55 }, { expect: "vo_big_air", stamp: { on: "vo_big_air", text: "LOOK AT THAT AIR!" } }),
  take("air_fp", airScript, 270, AIR, { expect: "vo_big_air", stamp: { on: "vo_big_air", text: "LOOK AT THAT AIR!" } }),
  take("copter_tp", copterScript, 260, { ...COPTER, say: "gatling_copter", a0: -0.5, a1: -0.9, r0: 3.8, r1: 4.4, h: 1.5, lag: 0.3, lookUp: -0.3 }, { expect: "vo_gatling_copter", stamp: { at: 34, text: "GATLING COPTER!" } }),
  take("reap_fp", reapScript, 220, REAP, { expect: "vo_yeetreap", slow: "vo_yeetreap" }),
  take("reap_tp", reapScript, 220, { ...REAP, a0: -1.35, a1: -1.45, r0: 4.2, r1: 4.2, h: 0.5, watch: "both", lag: 0.1 }, { expect: "vo_yeetreap", slow: "vo_yeetreap" }),
  take("headshot_fp", headshotScript, 220, HEAD, { expect: "vo_headshot", slow: "vo_headshot", query: "level=island-party&bot=easy&aim" }),
  take("headshot_tp", headshotScript, 220, { ...HEAD, a0: 1.75, a1: 1.45, r0: 3.6, r1: 5, h: 0.45, watch: "bot", lag: 0.08, fov: 50 }, { expect: "vo_headshot", slow: "vo_headshot" }),
  take("bash_fp", bashScript, 220, BASH, { expect: "vo_bashed", slow: "vo_bashed" }),
  take("bash_tp", bashScript, 220, { ...BASH, a0: 1.57, a1: 1.3, r0: 6, r1: 5, h: 0.5, watch: "both", lag: 0.15 }, { expect: "vo_bashed", slow: "vo_bashed" }),
];

// ---------------------------------------------------------------------------
// end of shots.mjs
// ---------------------------------------------------------------------------
