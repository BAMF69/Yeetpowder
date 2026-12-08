// The trailer's takes. Imported by capture.mjs (for query/length) and by the page (for the live functions).
// Yaw y looks along (-sin y, -cos y). script/others run every fixed sim step (1/120 s); camera every output frame.
const WEST = Math.PI / 2, EAST = -Math.PI / 2;
const v = (x, y, z) => ({ x, y, z });
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

export function place(sim, j, pos, yaw, pitch = 0) {
  const p = sim.players[j];
  p.pos = { ...pos }; p.vel = v(0, 0, 0); p.yaw = yaw; p.pitch = pitch; p.hp = 100; p.spin = 0; p.onGround = true;
}
export function arm(f, j, weapon) {
  const p = f.sim.players[j];
  if (!p.owned.includes(weapon)) p.owned.push(weapon);
  p.weapon = weapon;
  if (j === 0) f.world.give(weapon);
}
export const aimAt = (sim, from, to, up = 1.0) => {
  const e = sim.players[from].pos, b = to.x === undefined ? sim.players[to].pos : to;
  const dx = b.x - e.x, dy = b.y + up - (e.y + 1.55), dz = b.z - e.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
};
/** Camera at `pos` looking at `look`; both [x,y,z]. */
export function cam(camera, pos, look, fov = 55) {
  camera.position.set(...pos); camera.lookAt(...look); camera.fov = fov; camera.updateProjectionMatrix();
}

// ---- 1. Boomstick standoff in the hall: one blast throws the shooter back to the closed door, the next one puts him through it --------
function standoffSetup(f) {
  place(f.sim, 0, v(-15.8, 0, -3), WEST);
  place(f.sim, 1, v(-20.4, 0, -3.2), EAST);
  place(f.sim, 2, v(-20.2, 0, -0.6), EAST + 0.35);
  arm(f, 0, "shotgun"); arm(f, 1, "pistol"); arm(f, 2, "pistol");
  f.sim.players[1].hp = f.sim.players[2].hp = 900;
  f.world.kick(false);
}
const boomScript = (T1, T2) => (sim, k, c) => {
  const aim = aimAt(sim, 0, 1, 0.9);
  aim.pitch = c.once("p1", k, T1 - 0.05) || k >= T1 - 0.05 ? 0 : aim.pitch;
  if (k > T1 + 0.05) aim.yaw = WEST;
  return { aim, input: { firePressed: c.once("s1", k, T1) || c.once("s2", k, T2) } };
};
const standoffOthers = (sim, k, j) => ({ aim: aimAt(sim, j, 0, 1.2) });
const HALL = { query: "level=industrial&players=3&nodummies", operators: ["navy", "shadow-vanguard", "samurai-titan"], setup: standoffSetup, script: boomScript(1.5, 2.6), others: standoffOthers };

