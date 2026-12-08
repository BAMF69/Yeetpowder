// ---------------------------------------------------------------------------
// barks.ts
// Purpose : Operator barks in a match: watches the players, asks core/barks.ts what may be said, and plays it with
//           the operator's voice and pitch (data/operator_barks.json). Voices not yet recorded stay silent.
// Usage   : const barks = new Barks(sound); each frame barks.update(players); barks.ko(slot) when a player knocks
//           someone out. ?barks=off mutes them, ?barks=all lifts every limit (to hear each one).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { BarkDirector, barkCues, Flail, type BarkBody, type BarkKind, type BarkPlay, type BarkRules } from "../../core/barks";
import { Log } from "../../core/log";
import { TUNING } from "../../core/yeet/tuning";
import type { OperatorId } from "../../net/profile";
import { shell } from "../../shell/app";
import { barkEvent, barkPitch, BARKS, voiceOf } from "./barkData";
import type { YeetSound } from "./sound";

export interface BarkPlayer {
  slot: number;
  operator: OperatorId;
  /** On this screen (you, or a split-screen seat). */
  own: boolean;
  /** Distance falloff for a player who is not on this screen. */
  falloffDb: number;
  body: { dead: number; onGround: boolean; vel: { y: number }; getUp: number; stun: number; yeeted: boolean; tumbling: number };
}

export class Barks {
  private readonly rules: BarkRules = BARKS.playback;
  private readonly mode = shell.params.get("barks");
  private readonly director = new BarkDirector(this.rules, Math.random, this.mode === "all");
  private readonly was = new Map<number, BarkBody>();
  private readonly flail = new Flail(this.rules.flail_every_s);
  private players: BarkPlayer[] = [];

  constructor(private readonly sound: YeetSound) {}

  update(players: BarkPlayer[]): void {
    this.players = players;
    if (this.mode === "off") return;
    for (const p of players) { const voice = voiceOf(p.operator); if (voice) this.sound.wantVoice(voice); }
    for (const p of players) {
      const is: BarkBody = { dead: p.body.dead, onGround: p.body.onGround, velY: p.body.vel.y,
        getUp: p.body.getUp, stun: p.body.stun, yeeted: p.body.yeeted, tumbling: p.body.tumbling };
      const was = this.was.get(p.slot);
      this.was.set(p.slot, is);
      if (!was) continue; // first sight of a player says nothing
      for (const kind of barkCues(was, is, this.rules.min_land_speed, TUNING.player.jumpSpeed)) this.offer(p, kind);
      if (this.flail.grunt(p.slot, is, this.now())) this.offer(p, "tumble");
    }
    const due = this.director.due(this.now(), this.sound.announcing());
    if (due) this.play(due);
  }

  /** The player in this slot knocked someone out. */
  ko(slot: number): void {
    const p = this.players.find((q) => q.slot === slot);
    if (p && this.mode !== "off") this.offer(p, "ko");
  }

  private now(): number {
    return performance.now() / 1000;
  }

  private offer(p: BarkPlayer, kind: BarkKind): void {
    if (!voiceOf(p.operator) || !this.sound.isRunning() || shell.volume("voice") <= 0) return;
    const play = this.director.offer(p.slot, kind, p.own, this.now(), this.sound.announcing());
    if (play) this.play(play);
  }

  private play(play: BarkPlay): void {
    const p = this.players.find((q) => q.slot === play.slot);
    const voice = p && voiceOf(p.operator);
    if (!p || !voice) return;
    const rate = barkPitch(voice, p.operator);
    const seconds = this.sound.bark(barkEvent(voice, play.kind), p.own ? 0 : BARKS.playback.others_db + p.falloffDb, rate);
    if (seconds <= 0) return;
    this.director.played(play, this.now(), seconds);
    Log.debug("bark", `${play.kind} p${play.slot} ${p.operator}${play.own ? "" : " (other)"}`);
  }
}
