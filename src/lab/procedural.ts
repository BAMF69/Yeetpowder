// ---------------------------------------------------------------------------
// procedural.ts
// Purpose : Animation Lab: the game's current animations, which are code, not clips. Third person: the operative's
//           poses (operativePose.ts: ready, aim, run, airborne, fling, flip, slash, tumble, hero landing, knocked out,
//           healing, hook, stance). First person: the viewmodel's moves (viewmodel.ts: recoil per gun, reload,
//           slash, ultraslash, grenade throw, hold moves, Gatling judder). Each is written as a timeline here so the
//           lab can loop and scrub it like a clip.
// Usage   : PROCEDURAL[i].tp?.(weapon, t)  -> the PoseInput at t s (and fireAt: when the muzzle flashes)
//           PROCEDURAL[i].fp?.start / frame -> drive a Viewmodel (proceduralActors.ts)
// Notes   : Timings come from the game where it has them (TUNING reload and flip times, FLING_TIME as in
//           operativePose.ts); the rest are loop lengths picked to show the whole move once.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import { SAKURA_CUTS, SAKURA_TIMING } from "../core/yeet/sakuraCombo";
import { GET_UPS, getUpSeconds } from "../core/yeet/operatorMoves";
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import { heroLandingBodyDrop, type PoseInput } from "../game/yeet/operativePose";
import type { Viewmodel } from "../game/yeet/viewmodel";

export interface FpDriver {
  /** Once at t = 0 (after the view's motion is reset). */
  start?(vm: Viewmodel, weapon: WeaponId): void;
  /** Every step: continuous states (aim, reload, holds). */
  frame?(vm: Viewmodel, weapon: WeaponId, t: number): void;
  /** Passed to Viewmodel.update: the Gatling's judder while firing. */
  copter?: boolean;
}

export interface TpFrame {
  input: PoseInput;
  pitch?: number;
  roll?: number;
  heightOffset?: number;
}

/** Shots in the loop, for both views: the first at `at` s, then every `every` s (the Gatling stream). */
export interface Shots {
  at: number;
  every?: number;
  aimed?: boolean;
}

export interface ProceduralEntry {
  kind: "procedural";
  id: string;
  name: string;
  /** Loop length (s); may depend on the weapon. */
  duration(weapon: WeaponId): number;
  /** Where the still preview is taken (fraction of the loop). */
  thumbAt: number;
  /** Weapons this move belongs to (others still play it, the card says so). */
  weapons?: WeaponId[];
  tp?(weapon: WeaponId, t: number, dur: number): TpFrame;
  shots?: Shots;
  fp?: FpDriver;
  blurb: string;
  /** Shows the third-person body from its own eyes, as a first-person camera would see it. */
  eyes?: boolean;
}

const BASE: PoseInput = { weapon: "pistol", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };
const pose = (weapon: WeaponId, extra: Partial<PoseInput> = {}): PoseInput => ({ ...BASE, weapon, ...extra });
/** 0 -> 1 -> 0 over the loop, eased (holds at both ends a little). */
const there = (t: number, dur: number) => { const k = Math.min(1, Math.max(0, (t / dur - 0.1) / 0.8)); return Math.min(1, Math.sin(Math.PI * k) * 1.3); };
/** The Boomstick fling envelope (operativePose.ts FLING_TIME). */
const FLING = { rise: 0.08, hold: 0.3, fall: 0.35 };
const flingAt = (s: number) => s < 0 ? 0 : s < FLING.rise ? s / FLING.rise : s < FLING.rise + FLING.hold ? 1 : Math.max(0, 1 - (s - FLING.rise - FLING.hold) / FLING.fall);
const flings = (w: WeaponId) => w === "shotgun" || w === "rocket" || w === "axe";
const fixed = (s: number) => () => s;
/** The game's third-person tumble turns at the sim's decaying roll rate. */
const tumblePitch = (t: number) => TUNING.tumble.roll * (1 - Math.exp(-0.8 * t)) / 0.8;