// ---- 2. Gatling Copter: walk onto it in the middle of the Coliseum, fire at the floor, circle, overheat, crash ----
// ring of onlookers: [x, z] per seat 1..
const RING = [[-6, -4], [5.5, -5], [8, 3], [-8, 3.5], [1, -10]];
function copterSetup(f) {
  place(f.sim, 0, v(0, 0, 6.2), 0);
  f.sim.players[0].hp = 100;
  for (const pk of f.sim.pickups) if (pk.weapon === "copter") pk.taken = false;
  RING.forEach(([x, z], i) => {
    place(f.sim, i + 1, v(x, 0, z), Math.atan2(x, z - 2));
    arm(f, i + 1, i % 2 ? "shotgun" : "pistol");
    f.sim.players[i + 1].hp = 900;
  });
  f.world.kick(false);
}
const LIFT = 2.0;
function copterScript(sim, k, c) {
  const p = sim.players[0];
  if (c.once("say", k, 0.85)) c.f.world.announce("gatling_copter");
  const pitch = k < 1.35 ? -0.1 : k < LIFT ? lerp(-0.1, -1.5, ease((k - 1.35) / 0.55)) : k < LIFT + (c.climb ?? 0.85) ? -1.5 : k < LIFT + (c.settle ?? 3.9) ? c.circle ?? -0.52 : -1.45;
  return { aim: { yaw: k < LIFT ? 0 : p.yaw, pitch }, input: { moveZ: k > 0.25 && k < 0.95 ? 1 : 0, fireHeld: k >= LIFT } };
}
const LZ = { x: -0.4, y: 0, z: 3.3 }; // where the dead-engine fall comes down (dry run)
function copterOthers(sim, k, j) {
  if (k > 6.0) { // the show is over: they all stroll in under him to look
    const p = sim.players[j].pos, d = Math.hypot(p.x - LZ.x, p.z - LZ.z);
    const aim = aimAt(sim, j, LZ, 1.55);
    return { aim, input: { moveZ: d > 1.4 + (j % 3) * 0.6 ? 1 : 0 } };
  }
  if (k < LIFT + 0.4) return { aim: aimAt(sim, j, 0, 1.0) };
  const aim = aimAt(sim, j, 0, 1.0);
  aim.yaw += (j % 2 ? 0.22 : -0.22); // they fire at the flying maniac and miss
  const beat = (k * 1.3 + j * 0.37) % 1.4;
  return { aim, input: { firePressed: beat < 0.011 } };
}
const COPTER = { query: "level=coliseum&players=6", operators: ["navy", "samurai-titan", "t-pose-robot", "ninja", "shadow-vanguard", "alien-t-pose"],
  setup: copterSetup, script: copterScript, others: copterOthers };

// ---- 3a. Floor Launch: Boomstick into the floor, ride it onto the two-high container stack, take the Sakura ------
const PRIZE = { x: 28.75, z: -18.25 };
const FLOOR = { query: "level=industrial&nodummies", operators: ["navy"],
  setup: (f) => {
    place(f.sim, 0, v(28.6, 0, -6.5), 0, -0.05); arm(f, 0, "shotgun"); f.world.kick(false);
    for (const pk of f.sim.pickups) if (pk.weapon === "sakura") pk.taken = false;
  },
  script: (sim, k, c) => {
    const p = sim.players[0], T = 0.9;
    // look up at the prize, snap the barrel to the floor, fire, then look at the roof while flying to it
    const pitch = k < 0.35 ? 0.2 : k < T ? lerp(0.2, -1.5, ease((k - 0.45) / 0.4)) : lerp(-1.5, -0.62, ease((k - T - 0.2) / 0.7)) + (p.onGround && k > T + 1 ? lerp(0, 0.5, ease((k - c.landed - 0.1) / 0.5)) : 0);
    if (p.onGround && k > T + 0.5 && c.landed === undefined) c.landed = k;
    const over = Math.hypot(p.pos.x - PRIZE.x, p.pos.z - PRIZE.z) < 0.9 || p.pos.z < PRIZE.z;
    return { aim: { yaw: 0, pitch }, input: { firePressed: c.once("s", k, T), moveZ: k > T + 0.05 && !over ? 1 : 0 } };
  },
};

