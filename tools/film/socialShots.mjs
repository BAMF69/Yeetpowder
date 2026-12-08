// ---------------------------------------------------------------------------
// socialShots.mjs
// Purpose : Takes for the social media pack: launches, funny fails and the HUD shot, with gamertags in the feed.
// Usage   : node tools/film/capture.mjs <ids|all> --shots /tools/film/socialShots.mjs --out captures/social/takes
//             --size 1280x720 --scale 2
// Notes   : Same staging rules as shots.mjs (its helpers). Everything on screen is the game's own: the stars are the
//           dummy's and the HUD's, the shark is Shark Island's.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { place, arm, cast, aimAt, watch, cam, ease, lerp, v, ALL, SHOTS as REEL } from "./shots.mjs";

const WEST = Math.PI / 2, EAST = -Math.PI / 2;
export const NAMES = ["YeetMastah", "EXPLOSIONGOD", "BonkLord", "SharkSnack", "SirYeetsalot", "BoomstickBetty"];
/** The HUD as players see it, less the pause button and the debug chips. */
const HUD_CSS = ".hudbar, .yh-pause, .yh-debug, .yh-debugtag, .yh-click, .yh-hint, .sh-pausebtn, [class*='pausebtn'], [class*='debug'] { display: none !important; }";

/** Dummies that are not in the shot wait behind the camera, out of sight. */
const clearDummies = (sim, keep = 0) => sim.dummies.forEach((d, i) => { if (i >= keep) { d.pos = v(-28, 0, -17 + i * 0.8); d.vel = v(0, 0, 0); } });
function dummyAt(sim, i, pos, face) {
  const d = sim.dummies[i];
  d.pos = { ...pos }; d.vel = v(0, 0, 0); d.face = face; d.hp = 1e6; d.stun = 0; d.down = 0;
}

export const SHOTS = {
  // the reel's Boomstick launch again, without its big stamp over the jumper
  launch: { ...REEL.air_tp, stamp: undefined, names: NAMES },
  // Rocket Launcher into your own feet: up you go, on the fireball
  rocket_jump: {
    query: "level=coliseum&players=6", operators: ALL, names: NAMES, view: "third", frames: 130,
    setup: (f) => {
      place(f.sim, 0, v(0, 0, 0), 0); arm(f, 0, "rocket"); f.world.kick(false);
      cast(f, [[-5, -3, 0], [5, -3.4, 0], [6, 2, 0], [-6, 2.4, 0], [1, -7, 0]]);
    },
    script: (sim, k, c) => ({ aim: { yaw: 0, pitch: k < 0.5 ? -1.38 : lerp(-1.38, -0.5, ease((k - 0.5) / 0.6)) }, input: { firePressed: c.once("s", k, 0.25) } }),
    others: watch,
    camera: (c, sim) => {
      const p = sim.players[0].pos;
      cam(c, [3.1, 0.7, 3.9], [p.x * 0.5, 0.7 + p.y * 0.62, p.z * 0.5], 70);
    },
  },
  // fire away from the wall and the kick puts you into it: BONK, stars
  bonk_fp: {
    query: "level=industrial", names: NAMES, frames: 120, fullHud: HUD_CSS,
    setup: (f) => {
      place(f.sim, 0, v(3.2, 0, 9), EAST); arm(f, 0, "shotgun"); f.world.kick(false); clearDummies(f.sim, 1);
      dummyAt(f.sim, 0, v(9, 0, 9), WEST);
    },
    script: (sim, k, c) => ({ aim: { yaw: EAST, pitch: -0.08 }, input: { firePressed: c.once("s", k, 0.3) } }),
    others: () => ({}),
  },
  // a rocket in the middle of the huddle and everybody goes head over heels
  tumble: {
    query: "level=coliseum&players=6", operators: ALL, names: NAMES, view: "third", frames: 140,
    setup: (f) => {
      place(f.sim, 0, v(0, 0, 7), 0); arm(f, 0, "rocket"); f.world.kick(false);
      cast(f, [[-1.6, 0, Math.PI], [1.5, 0.3, Math.PI], [0.2, -1.6, Math.PI], [-1.1, -2.6, Math.PI], [1.9, -1.9, Math.PI]]);
    },
    script: (sim, k, c) => {
      if (c.once("go", k, 0.45)) sim.players.forEach((p, j) => {
        if (!j) return;
        const l = Math.hypot(p.pos.x, p.pos.z + 1) || 1;
        p.vel = v((p.pos.x / l) * 2.4, 5.5 + (j % 3), ((p.pos.z + 1) / l) * 2.4);
        sim.startTumble([], "hit", p);
      });
      return { aim: { yaw: 0, pitch: -0.24 }, input: { firePressed: c.once("s", k, 0.2) } };
    },
    others: watch,
    camera: (c) => cam(c, [3.2, 1.5, 2.4], [0, 1.45, -0.9], 62),
  },
  // Shark Island: in the water, two seconds, gone
  shark: {
    query: "level=island&players=2&nodummies", operators: ["navy", "samurai-titan"], names: ["YeetMastah", "SharkSnack"], view: "third", frames: 200,
    setup: (f) => {
      place(f.sim, 0, v(11, 0, 2), EAST); arm(f, 0, "shotgun"); f.world.kick(false);
      place(f.sim, 1, v(19, -1.4, 2), WEST); arm(f, 1, "pistol"); f.sim.players[1].onGround = false;
    },
    preroll: 2,
    script: () => ({ aim: { yaw: EAST, pitch: -0.25 } }),
    others: () => ({ aim: { yaw: WEST, pitch: 0.1 }, input: { moveZ: 0.4 } }),
    camera: (c, sim, k, x) => {
      const p = x.at ??= { ...sim.players[1].pos };
      cam(c, [p.x + 2.5, 1.2, p.z + 3], [p.x - 0.3, -0.1 + ease((k - 1.6) / 0.5) * 0.7, p.z], 56);
    },
  },
  // the whole HUD: health plate, weapon strip, ammo, kill feed
  hud: {
    query: "level=coliseum&players=6", operators: ALL, names: NAMES, frames: 150, fullHud: HUD_CSS,
    setup: (f) => {
      place(f.sim, 0, v(0, 0, 3), 0);
      for (const w of ["pistol", "sniper", "copter", "reaper", "rocket", "shotgun"]) arm(f, 0, w);
      cast(f, [[-1.3, -2.6, Math.PI, 4], [2, -3.6, Math.PI], [-3.6, -4.4, Math.PI], [3.9, -2.2, Math.PI], [0.5, -6.4, Math.PI]]);
      f.world.kick(false);
    },
    script: (sim, k, c) => ({ aim: k < 1.2 ? aimAt(sim, 0, k < 0.7 ? 1 : 2, 1) : undefined, input: { firePressed: c.once("a", k, 0.35) || c.once("b", k, 1.05) } }),
    others: watch,
  },
};

// ---------------------------------------------------------------------------
// end of socialShots.mjs
// ---------------------------------------------------------------------------
