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
  if (prev.phase !== "playing" && next.phase === "playing") out.push(`mode_${c.mode}`, "fight");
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

/** The whole room as one shared screen sees it (couch and TV split views): every seat at once. */
export interface SharedMatch extends CueMatch {
  /** Knockouts per seat. */
  kos: number[];
  /** Seats taking part (a joined phone, a couch pad, a bot). */
  active: boolean[];
}

export interface SharedContext {
  mode: CueContext["mode"];
  scoreLimit: number;
  startLives: number;
  minutes: number;
  /** Per seat, the furthest it has been behind the top score this match (worstGaps keeps it). */
  worstGap?: number[];
  /** Seats a bot plays: a bot taking the lead gets a diss ("bot_lead"), never a seat call. */
  bots?: boolean[];
}

/** How far behind the leader a seat must have been for its lead to be a comeback. */
const COMEBACK_GAP = 3;

/** The single seat ahead of everyone on knockouts, or -1 (a tie, or nobody has one yet). */
export function leader(kos: number[], active: boolean[]): number {
  let best = -1, top = 0, tied = false;
  kos.forEach((k, i) => {
    if (!active[i]) return;
    if (k > top) { best = i; top = k; tied = false; } else if (k === top && k > 0) tied = true;
  });
  return tied ? -1 : best;
}

/** Each seat's furthest deficit behind the top active score so far (start with []; reset it for a new match). */
export function worstGaps(gaps: number[], kos: number[], active: boolean[]): number[] {
  const top = Math.max(0, ...kos.filter((_, i) => active[i]));
  return kos.map((k, i) => Math.max(gaps[i] ?? 0, active[i] ? top - k : 0));
}

/**
 * Announcer ids for a shared screen (docs/audio/ANNOUNCER_SCRIPT.md, "Split views"): match flow, and seat lines
 * that say whose moment it is ("Player two takes the lead!"), never a personal stamp nobody can place. Pseudocode:
 *   first status -> nothing;  waiting -> playing -> fight;  phones joining / leaving mid-match
 *   timed: one minute (longer matches), ten seconds;  lives: a seat down to its last life
 *   kills / ring-out: a new sole leader (a comeback when it was COMEBACK_GAP behind; a diss at the room when it is
 *   a bot), the first seat at match point
 *   results are left to the replay (it names the winner by seat)
 */
export function sharedCues(prev: SharedMatch | null, next: SharedMatch, c: SharedContext): string[] {
  if (!prev) return [];
  const out: string[] = [];
  if (prev.phase !== "playing" && next.phase === "playing") return [`mode_${c.mode}`, "fight"];
  if (next.phase !== "playing") return out;
  const joined = next.active.some((on, i) => on && !prev.active[i]);
  const left = prev.active.some((on, i) => on && !next.active[i]);
  if (joined) out.push("player_joined");
  else if (left) out.push("player_left");
  if (c.mode === "timed") {
    if (c.minutes > 1 && prev.remaining > 60 && next.remaining <= 60) out.push("one_minute");
    if (prev.remaining > 10 && next.remaining <= 10) out.push("ten_seconds");
  }
  if (c.mode === "lives" && c.startLives > 1) {
    next.lives.forEach((l, i) => { if (next.active[i] && prev.lives[i] > 1 && l === 1) out.push(`last_life_${i + 1}`); });
  }
  if (c.mode === "kills" || c.mode === "ringout") {
    const was = leader(prev.kos, prev.active), now = leader(next.kos, next.active);
    if (now >= 0 && now !== was) {
      out.push(c.bots?.[now] ? "bot_lead" : (c.worstGap?.[now] ?? 0) >= COMEBACK_GAP ? "comeback" : `lead_${now + 1}`);
    }
    const point = c.scoreLimit - 1;
    if (c.scoreLimit > 1 && Math.max(0, ...prev.kos) < point && Math.max(0, ...next.kos) >= point) out.push("match_point");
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

/** What the Yeet of the Match replay shows, for Rex's line over it. */
export interface YotmShot {
  /** How the knockout happened: a weapon id, or "blast", "shark", "bonk", "yeetreap". */
  how?: string;
  /** Top speed in the clip (m/s). */
  speed: number;
  /** Highest point the yeeted player reached (m). */
  height: number;
  /** The knockout was a bot's. */
  byBot?: boolean;
}
export const YOTM = { far_speed: 28, high_m: 16 };
const BLASTS = new Set(["blast", "drum", "truck", "barrel", "grenade", "rocket", "crash"]);

/** Rex's line over the Yeet of the Match (docs/audio/JAM_AUDIO_SCRIPT.md 3c): what the replay shows, else a fallback. */
export function yotmCue(s: YotmShot): string {
  if (s.how === "shark") return "yotm_shark";
  if (s.how && BLASTS.has(s.how)) return "yotm_blast";
  if (s.byBot) return "yotm_bot";
  if (s.height >= YOTM.high_m) return "yotm_high";
  if (s.speed >= YOTM.far_speed) return "yotm_far";
  return "yotm_any";
}
