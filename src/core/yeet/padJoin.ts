// ---------------------------------------------------------------------------
// padJoin.ts
// Purpose : "Press A to join" for a second controller while one player is in a match on their own
//           (solo Quick Play, YeetWorld). Watches the pads' buttons and says which pad asked to join.
// Usage   : const watch = new PadJoinWatch(); each frame:
//           const pad = watch.step(navigator.getGamepads(), keyboardInUse)  // a pad index, or null
// Notes   : Player 1's own pad is the first pad that pressed anything while player 1 was not on keyboard/mouse;
//           its buttons never count as a join (its START is the pause menu). With player 1 on keyboard and mouse,
//           any pad's A joins. Standard mapping: A = button 0 (core/yeet/couch.ts). START is not a join button: the shell
//           pauses on START from any pad, so it would open the menu over the new split-screen.
//           Playtest 2026-12-06: adding a second player meant opening the menu.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-06
// ---------------------------------------------------------------------------

/** The buttons that ask to join (standard gamepad mapping). */
export const JOIN_BUTTONS = [0] as const;

/** The part of a Gamepad this needs (so tests can pass plain objects). */
export interface PadLike { connected: boolean; buttons: readonly { pressed: boolean; value: number }[] }

export class PadJoinWatch {
  /** Player 1's pad, once known. */
  primary: number | null = null;
  private prev: boolean[][] = [];

  /** Returns the index of a pad that just pressed A and is not player 1's, else null. */
  step(pads: readonly (PadLike | null | undefined)[], keyboardInUse: boolean): number | null {
    let join: number | null = null;
    pads.forEach((pad, i) => {
      const now = pad?.connected ? pad.buttons.map((b) => b.pressed || b.value > 0.5) : [];
      const was = this.prev[i] ?? [];
      this.prev[i] = now;
      if (!pad?.connected) { if (this.primary === i) this.primary = null; return; }
      const edge = (b: number) => !!now[b] && !was[b];
      const anyEdge = now.some((_, b) => edge(b));
      if (!anyEdge) return;
      if (this.primary === null && !keyboardInUse) { this.primary = i; return; }
      if (i === this.primary || join !== null) return;
      if (JOIN_BUTTONS.some(edge)) join = i;
    });
    return join;
  }
}

// ---------------------------------------------------------------------------
// End of padJoin.ts
// ---------------------------------------------------------------------------
