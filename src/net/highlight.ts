// Bounded, authoritative transform recording. Units stay 1:1 with physics; only the displayed name changes.
import type { PlayerState, TaggedEvent } from "../core/yeet/sim";
import type { OperatorId } from "./profile";
import type { WeaponId } from "../core/yeet/tuning";
export interface ReplayActor { x: number; y: number; z: number; yaw: number; pitch: number; speed: number; weapon: WeaponId; dead: boolean; ground: boolean; hidden?: boolean; shotAt?: number; aiming?: boolean }
export interface ReplayFrame { time: number; actors: (ReplayActor | null)[] }
/** A sound-making moment in the clip (playtest 2026-11-30: the replay was silent): what happened, who, when. */
export interface ReplaySound { time: number; type: string; weapon?: WeaponId; p?: number; at?: { x: number; y: number; z: number } }
/** Event types the replay replays as sound. */
const SOUND_EVENTS = new Set(["fire", "bonk", "yeet", "crash", "pvpDown", "slash", "ultraslash", "yeetreap", "explode", "grenadeSlash"]);
/** The match's best knockout. `slot` is the player knocked out (the camera follows them; `speed` is theirs, playtest
 *  2026-11-29), `shooter` who did it (kept in frame). */
export interface ReplayClip { slot: number; shooter?: number; shooterName?: string; speed: number; peak: number; frames: ReplayFrame[]; killAt?: number; name?: string; operator?: OperatorId; operators?: OperatorId[]; winner?: { slot: number; name: string; score: number }; intro?: ReplayFrame; sounds?: ReplaySound[] }
export function captureReplayFrame(time: number, players: PlayerState[], active: boolean[]): ReplayFrame {
  return { time, actors: players.map((p, slot) => active[slot] ? {
    x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch,
    speed: Math.hypot(p.vel.x, p.vel.y, p.vel.z), weapon: p.weapon,
    dead: p.dead > 0, ground: p.onGround, hidden: p.swallowed, shotAt: p.lastShotAt,
  } : null) };
}

export const HIGHLIGHT = { interval: 0.05, before: 3, killerBefore: 5, after: 2, minSpeed: 0.1 };
export class HighlightRecorder {
  private history: ReplayFrame[] = [];
  private best: ReplayClip | null = null;
  /** Knockouts still being watched: the victim's flight after the KO counts too (playtest 2026-11-29). */
  private pending: ReplayClip[] = [];
  private next = 0;
  private recent: ReplayFrame[] = [];
  private sounds: ReplaySound[] = [];
  record(time: number, players: PlayerState[], active: boolean[], events: TaggedEvent[] = []): void {
    const frame = captureReplayFrame(time, players, active);
    this.recent.push(frame); this.recent = this.recent.filter((f) => time - f.time <= HIGHLIGHT.after);
    const sampled = time >= this.next;
    if (sampled) { this.next = time + HIGHLIGHT.interval; this.history.push(frame); }
    this.history = this.history.filter((f) => time - f.time <= HIGHLIGHT.killerBefore + HIGHLIGHT.interval);
    const heard: ReplaySound[] = events.filter((e) => SOUND_EVENTS.has(e.type)).map((e) => {
      const at = "at" in e && e.at ? { x: e.at.x, y: e.at.y, z: e.at.z } : undefined;
      return { time, type: e.type, weapon: "weapon" in e ? e.weapon : undefined, p: e.p ?? (e.type === "pvpDown" ? e.target : undefined), at };
    });
    this.sounds.push(...heard);
    this.sounds = this.sounds.filter((s) => time - s.time <= HIGHLIGHT.killerBefore + HIGHLIGHT.interval);
    for (const c of this.pending) c.sounds!.push(...heard);
    // the knockouts already being watched: a faster moment of the victim's flight moves the peak
    for (const c of this.pending) {
      const a = frame.actors[c.slot];
      if (a && a.speed > c.speed) { c.speed = a.speed; c.peak = time; }
      if (sampled && time > c.frames.at(-1)!.time) c.frames.push(frame);
    }
    for (const event of events) {
      // only credited knockouts; the camera follows the victim and the speed is theirs
      if (event.type !== "pvpDown" || event.by < 0) continue;
      const slot = event.target, shooter = event.by;
      const peak = this.recent.filter((f) => f.actors[slot]).sort((a, b) => b.actors[slot]!.speed - a.actors[slot]!.speed)[0];
      if (!peak) continue;
      const frames = [...this.history.filter((f) => f.time >= Math.min(peak.time - HIGHLIGHT.before, time - HIGHLIGHT.killerBefore - HIGHLIGHT.interval)), peak, frame]
        .sort((a, b) => a.time - b.time).filter((f, i, all) => i === 0 || f.time !== all[i - 1].time);
      const sounds = this.sounds.filter((s) => s.time >= frames[0].time);
      this.pending.push({ slot, shooter, speed: peak.actors[slot]!.speed, peak: peak.time, killAt: time, frames, sounds });
    }
    for (const c of this.pending.filter((c) => time > c.killAt! + HIGHLIGHT.after)) this.keep(c);
    this.pending = this.pending.filter((c) => time <= c.killAt! + HIGHLIGHT.after);
  }
  finishTail(sim: import("../core/yeet/sim").YeetSim, active: boolean[]): void {
    if (!this.pending.length) return;
    const until = sim.time + HIGHLIGHT.after;
    while (sim.time < until && this.pending.length) {
      sim.step([]);
      this.record(sim.time, sim.players, active);
      if (!this.pending.length) break;
    }
  }

  get awaitingTail(): boolean { return this.pending.length > 0; }

  private keep(c: ReplayClip): void {
    if (c.speed > Math.max(HIGHLIGHT.minSpeed, this.best?.speed ?? 0)) this.best = c;
  }
  /** The best knockout so far, counting the ones still being watched (a match can end on its last KO). */
  clip(): ReplayClip | null {
    let best = this.best;
    for (const c of this.pending) if (c.speed > Math.max(HIGHLIGHT.minSpeed, best?.speed ?? 0)) best = c;
    return best ? structuredClone(best) : null;
  }
}

/** Interpolate recorded transforms, never resimulate combat or change the match result. */
export function replayFrame(clip: ReplayClip, time: number): ReplayFrame {
  const a = [...clip.frames].reverse().find((f) => f.time <= time) ?? clip.frames[0];
  const b = clip.frames.find((f) => f.time >= time) ?? clip.frames.at(-1)!;
  const k = a === b ? 0 : (time - a.time) / (b.time - a.time);
  return { time, actors: a.actors.map((p, i) => {
    const q = b.actors[i]; if (!p || !q) return p;
    const angle = Math.atan2(Math.sin(q.yaw - p.yaw), Math.cos(q.yaw - p.yaw));
    return { ...p, x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k,
      yaw: p.yaw + angle * k, pitch: p.pitch + (q.pitch - p.pitch) * k, speed: p.speed + (q.speed - p.speed) * k };
  }) };
}
