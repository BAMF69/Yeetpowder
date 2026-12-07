// ---------------------------------------------------------------------------
// koRoll.ts
// Purpose : The head-over-heels roll of another player's figure: it spins while tumbling or knocked out and
//           settles upright in a get-up. Shared by YeetWorld (solo / online) and ArenaWorld (split-screen, TV,
//           spectators), so a KO reads the same everywhere (playtest 2026-12-06: split-screen KOs lay flat).
// Usage   : roll = koRoll(roll, playerState, dt); figure quaternion = facing(yaw) * rotateX(roll)
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-06 (moved out of YeetWorld.ts)
// ---------------------------------------------------------------------------

/** Spin rate (rad/s) when the sim gave no tumble roll (a knockout without one). */
export const KO_DEFAULT_ROLL = 8;

/**
 * A tumble's head-over-heels roll settling as the body lands in a get-up: the nearest upright turn (whole turns
 * dropped, so it never unwinds) in about a tenth of a second. The get-up clip lies the body down itself.
 */
export function settleRoll(roll: number, dt: number): number {
  const r = Math.atan2(Math.sin(roll), Math.cos(roll));
  return Math.abs(r) < 1e-3 ? 0 : r * Math.exp(-25 * dt);
}

/** Next frame's roll for a figure in this state. */
export function koRoll(roll: number, st: { tumbling: number; dead: number; tumbleRoll?: number; getUp?: number }, dt: number): number {
  if (st.tumbling > 0 || st.dead > 0) return roll + (st.tumbleRoll || KO_DEFAULT_ROLL) * dt;
  return (st.getUp ?? 0) > 0 ? settleRoll(roll, dt) : 0;
}

// ---------------------------------------------------------------------------
// End of koRoll.ts
// ---------------------------------------------------------------------------
