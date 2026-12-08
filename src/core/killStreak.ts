// ---------------------------------------------------------------------------
// killStreak.ts
// Purpose : Knockouts in a row per seat without being knocked out yourself, and which counts earn a callout.
// Usage   : const tier = streaks.down(e.by, e.target, killerIsDown)  // on pvpDown; tier -> stamp + "vo_streak_<at>"
//           streaks.observe(slot, player.dead)  // each frame: deaths with no pvpDown (own blast, shark) end it too
//           streaks.reset()                     // a new match
// Notes   : Pure, so the rules are unit tested. Counted from the events each screen sees, so someone who joins a
//           match late starts counting from when they joined.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------

export const STREAK = {
  /** The counter shows from this many in a row. */
  showFrom: 2,
  /** Counts that stamp and speak. Rex's line ids are streak_<at> (data/dialogue.json). */
  tiers: [
    { at: 3, stamp: "ON A ROLL!" },
    { at: 5, stamp: "RAMPAGE!" },
    { at: 7, stamp: "UNSTOPPABLE!" },
    { at: 10, stamp: "YEET GOD!" },
  ],
  /** Past the last tier, it is called again every this many. */
  repeatEvery: 5,
};

export type StreakTier = (typeof STREAK.tiers)[number];

/** The callout a streak of `count` earns just now, or null. */
export function streakTier(count: number): StreakTier | null {
  const top = STREAK.tiers[STREAK.tiers.length - 1];
  if (count > top.at) return (count - top.at) % STREAK.repeatEvery === 0 ? top : null;
  return STREAK.tiers.find((t) => t.at === count) ?? null;
}

export class KillStreaks {
  private counts: number[] = [];

  count(slot: number): number { return this.counts[slot] ?? 0; }

  /**
   * One knockout: ends the target's streak and adds to the killer's. `killerDown`: a grenade or rocket that lands
   * after its owner was knocked out counts for the score but not for a streak. Returns the killer's new callout.
   */
  down(by: number, target: number, killerDown = false): StreakTier | null {
    this.counts[target] = 0;
    if (by < 0 || by === target || killerDown) return null;
    this.counts[by] = this.count(by) + 1;
    return streakTier(this.counts[by]);
  }

  observe(slot: number, dead: number): void {
    if (dead > 0) this.counts[slot] = 0;
  }

  reset(): void { this.counts = []; }
}
