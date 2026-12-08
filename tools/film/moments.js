// ---------------------------------------------------------------------------
// moments.js
// Purpose : Takes for in-game screenshots: one scripted take per HUD stamp, first person with the real HUD (the game
//           still swings its own camera outside for landings and flips).
// Usage   : node tools/film/capture.mjs all --stage /tools/film/moments.js --every 3 --out captures/moments
//           (add --dry to list the events each take produces).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { place, arm, aimAt, cam, install as base } from "./stage.js";

const WEST = Math.PI / 2, EAST = -Math.PI / 2;
const v = (x, y, z) => ({ x, y, z });
const CAST = ["navy", "samurai-titan", "t-pose-robot", "ninja", "alien-t-pose", "samurai-warrior"];
const watch = (sim, k, j) => ({ aim: aimAt(sim, j, 0, 1.2) });
/** Seats 1.. at the given [x, z] spots, facing the player, holding pistols. */
function foes(f, spots, hp = 900) {
  spots.forEach(([x, z], i) => {
    place(f.sim, i + 1, v(x, 0, z), 0);
    f.sim.players[i + 1].yaw = aimAt(f.sim, i + 1, 0).yaw;
    arm(f, i + 1, "pistol");
    f.sim.players[i + 1].hp = hp;
  });
}
/** A take: `n` seats on `level`; `kick` lets the game swing its camera outside. */
const take = (level, spots, weapon, at, script, { yaw = 0, pitch = 0, kick = true, frames = 210, hp, setup, others = watch, camera, mute = [] } = {}) => ({
  query: `level=${level}&players=${spots.length + 1}&nodummies`, operators: CAST.slice(0, spots.length + 1), clean: false, frames, mute,
  ...(camera ? { view: "third", camera } : {}),
  setup: (f) => {
    place(f.sim, 0, v(...at), yaw, pitch);
    arm(f, 0, weapon);
    foes(f, spots, hp);
    f.world.kick(kick && !camera);
    setup?.(f);
  },
  script, others,
});

/** A director camera that trails the player: `from` is its offset, `up` the height it looks at. */
const follow = (from, up = 1, fov = 55) => (camera, sim, k, c) => {
  const p = sim.players[0].pos;
  c.a ??= { ...p };
  for (const axis of ["x", "y", "z"]) c.a[axis] += (p[axis] - c.a[axis]) * 0.35;
  cam(camera, [c.a.x + from[0], c.a.y + from[1], c.a.z + from[2]], [c.a.x, c.a.y + up, c.a.z], fov);
};
/** The stamps that bury a move's own name. */
const PLAIN = ["YEET!", "KRAK!", "BLAM!"];

