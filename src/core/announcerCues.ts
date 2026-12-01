// ---------------------------------------------------------------------------
// announcerCues.ts
// Purpose : Which announcer lines a change in the match brings (docs/audio/ANNOUNCER_SCRIPT.md sections 3 and 4):
//           the start, one minute / ten seconds left, last life, match point, time up, and the result.
// Usage   : const cues = matchCues(prev, next, ctx)   // ids like "fight", "time", "you_win"; play them in order
// Notes   : Pure (no audio, no DOM) so the rules are unit tested. A line id can have variants in data/dialogue.json
//           (fight_a, fight_b); the player picks one. Lines with no trigger in the game yet (countdown, sudden death)
//           are not here: the room has no countdown, and a timed tie ends as a draw.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

export interface CueMatch {
  phase: "waiting" | "playing" | "finished";
  remaining: number;
  lives: number[];
  winners: number[];
}

export interface CueContext {
  me: number;
  mode: "kills" | "lives" | "timed" | "ringout";
  scoreLimit: number;
  startLives: number;
  minutes: number;
  /** My knockouts before and after this change (kills and ring-out modes). */
  kosBefore: number;
  kosNow: number;
}

/** Announcer ids for the step from `prev` to `next` (prev null: the first status seen, nothing to compare). */
export function matchCues(prev: CueMatch | null, next: CueMatch, c: CueContext): string[] {
  if (!prev) return [];
  const out: string[] = [];
  if (prev.phase !== "playing" && next.phase === "playing") out.push("fight");
  if (next.phase === "playing") {
    if (c.mode === "timed") {
      if (c.minutes > 1 && prev.remaining > 60 && next.remaining <= 60) out.push("one_minute");
      if (prev.remaining > 10 && next.remaining <= 10) out.push("ten_seconds");
    }
    if (c.mode === "lives" && c.startLives > 1 && prev.lives[c.me] > 1 && next.lives[c.me] === 1) out.push("last_life");
    if ((c.mode === "kills" || c.mode === "ringout") && c.scoreLimit > 1
      && c.kosBefore < c.scoreLimit - 1 && c.kosNow === c.scoreLimit - 1) out.push("match_point");
  }
  if (prev.phase === "playing" && next.phase === "finished") {
    if (c.mode === "timed" && next.remaining <= 0) out.push("time");
    out.push(...resultCues(next, c));
  }
  return out;
}

/** The result lines: a draw, or a win (flawless in lives mode with no life lost), or a loss. */
export function resultCues(m: CueMatch, c: CueContext): string[] {
  if (m.winners.length > 1) return ["draw"];
  if (m.winners[0] === c.me) {
    return c.mode === "lives" && m.lives[c.me] === c.startLives ? ["you_win", "flawless"] : ["you_win"];
  }
  return ["you_lose"];
}

/** Picks one id from the variants a line has (`id` itself, or `id_a`, `id_b` ...); null when none exist. */
export function pickVariant(id: string, has: (id: string) => boolean, roll: number): string | null {
  const ids = has(id) ? [id] : [];
  for (const suffix of "abcdefgh") if (has(`${id}_${suffix}`)) ids.push(`${id}_${suffix}`);
  if (!ids.length) return null;
  return ids[Math.min(ids.length - 1, Math.floor(roll * ids.length))];
}