/** The pose each Sakura cut ends on, held for a second apiece: for reviewing them as keyframes. */
function sakuraEndings(): ProceduralEntry {
  const at = (t: number) => ({ n: Math.min(SAKURA_CUTS, Math.floor(t) + 1), since: SAKURA_TIMING.swing, swing: SAKURA_TIMING.swing });
  return { kind: "procedural", id: "proc:sakura-ends", name: "Sakura slash ending poses", duration: fixed(SAKURA_CUTS), thumbAt: 0.1,
    weapons: ["sakura"], blurb: "The six ending keyframes, one a second: 0.5 s is slash 1, 5.5 s is slash 6.",
    tp: (w, t) => ({ input: pose(w, { cut: at(t) }) }),
    fp: { frame: (vm, _w, t) => { const c = at(t); vm.holdCut(c.n, c.since, c.swing); } } };
}

/** Six-Shot Sakura's six cuts, one every `every` s, then back to guard. */
function sakuraChain(id: string, name: string, every: number, swing: number, blurb: string): ProceduralEntry {
  const at = (t: number) => { const n = Math.min(SAKURA_CUTS, Math.floor(t / every) + 1); return { n, since: t - (n - 1) * every, swing }; };
  return { kind: "procedural", id, name, duration: fixed(SAKURA_CUTS * every + 1), thumbAt: 0.15, weapons: ["sakura"], blurb,
    tp: (w, t) => ({ input: pose(w, { cut: at(t) }) }),
    fp: { frame: (vm, _w, t) => { const c = at(t); vm.holdCut(c.n, c.since, c.swing); } } };
}

function flipEntry(id: string, name: string, pitch: number, roll: number): ProceduralEntry {
  return { kind: "procedural", id: `proc:${id}`, name, duration: () => TUNING.reaper.flipTime + 0.4,
    thumbAt: 0.25, weapons: ["reaper"], blurb: "The operator tucks and spins through the recoil flip.",
    tp: (w, t) => {
      const k = Math.min(1, t / TUNING.reaper.flipTime);
      const turn = 2 * Math.PI * k * k * (3 - 2 * k);
      return { input: pose(w, { flip: k % 1, onGround: k === 1 }), pitch: pitch * turn, roll: roll * turn };
    } };
}

/** Tumbling before a get-up in its lab entry (s): shows the blend from the flail into the lying pose. */
export const GETUP_LEAD = 0.6;
/** After a get-up (s): the clip hands back to the code pose. */
const GETUP_TAIL = 0.6;

/** One lab entry per get-up in data/operator_moves.json (the tuner edits the same objects, so times follow it). */
function getUpEntries(): ProceduralEntry[] {
  return GET_UPS.map((g, id) => ({
    kind: "procedural" as const, id: `proc:getup:${g.id}`, name: `Get up (${g.for === "hit" ? "thrown" : "own fall"}): ${g.id}, from ${g.from}`,
    duration: () => GETUP_LEAD + getUpSeconds(id) + GETUP_TAIL, thumbAt: 0.45,
    blurb: `${g.clip}, ${g.start.toFixed(2)}-${g.end.toFixed(2)} s at ${g.speed}x = ${getUpSeconds(id).toFixed(2)} s down. ${g.for === "hit" ? "After being thrown by someone else" : "After your own run-and-gun tumble"} (weight ${g.weight}).`,
    tp: (w: WeaponId, t: number) => {
      if (t < GETUP_LEAD) return { input: pose(w, { tumbling: true, onGround: false }), pitch: tumblePitch(t) };
      const e = t - GETUP_LEAD;
      const turn = tumblePitch(GETUP_LEAD);
      const pitch = Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.exp(-25 * e);
      return { input: pose(w, e < getUpSeconds(id) ? { getUp: { id, elapsed: e } } : {}), pitch };
    },
  }));
}