// ---- 3b. Six-Shot Sakura: one lunge, then the chain down the hall, finisher on the last round --------------------
const MARKS = [[-8.5, -3], [-13.5, -2.4], [-18, -3.6], [-22.5, -3]];
const SAKURA = { query: "level=industrial&players=5&nodummies", operators: ["navy", "samurai-titan", "shadow-vanguard", "ninja", "t-pose-robot"],
  setup: (f) => {
    place(f.sim, 0, v(-3.5, 0, -3), WEST); arm(f, 0, "sakura"); f.world.kick(false);
    MARKS.forEach(([x, z], i) => { place(f.sim, i + 1, v(x, 0, z), EAST); arm(f, i + 1, "pistol"); f.sim.players[i + 1].hp = 900; });
  },
  script: (sim, k, c) => {
    // [slash, shot] pairs: a pause after the first lunge, then faster and faster
    const beats = [[0.5, 0.62], [1.35, 1.45], [1.8, 1.9], [2.2, 2.29], [2.55, 2.63], [2.88, 2.96]];
    let slash = false, fire = false;
    beats.forEach(([a, b], i) => { if (c.once("a" + i, k, a)) slash = true; if (c.once("b" + i, k, b)) fire = true; });
    // aim at the nearest mark still ahead
    const p = sim.players[0].pos;
    let best = null, bd = 1e9;
    for (let j = 1; j < sim.players.length; j++) { const q = sim.players[j].pos, d = Math.hypot(q.x - p.x, q.z - p.z); if (q.x < p.x - 0.8 && d < bd) { bd = d; best = j; } }
    const aim = best ? aimAt(sim, 0, best, 0.95) : { yaw: WEST, pitch: 0 };
    const prev = c.yaw ?? WEST; c.yaw = prev + Math.atan2(Math.sin(aim.yaw - prev), Math.cos(aim.yaw - prev)) * 0.2;
    return { aim: { yaw: c.yaw, pitch: aim.pitch }, input: { slash, firePressed: fire } };
  },
  others: (sim, k, j) => ({ aim: aimAt(sim, j, 0, 1.2) }),
};

// ---- 3c. Reaper's Kick: step in, fire down at their feet, backflip, hero landing --------------------------------
const KICK = 1.1;
const REAPER = { query: "level=industrial&players=2&nodummies", operators: ["navy", "t-pose-robot"],
  setup: (f) => {
    place(f.sim, 0, v(4.5, 0, -3), WEST); place(f.sim, 1, v(0.9, 0, -3), EAST);
    arm(f, 0, "reaper"); arm(f, 1, "pistol"); f.world.kick(false);
  },
  script: (sim, k, c) => {
    const down = aimAt(sim, 0, 1, 0.1);
    const pitch = k < KICK - 0.25 ? 0.02 : k < KICK + 0.02 ? lerp(0.02, Math.min(-0.62, down.pitch), ease((k - KICK + 0.25) / 0.2)) : -0.05;
    return { aim: { yaw: WEST, pitch }, input: { moveZ: k > 0.2 && k < 0.45 ? 1 : 0, firePressed: c.once("s", k, KICK) } };
  },
  others: (sim, k, j) => (k < KICK ? { aim: aimAt(sim, j, 0, 1.2) } : {}),
};

// ---- 4. Yeet of the Match: one grenade, thrown the length of the arena into a huddle -----------------------------
const HUDDLE = [[1.1, -3.8], [-1.3, -3.2], [2.7, -2.2], [-3.0, -4.4], [0.3, -5.8], [-1.9, -1.6]];
const THROW = 1.0;
const CAST = ["navy", "t-pose-robot", "samurai-titan", "alien-t-pose", "ninja", "shadow-vanguard", "samurai-warrior"];
const NAMES = ["Isaac", "Robot", "Viking", "Alien", "Ninja", "Black Ops", "Samurai"];
const YOTM = { query: "level=coliseum&players=7", operators: CAST,
  setup: (f) => {
    place(f.sim, 0, v(0, 0, 15), 0, 0.1); arm(f, 0, "grenade"); f.world.kick(false);
    HUDDLE.forEach(([x, z], i) => { place(f.sim, i + 1, v(x, 0, z), Math.PI + x * 0.12); arm(f, i + 1, "pistol"); });
    f.sim.players[1].hp = 25;
  },
  script: (sim, k, c) => ({ aim: { yaw: 0, pitch: k < THROW + 0.4 ? 0.1 : 0.02 }, input: { firePressed: c.once("t", k, THROW), fireHeld: k >= THROW && k < THROW + 0.12 } }),
  // they notice it late and stare at it
  others: (sim, k, j) => {
    const g = sim.projectiles[0];
    return { aim: g && k > THROW + 0.55 ? aimAt(sim, j, g.pos, 0) : aimAt(sim, j, 0, 1.2) };
  },
};

