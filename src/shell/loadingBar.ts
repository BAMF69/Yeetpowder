// ---------------------------------------------------------------------------
// loadingBar.ts
// Purpose : What the loading bar shows. The loaders report only a few coarse stages (some none at all when sounds
//           are already cached), so the bar sat at 0 % and then jumped (playtest 2026-12-08). It now creeps on its
//           own and takes the real figure whenever that is further along.
// Usage   : shown = loadingShown(shown, loaded, secondsOnScreen)   // each frame; loaded is 0..1, 1 = ready
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------

export const LOADING_BAR = {
  /** Shown before the first frame (building the world can block that frame for a while). */
  start: 0.05,
  /** The creep approaches this and never passes it: 100 % means ready. */
  ceiling: 0.9,
  /** Seconds for the creep to cover about two thirds of its way. */
  creepSeconds: 6,
  /** The bar takes at least this long to fill, so a cached load does not flash by. */
  minSeconds: 0.6,
};

export function loadingShown(prev: number, loaded: number, t: number): number {
  const { start, ceiling, creepSeconds, minSeconds } = LOADING_BAR;
  const creep = start + (ceiling - start) * (1 - Math.exp(-t / creepSeconds));
  const target = loaded >= 1 ? t / minSeconds : Math.max(loaded, creep);
  return Math.min(1, Math.max(prev, target));
}