export const SHOTS = {
  // Reaper's Kick fired at their feet: backflip, then the kneeling landing seen from outside
  hero_landing: take("industrial", [[0.9, -3]], "reaper", [4.5, 0, -3], (sim, k, c) => ({
    aim: { yaw: WEST, pitch: k < 0.55 ? 0 : k < 0.9 ? -0.75 : -0.05 }, input: { firePressed: c.once("s", k, 0.8) },
  }), { yaw: WEST, frames: 240, camera: follow([-3, 1.2, 2.6], 0.9, 52) }),
  // hold F to hook, then fire
  yeetreap: take("coliseum", [[0, 4.3], [-3.5, 0], [3.8, -1]], "reaper", [0, 0, 6], (sim, k, c) => ({
    aim: k < 0.9 ? aimAt(sim, 0, 1, 0.9) : undefined,
    input: { slash: c.once("a", k, 0.4), slashHeld: k >= 0.4 && k < 0.93, firePressed: c.once("f", k, 0.9) },
  }), { hp: 100, others: () => ({}), mute: PLAIN, camera: (camera, sim) => {
    const a = sim.players[0].pos, b = sim.players[1].pos;
    cam(camera, [7.5, 2.4, 6.5], [(a.x + b.x) / 2, 1 + (a.y + b.y) / 2, (a.z + b.z) / 2], 55);
  } }),
  // Kaboomerax: F held + fire
  grenade_slash: take("coliseum", [[0, 3.2], [-1.8, 2.4], [1.9, 2.6]], "axe", [0, 0, 6], (sim, k, c) => ({
    aim: { yaw: 0, pitch: -0.05 }, input: { slashHeld: k >= 0.45 && k < 0.9, firePressed: c.once("f", k, 0.55) },
  }), { mute: PLAIN }),
  // thrown high with the shield up, then steered (velocity set per step) to come down in the middle of a huddle
  yeet_slam: take("coliseum", [[-1.7, -6.4], [1.8, -6.8], [-0.9, -8.8], [1.1, -4.9]], "shield", [0, 0, 6], (sim, k, c) => {
    const p = sim.players[0];
    if (c.once("up", k, 0.3)) { p.vel = v(0, 22, 0); p.onGround = false; p.slamAir = true; }
    if (k > 0.3 && !p.onGround) { p.vel.x = (0 - p.pos.x) * 2.2; p.vel.z = (-6.8 - p.pos.z) * 2.2; }
    return { aim: { yaw: 0, pitch: k < 1.0 ? -0.15 : -0.75 }, input: {} };
  }, { frames: 270, hp: 100, mute: PLAIN, others: () => ({}), camera: (camera, sim) => {
    const p = sim.players[0].pos;
    cam(camera, [5.2, 2.6, -11], [0, 0.9 + p.y * 0.6, -6.8], 52);
  } }),
  // sprint in and bash
  shield_bash: take("coliseum", [[0, -6], [-4, -8], [4.2, -7]], "shield", [0, 0, 6], (sim, k, c) => {
    const d = Math.hypot(sim.players[1].pos.x - sim.players[0].pos.x, sim.players[1].pos.z - sim.players[0].pos.z);
    const go = !c.bashed && d < 3.2 && k > 0.5;
    if (go) c.bashed = true;
    return { aim: k < 1.4 ? aimAt(sim, 0, 1, 0.9) : undefined, input: { moveZ: c.bashed ? 0 : 1, sprint: true, slash: go } };
  }, { hp: 100, mute: PLAIN }),
  // Six-Shot Sakura: dash-fire from the stance, let go mid-dash
  ultraslash: take("coliseum", [[0, -3], [-1.2, -5.5], [1.4, -7.5], [0, -9.5]], "sakura", [0, 0, 6], (sim, k) => {
    const at = (x) => k >= x && k < x + 1 / 120;
    return { aim: k < 0.9 ? aimAt(sim, 0, 1, 0.6) : undefined, input: { slash: at(0.4), slashHeld: k >= 0.4 && k < 0.86, firePressed: at(0.7) } };
  }, { mute: PLAIN }),
  // the last round, point blank
  finisher: take("coliseum", [[0, 4.1], [-4, 0], [4, 1]], "sakura", [0, 0, 6], (sim, k, c) => ({
    aim: k < 0.85 ? aimAt(sim, 0, 1, 1.0) : undefined, input: { firePressed: c.once("f", k, 0.8) },
  }), { hp: 100, kick: false, mute: PLAIN, setup: (f) => { f.sim.players[0].mag.sakura = 1; }, others: () => ({}) }),
  headshot: take("coliseum", [[0.4, 2], [-5, -2]], "sniper", [0, 0, 10], (sim, k, c) => ({
    aim: k < 1.15 ? aimAt(sim, 0, 1, 1.55) : undefined, input: { aiming: k > 0.2 && k < 1.5, firePressed: c.once("f", k, 1.1) },
  }), { hp: 60, kick: false, mute: [...PLAIN, "KNOCKOUT!"], others: () => ({}) }),
  // the Boomstick with your back to the wall of the hall
  bonk: take("industrial", [[-16, -3], [-18, 0]], "shotgun", [-28, 0, -3], (sim, k, c) => ({
    aim: { yaw: EAST, pitch: -0.12 }, input: { firePressed: c.once("f", k, 0.7) },
  }), { yaw: EAST, frames: 180 }),
};

export const install = (f, id) => base(f, id, SHOTS);

// ---------------------------------------------------------------------------
// end of moments.js
// ---------------------------------------------------------------------------