// Each shot is { query, frames, preroll?, view?, clean?, operators?, setup, script, others?, camera?, speed? }
export const SHOTS = {
  boom_fp: { ...HALL, frames: 270, clean: false },
  // the same blasts from behind the standoff, long lens: the shooter leaves through the doorway and lands beyond it
  boom_tp: { ...HALL, frames: 270, view: "third",
    camera: (c, sim, k, x) => { const px = sim.players[0].pos.x; x.lx = x.lx === undefined ? px : x.lx + (px - x.lx) * 0.07;
      cam(c, [-23.4 + k * 0.5, 2.6, -4.9], [x.lx, 1.0, -2.9], lerp(48, 24, ease((k - 1.6) / 2.2))); } },
  // side-on, travelling with the shooter; it swings in behind him at the door and stays inside, looking through the breach
  boom_side: { ...HALL, frames: 270, view: "third",
    camera: (c, sim, k, x) => { const px = sim.players[0].pos.x; x.cx = x.cx === undefined ? px : x.cx + (px - x.cx) * 0.14;
      const near = ease((x.cx + 9) / 6);
      cam(c, [Math.min(x.cx - 1.5, -3.6), 2.0, lerp(2.6, -1.4, near)], [lerp(x.cx - 0.3, px, near), 1.0, -3], lerp(62, 40, ease((k - 3) / 0.9))); } },
  copter_fp: { ...COPTER, frames: 690, clean: false },
  // liftoff from the ground: low and wide, the onlookers in frame
  // (then rides up beside him, the arena falling away underneath)
  copter_lift: { ...COPTER, frames: 330, view: "third", camera: (c, sim, k, x) => { const p = sim.players[0].pos, w = ease((k - 2.15) / 0.55);
    x.a ??= { x: p.x, y: p.y, z: p.z }; x.a.x += (p.x - x.a.x) * 0.15; x.a.y += (p.y - x.a.y) * 0.3; x.a.z += (p.z - x.a.z) * 0.15;
    const a = x.a;
    cam(c, [lerp(7.5 - k * 0.3, a.x + 5, w), lerp(1.6, a.y * 0.75 + 1.8, w), lerp(11 - k * 0.4, a.z + 8, w)],
      [lerp(p.x * 0.7, a.x, w), lerp(1.1 + p.y * 0.75, a.y * 0.85, w), lerp(p.z * 0.7, a.z, w)], lerp(55, 66, w)); } },
  // from above him, looking down on the height and the scramble
  copter_over: { ...COPTER, frames: 450, view: "third", camera: (c, sim, k, x) => { const p = sim.players[0].pos;
    x.a ??= { x: p.x, y: p.y, z: p.z }; x.a.x += (p.x - x.a.x) * 0.2; x.a.y += (p.y - x.a.y) * 0.25; x.a.z += (p.z - x.a.z) * 0.2;
    const rise = ease((k - 2.2) / 1.4), g = 0.22 * rise;
    cam(c, [x.a.x + 3.5, x.a.y + lerp(1.5, 8, rise), x.a.z + 8], [lerp(x.a.x, 0, g), lerp(x.a.y + 0.8, 0, g), lerp(x.a.z, 0, g)], 66); } },
  // the dead-engine fall into the crowd
  copter_crash: { ...COPTER, frames: 690, view: "third", camera: (c, sim, k, x) => { // tilted up to meet him, then down with him
    const want = Math.max(2.2, sim.players[0].pos.y * 0.75 + 1); x.y = x.y === undefined ? want : x.y + (want - x.y) * 0.3;
    cam(c, [7.5 - (k - 9) * 0.5, 2.6, 11.5], [LZ.x, x.y, LZ.z], 64); } },
  floor_fp: { ...FLOOR, frames: 330, clean: false },
  floor_side: { ...FLOOR, frames: 300, view: "third", camera: (c, sim, k, x) => { const p = sim.players[0].pos;
    x.y = x.y === undefined ? p.y : x.y + (p.y - x.y) * 0.1;
    cam(c, [14.5, 7 + x.y * 0.35, 2.5], [28.2, 3 + x.y * 0.55, -12], 52); } },
  sakura_fp: { ...SAKURA, frames: 270, clean: false },
  sakura_side: { ...SAKURA, frames: 270, view: "third", camera: (c, sim, k, x) => { const px = sim.players[0].pos.x;
    x.cx = x.cx === undefined ? px : x.cx + (px - x.cx) * 0.12;
    cam(c, [x.cx - 1.5, 2.1, 3.6], [x.cx - 1.8, 1.0, -3], 60); } },
  // side on, slow motion while upside down
  reaper_tp: { ...REAPER, frames: 270, view: "third",
    speed: (i) => { const t = i / 60; return t > KICK + 0.1 && t < KICK + 0.75 ? 0.25 : 1; },
    camera: (c, sim, k, x) => { const p = sim.players[0].pos; x.cx = x.cx === undefined ? p.x : x.cx + (p.x - x.cx) * 0.05; const z = ease((k - 1.9) / 0.5); // push in on the landing
      cam(c, [x.cx + 0.5, 1.6, 4.2], [lerp(lerp(x.cx, p.x, 0.4) - 0.8, p.x, z), 1.2 + p.y * 0.6, -3], lerp(58, 34, z)); } },
  reaper_fp: { ...REAPER, frames: 200, clean: false },
  yotm_wide: { ...YOTM, frames: 330, view: "third", camera: (c, sim, k) => {
    const pull = ease((k - 2.45) / 0.7);
    cam(c, [17 + pull * 9, 4.2 + pull * 9, 6 + pull * 3], [0, 1.4 + pull * 1.6, 5 - pull * 8.5], 46 + pull * 14); } },
  yotm_over: { ...YOTM, frames: 330, view: "third", camera: (c, sim, k) => {
    cam(c, [0, 17 + ease((k - 2.5) / 1) * 12, 16], [0, 0, -5], 58); } },
  yotm_fp: { ...YOTM, frames: 240, clean: false },
  // the game's own end-of-match replay of that throw
  yotm_replay: { ...YOTM, frames: 1800, view: "third", camera: null, clean: true,
    speed: (i, ctx, f) => { if (i === 330) console.warn("yotm " + JSON.stringify(f.world.yotm(NAMES, CAST))); return 1; } },
};