export const PROCEDURAL: ProceduralEntry[] = [
  { kind: "procedural", id: "proc:ready", name: "Ready (hip)", duration: fixed(2), thumbAt: 0.5,
    blurb: "Standing, gun at the hip.",
    tp: (w) => ({ input: pose(w) }), fp: { frame: (vm) => vm.setAim(0) } },
  { kind: "procedural", id: "proc:aim", name: "Aim down sights", duration: fixed(2.4), thumbAt: 0.5,
    blurb: "Hip to the sights and back.",
    tp: (w, t, d) => ({ input: pose(w, { aim: there(t, d) }) }), fp: { frame: (vm, _w, t) => vm.setAim(there(t, 2.4)) } },
  { kind: "procedural", id: "proc:walk", name: "Walk", duration: fixed(2), thumbAt: 0.3,
    blurb: "Third-person stride at 2.5 m/s.", tp: (w) => ({ input: pose(w, { speed: 2.5 }) }) },
  { kind: "procedural", id: "proc:run", name: "Run", duration: fixed(1.6), thumbAt: 0.3,
    blurb: "Full run (6 m/s and up).", tp: (w) => ({ input: pose(w, { speed: 7 }) }) },
  { kind: "procedural", id: "proc:walk-aimed", name: "Walk (aimed)", duration: fixed(2), thumbAt: 0.3,
    blurb: "Walking clip legs under the gun's aimed hold (2.5 m/s).", tp: (w) => ({ input: pose(w, { speed: 2.5, aim: 1 }) }) },
  { kind: "procedural", id: "proc:run-aimed", name: "Run (aimed)", duration: fixed(1.6), thumbAt: 0.3,
    blurb: "Running clip legs under the gun's aimed hold (7 m/s).", tp: (w) => ({ input: pose(w, { speed: 7, aim: 1 }) }) },
  { kind: "procedural", id: "proc:walk-back", name: "Walk backwards", duration: fixed(2), thumbAt: 0.3,
    blurb: "The walk clip played in reverse (moving straight back at 2.5 m/s).", tp: (w) => ({ input: pose(w, { speed: 2.5, moveAngle: Math.PI }) }) },
  { kind: "procedural", id: "proc:walk-back-aimed", name: "Walk backwards (aimed)", duration: fixed(2), thumbAt: 0.3,
    blurb: "The reverse walk under the aimed hold.", tp: (w) => ({ input: pose(w, { speed: 2.5, aim: 1, moveAngle: Math.PI }) }) },
  { kind: "procedural", id: "proc:strafe-left", name: "Strafe left (aimed)", duration: fixed(2), thumbAt: 0.3,
    blurb: "No strafe clip yet: the walk's legs turn toward the move (up to 75°) under the aimed upper body.",
    tp: (w) => ({ input: pose(w, { speed: 2.5, aim: 1, moveAngle: Math.PI / 2 }) }) },
  { kind: "procedural", id: "proc:strafe-right", name: "Strafe right (aimed)", duration: fixed(2), thumbAt: 0.3,
    blurb: "No strafe clip yet: the walk's legs turn toward the move (up to 75°) under the aimed upper body.",
    tp: (w) => ({ input: pose(w, { speed: 2.5, aim: 1, moveAngle: -Math.PI / 2 }) }) },
  ...([1, -1] as const).map((sign): ProceduralEntry => ({ kind: "procedural",
    id: `proc:strafe-${sign === 1 ? "left" : "right"}-hip`, name: `Strafe ${sign === 1 ? "left" : "right"} (hip)`,
    duration: fixed(2), thumbAt: 0.3, blurb: "The forward walk turned sideways under the hip hold.",
    tp: (w) => ({ input: pose(w, { speed: 2.5, moveAngle: sign * Math.PI / 2 }) }) })),
  { kind: "procedural", id: "proc:run-diag", name: "Run diagonal (forward-left)", duration: fixed(1.6), thumbAt: 0.3,
    blurb: "Running at 45° to where you face: legs turned, upper body aiming ahead.", tp: (w) => ({ input: pose(w, { speed: 7, aim: 1, moveAngle: Math.PI / 4 }) }) },
  { kind: "procedural", id: "proc:air", name: "Airborne", duration: fixed(1.5), thumbAt: 0.5,
    blurb: "Legs tucked in the air.", tp: (w) => ({ input: pose(w, { onGround: false }) }) },
  { kind: "procedural", id: "proc:fire", name: "Fire (hip)", duration: fixed(1.6), thumbAt: 0.12,
    blurb: "One hip shot: the gun's recoil pose (pistol blowback, Boomstick fling...).",
    shots: { at: 0 },
    tp: (w, t) => ({ input: pose(w, { fling: flings(w) ? flingAt(t) : 0 }) }),
    fp: { frame: (vm) => vm.setAim(0) } },
  { kind: "procedural", id: "proc:fire-aimed", name: "Fire (aimed)", duration: fixed(1.6), thumbAt: 0.12,
    blurb: "One braced shot from the sights (smaller poses).",
    shots: { at: 0, aimed: true },
    tp: (w, t) => ({ input: pose(w, { aim: 1, fling: flings(w) ? flingAt(t) * 0.5 : 0 }) }),
    fp: { frame: (vm) => vm.setAim(1) } },
  { kind: "procedural", id: "proc:reload", name: "Reload", duration: (w) => TUNING.weapons[w].reload + 0.6, thumbAt: 0.45,
    blurb: "The placeholder reload: dip and roll (first person only).",
    fp: { frame: (vm, w, t) => vm.setReload((t - 0.3) / TUNING.weapons[w].reload) } },
  { kind: "procedural", id: "proc:switch", name: "Weapon switch", duration: fixed(1.2), thumbAt: 0.24,
    blurb: "The first-person viewmodel swaps to the selected weapon and eases it up from its dip.",
    fp: { start: (vm, w) => { vm.show(w === "pistol" ? "shotgun" : "pistol"); vm.resetEditorMotion(); },
      frame: (vm, w, t) => { if (t >= 0.25 && vm.weapon !== w) vm.show(w); } } },
  { kind: "procedural", id: "proc:block", name: "Shield brace", duration: fixed(2), thumbAt: 0.5, weapons: ["shield"],
    blurb: "The operator raises the Yeet Shield to cover the front.",
    tp: (w, t, d) => ({ input: pose(w, { aim: there(t, d) }) }), fp: { frame: (vm, _w, t) => vm.setAim(there(t, 2)) } },
  { kind: "procedural", id: "proc:slash", name: "Slash", duration: fixed(0.9), thumbAt: 0.3, weapons: ["reaper", "sakura", "axe"],
    blurb: "Gunblade forehand sweep.",
    tp: (w, t) => ({ input: pose(w, { slash: t < 0.5 ? t / 0.5 : 0 }) }), fp: { start: (vm, w) => vm.slashed(w, 1) } },
  { kind: "procedural", id: "proc:axe-slash", name: "Kaboomerax slash", duration: fixed(0.9), thumbAt: 0.3, weapons: ["axe"],
    blurb: "The shared third-person sweep and the axe’s first-person swing.",
    tp: (w, t) => ({ input: pose(w, { slash: t < TUNING.axe.slash.cooldown ? t / TUNING.axe.slash.cooldown : 0 }) }),
    fp: { start: (vm, w) => vm.slashed(w, 1) } },
  { kind: "procedural", id: "proc:air-slash", name: "Airborne slash", duration: fixed(0.9), thumbAt: 0.3, weapons: ["reaper", "sakura", "axe"],
    blurb: "The shared slash over the airborne pose.",
    tp: (w, t) => ({ input: pose(w, { onGround: false, slash: t < 0.5 ? t / 0.5 : 0 }) }),
    fp: { start: (vm, w) => vm.slashed(w, 1) } },
  { kind: "procedural", id: "proc:slash-back", name: "Slash (backhand)", duration: fixed(0.9), thumbAt: 0.3, weapons: ["sakura"],
    blurb: "The Sakura's alternate cut in a combo.", fp: { start: (vm, w) => vm.slashed(w, 2) } },
  sakuraEndings(),
  sakuraChain("proc:sakura-combo", "Sakura six-cut chain", 0.4, SAKURA_TIMING.swing, "All six cuts pressed in time; the last spins up to high right and launches."),
  { ...sakuraChain("proc:sakura-eyes", "Sakura chain, third person through the eyes", 0.4, SAKURA_TIMING.swing,
    "The third-person six cuts seen from the operator's head."), eyes: true, fp: undefined },
  sakuraChain("proc:sakura-ultra", "Sakura Ultraslash chain", TUNING.sakura.ultra.interval, TUNING.sakura.ultra.interval, "The same six cuts at ULTRASLASH speed."),
  { kind: "procedural", id: "proc:ultra", name: "Ultraslash", duration: fixed(1.2), thumbAt: 0.3, weapons: ["sakura"],
    blurb: "The bigger, slower sweep.", fp: { start: (vm) => vm.ultra() } },
  { kind: "procedural", id: "proc:throw", name: "Grenade throw", duration: fixed(1.2), thumbAt: 0.1, weapons: ["grenade"],
    blurb: "Wind up overhead, release, and follow through with an empty hand.",
    fp: { start: (vm) => vm.fired("grenade", 0), frame: (vm) => vm.setEmpty(true) } },
  { kind: "procedural", id: "proc:grenade-empty", name: "Grenade throw and restock", duration: (w) => TUNING.weapons[w].reload + 0.4,
    thumbAt: 0.5, weapons: ["grenade"], blurb: "An empty hand after the throw, until the next grenade is ready.",
    fp: { start: (vm) => vm.fired("grenade", 0), frame: (vm, w, t) => vm.setEmpty(t < TUNING.weapons[w].reload) } },
  { kind: "procedural", id: "proc:copter", name: "Gatling stream", duration: fixed(2), thumbAt: 0.4, weapons: ["copter"],
    blurb: "Held fire: constant judder and kicks.",
    shots: { at: 0, every: TUNING.weapons.copter.cooldown },
    tp: (w) => ({ input: pose(w) }), fp: { copter: true } },
  { kind: "procedural", id: "proc:fling", name: "Boomstick fling", duration: fixed(1.4), thumbAt: 0.2,
    blurb: "Launched backwards: legs thrown up in front.",
    tp: (w, t) => ({ input: pose(w, { fling: flingAt(t) }) }) },
  flipEntry("flip", "Reaper’s Kick backflip", -1, 0),
  flipEntry("flip-front", "Reaper’s Kick front flip", 1, 0),
  flipEntry("flip-left", "Reaper’s Kick cartwheel left", 0, -1),
  flipEntry("flip-right", "Reaper’s Kick cartwheel right", 0, 1),
  { kind: "procedural", id: "proc:tumble", name: "Tumble", duration: fixed(2), thumbAt: 0.4,
    blurb: "Limbs flailing through the head-over-heels tumble.",
    tp: (w, t) => ({ input: pose(w, { tumbling: true, onGround: false }), pitch: tumblePitch(t) }) },
  { kind: "procedural", id: "proc:kneel", name: "Hero landing", duration: fixed(1.2), thumbAt: 0.32, weapons: ["reaper"],
    blurb: "Drop into the kneel, plant the free hand, and return it to the foregrip as the body rises.", tp: (w, t) => {
      const landing = TUNING.reaper.heroLanding;
      const k = Math.min(1, Math.max(0, (t - 0.3) / landing.time));
      const kneel = k < 0.15 ? k / 0.15 : (1 - k) / 0.85;
      return { input: pose(w, { kneel }), heightOffset: -heroLandingBodyDrop(kneel * landing.kneel) };
    } },
  { kind: "procedural", id: "proc:ko", name: "Knocked out", duration: fixed(1.5), thumbAt: 0.5,
    blurb: "The shared limp pose rotates through a knockout tumble with empty hands.",
    tp: (w, t) => ({ input: pose(w, { dead: true }), pitch: t * 8 }) },
  { kind: "procedural", id: "proc:heal", name: "Healing", duration: fixed(2), thumbAt: 0.5,
    blurb: "Using a health pack.", tp: (w) => ({ input: pose(w, { healing: true }) }),
    fp: { frame: (vm) => vm.setTreatment(true) } },
  { kind: "procedural", id: "proc:hook", name: "Hook hold", duration: fixed(2), thumbAt: 0.6, weapons: ["reaper"],
    blurb: "Reaper's Kick hooked onto someone: blade on its side.",
    tp: (w) => ({ input: pose(w, { hook: true }) }), fp: { frame: (vm) => vm.setHold("hook") } },
  { kind: "procedural", id: "proc:stance", name: "Reverse stance", duration: fixed(2), thumbAt: 0.6, weapons: ["sakura"],
    blurb: "The Sakura held backwards (dash stance).",
    tp: (w) => ({ input: pose(w, { stance: true }) }), fp: { frame: (vm) => vm.setHold("stance") } },
  { kind: "procedural", id: "proc:raise", name: "Raised axe", duration: fixed(2), thumbAt: 0.6, weapons: ["axe"],
    blurb: "Rocket Axe raised with F held.", fp: { frame: (vm) => vm.setHold("raise") } },
  ...getUpEntries(),
];
