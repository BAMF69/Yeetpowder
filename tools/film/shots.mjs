// ---------------------------------------------------------------------------
// shots.mjs
// Purpose : The sizzle reel's takes (tools/film/capture.mjs). Each move is filmed as a first-person ("fp") and a
//           third-person ("tp") take of the same scripted action.
// Notes   : Functions are sent to the page as source: they see only their arguments and `ctx` (a per-take object).
//           script(sim, t) runs every fixed sim step (1/120 s) and returns { input, aim }; camera(cam, sim, t) runs
//           every output frame after the game placed its camera. Forward for yaw y is (-sin y, -cos y).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

// Setup shared by every take: put the bot `dist` metres ahead (yaw offset `side`) and give the weapon.
function setup(f) {
  const pl = f.sim.player, bot = f.sim.players[1];
  ctx.t0 = -1;
  pl.yaw = ctx.yaw ?? pl.yaw; pl.pitch = 0; pl.hp = 100;
  pl.vel = { x: 0, y: 0, z: 0 };
  if (ctx.weapon) { if (ctx.weapon === "sniper" || ctx.weapon === "shield") pl.mag[ctx.weapon] = 99; f.world.give(ctx.weapon); }
  if (bot) {
    const a = pl.yaw + (ctx.side ?? 0), d = ctx.dist ?? 6;
    ctx.botAt = { x: pl.pos.x - Math.sin(a) * d, y: pl.pos.y + (ctx.botUp ?? 0), z: pl.pos.z - Math.cos(a) * d };
    bot.pos = { ...ctx.botAt }; bot.vel = { x: 0, y: 0, z: 0 }; bot.hp = 100;
  }
  // the take starts after the pre-roll: scripts count from here, and the take's own callout plays now
  f.rolling = () => { ctx.t0 = -1; if (ctx.say) f.world.announce(ctx.say); };
}

// Third-person director camera: a slow orbit around the player (or the midpoint with the bot), always moving.
function orbit(cam, sim, t) {
  const pl = sim.player, bot = sim.players[1];
  ctx.c0 ??= t;
  const k = t - ctx.c0;
  const mix = ctx.frameBot && bot ? 0.4 : 0;
  const cx = pl.pos.x + (bot ? (bot.pos.x - pl.pos.x) * mix : 0);
  const cy = pl.pos.y + 1 + (bot ? (bot.pos.y - pl.pos.y) * mix : 0);
  const cz = pl.pos.z + (bot ? (bot.pos.z - pl.pos.z) * mix : 0);
  // smooth follow so a launch leaves frame gracefully instead of the lens snapping with it
  ctx.fx = ctx.fx === undefined ? cx : ctx.fx + (cx - ctx.fx) * (ctx.lag ?? 0.15);
  ctx.fy = ctx.fy === undefined ? cy : ctx.fy + (cy - ctx.fy) * (ctx.lag ?? 0.15);
  ctx.fz = ctx.fz === undefined ? cz : ctx.fz + (cz - ctx.fz) * (ctx.lag ?? 0.15);
  const a = pl.yaw * 0 + (ctx.camA ?? 1.9) + k * (ctx.camSpin ?? 0.18);
  const r = (ctx.camR ?? 5.5) - k * (ctx.camPush ?? 0.3), h = ctx.camH ?? 1.2;
  const baseYaw = ctx.yaw ?? 0;
  cam.position.set(ctx.fx + Math.sin(baseYaw + a) * r, ctx.fy + h, ctx.fz + Math.cos(baseYaw + a) * r);
  cam.lookAt(ctx.fx, ctx.fy + (ctx.lookUp ?? 0), ctx.fz);
  cam.fov = ctx.fov ?? 55; cam.updateProjectionMatrix();
}

// Hold the bot where setup put it until ctx.release (seconds into the take).
function holdBot(sim, k) {
  const bot = sim.players[1];
  if (bot && k < (ctx.release ?? 0)) { bot.pos = { ...ctx.botAt }; bot.vel = { x: 0, y: 0, z: 0 }; }
}

const aimAtBot = (sim, up = 1.0) => {
  const e = sim.eye(), b = sim.players[1].pos;
  const dx = b.x - e.x, dy = b.y + up - e.y, dz = b.z - e.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
};

// ---- the moves (one script each; fp and tp takes share it) ----

// LOOK AT THAT AIR: Boomstick straight down, a big floor launch.
function airScript(sim, t) {
  ctx.t0 = ctx.t0 < 0 ? t : ctx.t0; const k = t - ctx.t0;
  const at = (s) => k >= s && k < s + 1 / 120;
  const pitch = k < 0.35 ? -0.2 - k * 3.8 : k < 1.2 ? -1.5 : Math.max(-1.5, -1.5 + (k - 1.2) * 2.2);
  return { aim: { yaw: sim.player.yaw, pitch }, input: { firePressed: at(0.5) } };
}

// GATLING COPTER: look down, hold fire, climb and sweep.
function copterScript(sim, t) {
  ctx.t0 = ctx.t0 < 0 ? t : ctx.t0; const k = t - ctx.t0;
  const pitch = k < 0.3 ? -k * 4.6 : k < 2.4 ? -1.38 : -0.9;
  return { aim: { yaw: (ctx.yaw ?? 0) + k * 0.35, pitch }, input: { fireHeld: k >= 0.25 && k < 3.2 } };
}

