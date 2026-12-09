// ---------------------------------------------------------------------------
// sakuraCombo.ts
// Purpose : Six-Shot Sakura's six cuts as keyframes of one continuous blade path: each cut starts on the pose the
//           one before ended on, so a chain (or an ULTRASLASH, 0.07 s a cut) never jumps. The sixth spins, rises to
//           high right and launches. First person (viewmodel.ts) and third person (operativePose.ts) map the same numbers.
// Usage   : const p = sakuraCutPose(cut, secondsSinceCut, swingSeconds)   // null: back at guard
// Notes   : Presentation only; hits are the sim's. x/y/z are hand offsets from guard in "reaches" (x + right,
//           y + up, z + forward); yaw/pitch/roll are the blade's turn from guard in degrees (yaw + right,
//           pitch + tip up); twist is the shoulders (-1 left .. 1 right); spin is whole turns of the body.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
export interface BladePose {
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
  twist: number; spin: number;
}

const pose = (x: number, y: number, z: number, yaw: number, pitch: number, roll: number, twist = 0): BladePose =>
  ({ x, y, z, yaw, pitch, roll, twist, spin: 0 });

export const GUARD = pose(0, 0, 0, 0, 0, 0);

/** Where each cut ends; cut n runs from ENDS[n - 1] to ENDS[n] (0 is guard). */
export const ENDS: readonly BladePose[] = [
  GUARD,
  pose(-1.1, 0, 0, -80, -25, 80, -1), // 1: flat cut to the left
  pose(0.8, 0.6, 0, 75, 12, -40, 0.9), // 2: rising backhand out to the right
  pose(-0.7, -0.4, 0.2, -30, -82, 50, -0.8), // 3: down to the left, tip at the ground
  pose(0.2, 1.1, 0, 10, 75, -20, 0.3), // 4: up to straight overhead
  pose(-0.2, -0.3, 0.5, 0, -45, 10, -0.2), // 5: chop straight down the middle
  pose(0.6, 1.1, 0.1, 50, 55, -40, 0.8), // 6: spinning rise to high right
];

/** Halfway through each cut: the blade out in front, which gives the swing its arc. */
export const MIDS: readonly BladePose[] = [
  pose(-0.6, 0.15, 1, 0, -20, 80),
  pose(-0.3, 0.2, 1, 0, -15, -70),
  pose(-0.2, 0.2, 1, -5, -20, 45),
  pose(-0.2, 0.2, 1, 0, -15, -50),
  pose(0, 0.4, 1, 0, 10, 0),
  pose(-0.2, 0.2, 1, 0, -5, -50),
];

export const SAKURA_CUTS = MIDS.length;
/** The cut that turns the whole body round. */
const SPIN_CUT = 6;

export const SAKURA_TIMING = {
  /** s a hand-pressed cut takes to swing (ULTRASLASH passes its own, much shorter). */
  swing: 0.2,
  /** s from a cut's start that its end pose is held for the next press; the sixth lets go sooner (the combo restarts). */
  hold: 0.65,
  lastHold: 0.36,
  /** s to ease back to guard when no press came. */
  back: 0.2,
};

const KEYS = Object.keys(GUARD) as (keyof BladePose)[];
const smooth = (k: number) => k * k * (3 - 2 * k);
/** How far through its path a swing is at u (0..1) of its time: the shot kicks it off fast and it settles in. */
export const sakuraSwingEase = (u: number): number => 1 - (1 - Math.min(1, Math.max(0, u))) ** 3;
const blend = (f: (key: keyof BladePose) => number): BladePose =>
  Object.fromEntries(KEYS.map((k) => [k, f(k)])) as unknown as BladePose;

/** How much of each key a moment of a cut is made of: the pose before, the middle, the end and guard (they sum to 1). */
export interface CutWeights { from: number; mid: number; to: number; guard: number }

export function sakuraCutWeights(cut: number, since: number, swing: number = SAKURA_TIMING.swing): CutWeights | null {
  if (!Number.isInteger(cut) || cut < 1 || cut > SAKURA_CUTS || since < 0) return null;
  if (since < swing) {
    const e = sakuraSwingEase(since / swing), u = 1 - e;
    // a quadratic curve that passes through the middle key (its control point is 2 * mid - (from + to) / 2)
    return { from: u * u - u * e, mid: 4 * u * e, to: e * e - u * e, guard: 0 };
  }
  const hold = cut === SAKURA_CUTS ? SAKURA_TIMING.lastHold : SAKURA_TIMING.hold;
  const k = (since - Math.max(swing, hold)) / SAKURA_TIMING.back;
  if (k >= 1) return null;
  const e = smooth(Math.max(0, k));
  return { from: 0, mid: 0, to: 1 - e, guard: e };
}

export function sakuraCutPose(cut: number, since: number, swing: number = SAKURA_TIMING.swing): BladePose | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const a = ENDS[cut - 1], b = ENDS[cut], m = MIDS[cut - 1];
  const out = blend((k) => w.from * a[k] + w.mid * m[k] + w.to * b[k] + w.guard * GUARD[k]);
  out.spin = cut === SPIN_CUT && since < swing ? sakuraSwingEase(since / swing) : 0;
  return out;
}