/** Page side: wires a take to the capture hook. */
export function install(f, id, shots = SHOTS) {
  const shot = shots[id];
  const ctx = { t0: null, done: new Set(), frame: 0, f };
  /** True on the first step at or after `at` seconds into the take. */
  ctx.once = (key, k, at) => { if (k < at || ctx.done.has(key)) return false; ctx.done.add(key); return true; };
  const k = (t) => (ctx.t0 === null ? -1 : t - ctx.t0);
  // desktop chrome that is not part of play (pointer-lock prompt, pause chip, key help, subtitle bar)
  const css = document.createElement("style");
  css.textContent = ".hudbar,.yh-click,.yh-hint,.prompt,.yp-fs,#subtitles,button,[class*=fullscreen],[class*=fs-chip]{display:none!important}";
  document.head.append(css);
  f.operators = shot.operators ?? [];
  f.clean = shot.clean ?? true;
  f.mute = shot.mute ?? [];
  f.view = shot.view ?? "first";
  return {
    start() {
      f.manual = true;
      f.sim.time = 100; f.sim.seed = 4242; // same clock and dice in every angle of a take, so angles match
      for (const p of f.sim.pickups) { p.taken = true; delete p.respawn; } // nothing walks into a take uninvited
      shot.setup?.(f, ctx);
      f.script = (sim, t) => (shot.script && ctx.t0 !== null ? shot.script(sim, k(t), ctx) : {});
      f.others = (sim, t, j) => shot.others?.(sim, k(t), j, ctx) ?? null;
      f.camera = shot.camera ? (camera, sim, t) => shot.camera(camera, sim, Math.max(0, k(t)), ctx) : null;
    },
    roll() { ctx.t0 = f.sim.time; f.sounds.length = 0; f.events.length = 0; f.frame = 0; shot.roll?.(f, ctx); },
    speed(i) { ctx.frame = i; return shot.speed?.(i, ctx, f) ?? 1; },
  };
}
