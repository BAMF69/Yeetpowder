// ---------------------------------------------------------------------------
// sakuraCombo.ts
// Purpose : Six-Shot Sakura's six cuts as keyframes of one continuous blade path: each cut starts on the pose the
//           one before ended on, so a chain (or an ULTRASLASH, 0.07 s a cut) never jumps. The sixth sweeps up and
//           launches. First person (viewmodel.ts) and third person (operativePose.ts) map the same numbers.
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
  pose(0.5, 0.9, 0, 55, 20, -40, 0.8), // 2: rising backhand to high right
  pose(-1, -0.5, 0, -65, -60, 50, -0.8), // 3: diagonal down to low left
  pose(0.5, 0.8, 0, 60, 15, -50, 0.8), // 4: diagonal up to high right
  pose(0.5, -0.7, -0.4, 120, -55, 0, 1), // 5: spin, dropping low behind
  pose(-0.1, 1.3, 0.2, -5, 70, 0, -0.3), // 6: upward sweep to overhead
];

/** Halfway through each cut: the blade out in front, which gives the swing its arc. */
const MIDS: readonly BladePose[] = [
  pose(-0.6, 0.15, 1, 0, -20, 80),
  pose(-0.3, 0.2, 1, 0, -15, -70),
  pose(-0.2, 0.2, 1, -5, -20, 45),
  pose(-0.2, 0.2, 1, 0, -15, -50),
  pose(-0.9, 0.3, 0.5, -90, -25, 80),
  pose(0, -0.4, 1, 10, -20, 0),
];

export const SAKURA_CUTS = MIDS.length;
/** The cut that turns the whole body round. */
const SPIN_CUT = 5;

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
const blend = (f: (key: keyof BladePose) => number): BladePose =>
  Object.fromEntries(KEYS.map((k) => [k, f(k)])) as unknown as BladePose;

export function sakuraCutPose(cut: number, since: number, swing: number = SAKURA_TIMING.swing): BladePose | null {
  if (!Number.isInteger(cut) || cut < 1 || cut > SAKURA_CUTS || since < 0) return null;
  const a = ENDS[cut - 1], b = ENDS[cut], m = MIDS[cut - 1];
  if (since < swing) {
    const e = smooth(since / swing), u = 1 - e;
    // a quadratic curve that passes through the middle key
    const out = blend((k) => u * u * a[k] + 2 * u * e * (2 * m[k] - (a[k] + b[k]) / 2) + e * e * b[k]);
    out.spin = cut === SPIN_CUT ? e : 0;
    return out;
  }
  const hold = cut === SAKURA_CUTS ? SAKURA_TIMING.lastHold : SAKURA_TIMING.hold;
  const k = (since - Math.max(swing, hold)) / SAKURA_TIMING.back;
  if (k >= 1) return null;
  const e = smooth(Math.max(0, k));
  return blend((key) => b[key] + (GUARD[key] - b[key]) * e);
}
