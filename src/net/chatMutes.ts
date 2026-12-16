// ---------------------------------------------------------------------------
// chatMutes.ts
// Purpose : Who this player has muted in chat. Muting is the receiver's own choice: nothing is sent to the room and
//           nobody is told. A mute is by seat, so it ends when that seat empties (the next person to sit there is not
//           the one you muted).
// Usage   : const m = new ChatMutes(); m.mute(3, "Bravo"); m.has(3); m.forgetAbsent(snapshot.present); m.list()
// Notes   : Not saved between visits: seats are not people. No DOM, so it is unit tested (tests/chatMutes.test.ts).
// Authored: Written with Claude
// ---------------------------------------------------------------------------
export class ChatMutes {
  private readonly bySeat = new Map<number, string>();

  has(slot: number): boolean { return this.bySeat.has(slot); }

  mute(slot: number, name: string): void {
    if (Number.isInteger(slot) && slot >= 0) this.bySeat.set(slot, name);
  }

  unmute(slot: number): void { this.bySeat.delete(slot); }

  /** Drops the mute of every seat that is no longer occupied; `present` is the snapshot's seat list. */
  forgetAbsent(present: readonly boolean[]): void {
    for (const slot of [...this.bySeat.keys()]) if (!present[slot]) this.bySeat.delete(slot);
  }

  /** Muted people by seat, for the pause menu. */
  list(): { slot: number; name: string }[] {
    return [...this.bySeat].map(([slot, name]) => ({ slot, name })).sort((a, b) => a.slot - b.slot);
  }
}
