// ---------------------------------------------------------------------------
// idlePolicy.ts
// Purpose : Limits that stop connections nobody is using from costing relay traffic (ADR 0013): a remote player who
//           gives no real input is warned, then removed (a bot takes the seat); a spectator is disconnected after a
//           while. Each connected guest costs a 30-per-second stream of snapshots through the paid relay.
// Usage   : room.markRemote(slot) after a remote join; after room.step(), for (const slot of room.takeIdleKicks()) ...
//           isActiveInput(input) says whether an input counts as "playing".
// Notes   : The clock only runs while the match is on (not in a lobby waiting for the host, not on the results
//           screen). The host's own seat and couch seats are never marked remote, so they are never removed.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import type { YeetInput } from "../core/yeet/sim";

export const IDLE = {
  /** Seconds without real input during a match before a remote player is removed (BAMF69, 2026-12-14: 1:00). */
  kickAfter: 60,
  /** Seconds without real input before the warning shows (kickAfter - warnAt = the countdown). */
  warnAt: 45,
  /** Seconds a remote spectator may watch before being disconnected (they can rejoin). */
  spectatorMax: 30 * 60,
} as const;

export const KICK_REASON = "You were removed for being inactive (a minute without playing). Join again with the room code.";
export const WATCH_REASON = "Spectating ended after 30 minutes. Join again with the room code to keep watching.";

/** True for an input a person playing would give: movement, looking around, or any button. */
export function isActiveInput(i: YeetInput & { dYaw?: number; dPitch?: number }): boolean {
  if (Math.abs(i.moveX) > 0.15 || Math.abs(i.moveZ) > 0.15) return true;
  if (Math.abs(i.dYaw ?? 0) + Math.abs(i.dPitch ?? 0) > 0.002) return true;
  if (i.select >= 0) return true;
  return i.jump || i.firePressed || i.fireHeld || i.aiming || i.sprint || i.reload || i.slash || i.slashHeld || !!i.heal || !!i.spawn;
}

// ---------------------------------------------------------------------------
// End of idlePolicy.ts
// ---------------------------------------------------------------------------
