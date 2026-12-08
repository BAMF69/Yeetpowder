// ---------------------------------------------------------------------------
// barks.ts
// Purpose : Decides when an operator bark plays. barkCues() reads what changed in a player between two frames;
//           BarkDirector holds most of those back (chance, one at a time, cooldowns, the announcer first) so eight
//           players do not turn into noise. Engine-free; the numbers are data/operator_barks.json "playback".
// Usage   : const cues = barkCues(before, now, rules); director.offer(slot, kind, own, nowS, announcerBusy);
//           each frame director.due(nowS, announcerBusy); after playing one, director.played(play, nowS, seconds).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
export const BARK_KINDS = ["ko_out", "ko", "launched", "landing", "spawn", "standup", "jump"] as const;
export type BarkKind = typeof BARK_KINDS[number];

export interface BarkRule { priority: number; chance: number; over_announcer?: boolean; always_own?: boolean; wait_s?: number }
export interface BarkRules {
  others: readonly string[];
  gap_s: number;
  player_cooldown_s: number;
  min_land_speed: number;
  kinds: Record<BarkKind, BarkRule>;
}

/** The parts of a player's state the cues are read from (a snapshot: the sim changes its players in place). */
export interface BarkBody { dead: number; onGround: boolean; velY: number; getUp: number; stun: number; yeeted: boolean }
export interface BarkPlay { slot: number; kind: BarkKind; own: boolean }

/** How far under the jump speed a take-off may be seen (a frame or two of gravity has already pulled on it). */
const JUMP_SLACK = 2;

export function barkCues(was: BarkBody, is: BarkBody, minLandSpeed: number, jumpSpeed: number): BarkKind[] {
  if (is.dead > 0) return was.dead > 0 ? [] : ["ko_out"];
  if (was.dead > 0) return ["spawn"];
  const cues: BarkKind[] = [];
  if (is.yeeted && !was.yeeted) cues.push("launched");
  if ((is.onGround && !was.onGround && -was.velY >= minLandSpeed) || (is.stun > 0 && was.stun === 0)) cues.push("landing");
  if (is.getUp > 0 && was.getUp === 0) cues.push("standup");
  if (was.onGround && !is.onGround && is.velY <= jumpSpeed + 0.1 && is.velY >= jumpSpeed - JUMP_SLACK) cues.push("jump");
  return cues;
}

export class BarkDirector {
  private busyUntil = -Infinity;
  private busyPriority = -1;
  private readonly slotFreeAt = new Map<number, number>();
  /** One bark waiting for the announcer to stop talking. */
  private waiting: (BarkPlay & { until: number }) | null = null;

  /** all: the ?barks=all debug switch: every cue plays, to hear each one in turn. */
  constructor(private readonly rules: BarkRules, private readonly random: () => number = Math.random, private readonly all = false) {}

  /** A cue happened: the bark to play now, or null (dropped, or waiting for the announcer). */
  offer(slot: number, kind: BarkKind, own: boolean, now: number, announcer: boolean): BarkPlay | null {
    const rule = this.rules.kinds[kind];
    if (!own && !this.rules.others.includes(kind)) return null;
    if (!this.all && this.random() >= rule.chance) return null;
    const play = { slot, kind, own };
    if (!this.free(play, now)) return null;
    if (announcer && !rule.over_announcer) {
      if (rule.wait_s && (!this.waiting || this.rules.kinds[this.waiting.kind].priority <= rule.priority)) {
        this.waiting = { ...play, until: now + rule.wait_s };
      }
      return null;
    }
    return play;
  }

  /** The waiting bark once the announcer is quiet. */
  due(now: number, announcer: boolean): BarkPlay | null {
    const w = this.waiting;
    if (!w || (announcer && now <= w.until)) return null;
    this.waiting = null;
    return now <= w.until && this.free(w, now) ? { slot: w.slot, kind: w.kind, own: w.own } : null;
  }

  played(play: BarkPlay, now: number, seconds: number): void {
    this.busyUntil = now + seconds + this.rules.gap_s;
    this.busyPriority = this.rules.kinds[play.kind].priority;
    this.slotFreeAt.set(play.slot, now + this.rules.player_cooldown_s);
  }

  private free(play: BarkPlay, now: number): boolean {
    const rule = this.rules.kinds[play.kind];
    if (this.all || (rule.always_own && play.own)) return true;
    if (now < this.busyUntil && rule.priority <= this.busyPriority) return false;
    return now >= (this.slotFreeAt.get(play.slot) ?? -Infinity);
  }
}