// YEETREAP: hook the bot with Reaper's Kick (hold F), then fire.
function reapScript(sim, t) {
  ctx.t0 = ctx.t0 < 0 ? t : ctx.t0; const k = t - ctx.t0;
  holdBot(sim, k);
  const s = 0.35;
  const at = (x) => k >= x && k < x + 1 / 120;
  return { aim: k < s + 0.5 ? aimAtBot(sim, 0.9) : undefined, input: { slash: at(s), slashHeld: k >= s && k < s + 0.52, firePressed: at(s + 0.5) } };
}

// ULTRASLASH: Sakura stance (hold F), dash-fire at the bot, let go mid-dash.
function ultraScript(sim, t) {
  ctx.t0 = ctx.t0 < 0 ? t : ctx.t0; const k = t - ctx.t0;
  holdBot(sim, k);
  const at = (x) => k >= x && k < x + 1 / 120;
  return { aim: k < 0.9 ? aimAtBot(sim, 0.6) : undefined, input: { slash: at(0.2), slashHeld: k >= 0.2 && k < 0.66, firePressed: at(0.5) } };
}

// BOOM, HEADSHOT: scope in on the Spin Doctor and take the head from range.
function headshotScript(sim, t) {
  ctx.t0 = ctx.t0 < 0 ? t : ctx.t0; const k = t - ctx.t0;
  holdBot(sim, k);
  const at = (x) => k >= x && k < x + 1 / 120;

  const aim = k < 1.15 ? aimAtBot(sim, ctx.headUp ?? 1.55) : undefined;
  if (aim && k < 0.7) { aim.yaw += (0.7 - k) * 0.25; aim.pitch -= (0.7 - k) * 0.08; } // swing onto target
  return { aim, input: { aiming: k > 0.1 && k < 1.6, firePressed: at(1.1) } };
}

// SHIELD BASH: sprint at the bot and bash on contact (charged at sprint speed).
function bashScript(sim, t) {
  ctx.t0 = ctx.t0 < 0 ? t : ctx.t0; const k = t - ctx.t0;
  holdBot(sim, k);
  const b = sim.players[1].pos, p = sim.player.pos;
  const d = Math.hypot(b.x - p.x, b.z - p.z);
  const fast = Math.hypot(sim.player.vel.x, sim.player.vel.z) >= 11;
  const go = !ctx.bashed && d < (ctx.bashAt ?? 3.2) && fast;
  if (go) ctx.bashed = true;
  return { aim: k < 1.2 ? aimAtBot(sim, 0.9) : undefined, input: { moveZ: ctx.bashed ? 0 : 1, sprint: true, slash: go } };
}

const take = (id, query, script, frames, ctx, tp) => ({
  id: `${id}_${tp ? "tp" : "fp"}`, query, frames, preroll: 20, script,
  setup, view: tp ? "third" : "first", camera: tp ? orbit : null,
  ctx: { ...ctx, ...(tp ?? {}) },
});

const ARENA = "level=coliseum&bot=easy";
const HELPERS = [holdBot, aimAtBot];

const raw = [
  take("air", ARENA, airScript, 210, { weapon: "shotgun", dist: 30 }),
  take("air", ARENA, airScript, 210, { weapon: "shotgun", dist: 30 }, { camA: 2.4, camR: 7, camH: -0.6, lookUp: 3, lag: 0.08, camSpin: 0.25, fov: 60 }),
  take("copter", ARENA, copterScript, 220, { weapon: "copter", dist: 30, say: "gatling_copter" }),
  take("copter", ARENA, copterScript, 220, { weapon: "copter", dist: 30, say: "gatling_copter" }, { camA: 2.6, camR: 8, camH: 0.5, lag: 0.1, camSpin: 0.3, fov: 58 }),
  take("reap", ARENA, reapScript, 170, { weapon: "reaper", dist: 1.8, release: 0.84 }),
  take("reap", ARENA, reapScript, 170, { weapon: "reaper", dist: 1.8, release: 0.84 }, { camA: 1.6, camR: 5, camH: 0.6, frameBot: true, camSpin: 0.22 }),
  take("ultra", ARENA, ultraScript, 170, { weapon: "sakura", dist: 9, release: 0.64 }),
  take("ultra", ARENA, ultraScript, 170, { weapon: "sakura", dist: 9, release: 0.64 }, { camA: 1.5, camR: 6, camH: 0.8, frameBot: true, camSpin: 0.2, lag: 0.2 }),
  take("headshot", ARENA, headshotScript, 160, { weapon: "sniper", dist: 26, side: 0.12, release: 1.11 }),
  take("headshot", ARENA, headshotScript, 160, { weapon: "sniper", dist: 26, side: 0.12, release: 1.11 }, { camA: 2.7, camR: 3, camH: 0.5, camSpin: 0.1, camPush: 0.4, fov: 45 }),
  take("bash", ARENA, bashScript, 160, { weapon: "shield", dist: 18, release: 9 }),
  take("bash", ARENA, bashScript, 160, { weapon: "shield", dist: 18, release: 9 }, { camA: 1.45, camR: 5, camH: 0.4, frameBot: true, camSpin: 0.15, lag: 0.25 }),
];

// the page sees only each function's own source: prepend the helpers a script calls
const withHelpers = (fn) => fn && { toString: () => `(() => { ${HELPERS.map((h) => (h.toString().startsWith("function") ? h.toString() : `const ${h === aimAtBot ? "aimAtBot" : h.name} = ${h}`)).join(";\n")}; return ${fn}; })()` };
export const SHOTS = raw.map((s) => ({ ...s, script: withHelpers(s.script) }));

// ---------------------------------------------------------------------------
// end of shots.mjs
// ---------------------------------------------------------------------------
