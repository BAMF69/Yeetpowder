// ---------------------------------------------------------------------------
// healPose.ts
// Purpose : The first-person health pack's motion while it heals (playtest 2026-12-09: "health pack needs an
//           animation to show it is working"). The pack rises into view, is pressed in once per heal tick (the same
//           beat as the heal_tick sound and the HUD pulse), and lifts away as the treatment ends.
// Usage   : const p = healPose(progress, TUNING.supplies.applyTime, TUNING.supplies.healTick)
//           then offset the pack by p.y / p.z, tip it by p.pitch, squash it by p.squash.
// Notes   : Pure maths, no three: unit tested in tests/healPose.test.ts. Offsets are metres in view space.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-09
// ---------------------------------------------------------------------------

export interface HealPose { y: number; z: number; pitch: number; squash: number }

/** Shape of the motion, in one place for tuning. */
export const HEAL_POSE = {
  /** Seconds to rise into view and to lift away at the end. */
  rise: 0.25,
  lift: 0.2,
  /** How far below its held spot the pack starts (m) and how high it lifts away at the end (m). */
  low: 0.3,
  high: 0.12,
  /** Each press: pushed this far from the camera (m), squashed by this fraction, over this fraction of a tick. */
  press: 0.06,
  squash: 0.12,
  pressShare: 0.35,
  /** Tilted toward the camera while held (radians), so the red cross faces you. */
  tilt: 0.35,
} as const;

const smooth = (t: number): number => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

/** `progress` 0..1 through a treatment of `applyTime` seconds; 0 also means "not healing" (rest pose). */
export function healPose(progress: number, applyTime: number, tick: number): HealPose {
  if (progress <= 0 || progress >= 1) return { y: 0, z: 0, pitch: 0, squash: 0 };
  const t = progress * applyTime;
  const inT = smooth(t / HEAL_POSE.rise);
  const outT = smooth((t - (applyTime - HEAL_POSE.lift)) / HEAL_POSE.lift);
  // a press at the start of each tick after the first: quick in, eased out
  const phase = (t % tick) / tick;
  const pressing = t >= tick && phase < HEAL_POSE.pressShare ? Math.sin(Math.PI * phase / HEAL_POSE.pressShare) : 0;
  return {
    y: -HEAL_POSE.low * (1 - inT) + HEAL_POSE.high * outT,
    z: -HEAL_POSE.press * pressing,
    pitch: HEAL_POSE.tilt * inT * (1 - outT),
    squash: HEAL_POSE.squash * pressing,
  };
}
