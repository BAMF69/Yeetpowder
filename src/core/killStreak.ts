// ---------------------------------------------------------------------------
// killStreak.ts
// Purpose : Knockouts in a row per seat without being knocked out yourself, and which counts earn a callout.
// Usage   : const call = streaks.down(e.by, e.target, killerIsDown)  // on pvpDown; call.stamp + "vo_<call.line>"
//           streaks.observe(slot, player.dead)  // each frame: deaths with no pvpDown (own blast, shark) end it too
//           streaks.reset()                     // a new match
// Notes   : Pure, so the rules are unit tested. Counted from the events each screen sees, so someone who joins a
//           match late starts counting from when they joined.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------

export const STREAK = {
  /** The counter shows from this many in a row. */
  showFrom: 2,
  /**
   * Counts that stamp and speak, each with alternates picked at random. Rex says what the stamp says: alternate n
   * is the line streak_<at>_<a, b ...> (data/dialogue.json).
   */
  tiers: [
    { at: 2, stamps: ["TWO IN A ROW!", "DOUBLE YEET!"] },
    { at: 3, stamps: ["HAT TRICK!", "ON A ROLL!"] },
    { at: 4, stamps: ["QUAD KO!", "FOUR ON THE FLOOR!"] },
    { at: 5, stamps: ["RAMPAGE!", "FRENZY!"] },
    { at: 7, stamps: ["UNSTOPPABLE!", "CARNAGE!"] },
    { at: 10, stamps: ["YEET MASTER!", "YEET GOD!"] },
  ],
  /** Past the last tier, it is called again every this many. */
  repeatEvery: 5,
};

export type StreakTier = (typeof STREAK.tiers)[number];
export interface StreakCall { stamp: string; line: string }

/** The tier a streak of `count` reaches just now, or null. */
export function streakTier(count: number): StreakTier | null {
  const top = STREAK.tiers[STREAK.tiers.length - 1];
  if (count > top.at) return (count - top.at) % STREAK.repeatEvery === 0 ? top : null;
  return STREAK.tiers.find((t) => t.at === count) ?? null;
}

/** One of a tier's alternates (`roll` 0 to 1). */
export function streakCall(tier: StreakTier, roll: number): StreakCall {
  const i = Math.min(tier.stamps.length - 1, Math.floor(roll * tier.stamps.length));
  return { stamp: tier.stamps[i], line: `streak_${tier.at}_${"abcdefgh"[i]}` };
}

export class KillStreaks {
  private counts: number[] = [];

  count(slot: number): number { return this.counts[slot] ?? 0; }

  /**
   * One knockout: ends the target's streak and adds to the killer's. `killerDown`: a grenade or rocket that lands
   * after its owner was knocked out counts for the score but not for a streak. Returns the killer's new callout.
   */
  down(by: number, target: number, killerDown = false, roll = Math.random()): StreakCall | null {
    this.counts[target] = 0;
    if (by < 0 || by === target || killerDown) return null;
    this.counts[by] = this.count(by) + 1;
    const tier = streakTier(this.counts[by]);
    return tier && streakCall(tier, roll);
  }

  observe(slot: number, dead: number): void {
    if (dead > 0) this.counts[slot] = 0;
  }

  reset(): void { this.counts = []; }
}
