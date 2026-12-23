// Bounded, authoritative transform recording. Units stay 1:1 with physics; only the displayed name changes.
import type { FlipKind, PlayerState, TaggedEvent } from "../core/yeet/sim";
import type { Vec3 } from "../core/yeet/vec";
import { BODY_MOTION, koAge, koCause, koSeed, lying, type KoCause } from "../core/yeet/bodyMotion";
import { getUpSeconds } from "../core/yeet/operatorMoves";
import type { OperatorId } from "./profile";
import type { WeaponId } from "../core/yeet/tuning";
/**
 * One figure in a replay frame. The pose fields (aiming, stance, slashAt, hook, healing, tumbling) let replays pick
 * the same third-person grip as live play (thirdPersonGrips.ts blends ready/aimed and the move's grip state):
 * without them every kill cam and Yeet of the match drew the hip-ready grip (playtest 2026-12-06).
 */
export interface ReplayActor { x: number; y: number; z: number; yaw: number; pitch: number; speed: number; weapon: WeaponId; dead: boolean; ground: boolean; hidden?: boolean; shotAt?: number; aiming?: boolean;
  stance?: boolean; slashAt?: number; hook?: boolean; healing?: boolean; tumbling?: boolean;
  /** The last flip (time, kind, side), so the kill cam turns the figure through it as live play does. */
  flip?: { at: number; kind: FlipKind; side: number };
  /** What knocked it out and how long ago, lying before a get-up, the get-up, a fresh hit (when, by whom): the body's motion. */
  ko?: { cause: KoCause; age: number; seed: number; dir?: 1 | -1 };
  /** Head-over-heels rate while it spins (rad/s): it slows down as the sim's does. */
  roll?: number;
  lie?: "front" | "back";
  getUp?: { id: number; elapsed: number };
  hit?: { at: number; by: number; weapon?: WeaponId };
  /** The move grip state (Sakura ultra / dash), as live play passes to blendGrip. */
  grip?: string }
/** What a seat holds down, as far as replays care (YeetInput fits). */
export type HeldAim = { aiming: boolean } | undefined;
export interface ReplayFrame { time: number; actors: (ReplayActor | null)[] }
/** The match's best knockout. `slot` is the player knocked out (the camera follows them; `speed` is theirs, playtest
 *  2026-11-29), `shooter` who did it (kept in frame). */
/** A sound-making moment in the clip (playtest 2026-11-30: the replay was silent): what happened, who, when. */
export interface ReplaySound { time: number; type: string; weapon?: WeaponId; p?: number; at?: Vec3; how?: string; charged?: boolean; hit?: boolean; speed?: number }
/** Event types the replay replays as sound. */
const SOUND_EVENTS = new Set(["fire", "bonk", "yeet", "crash", "pvpDown", "slash", "ultraslash", "yeetreap", "explode", "grenadeSlash", "shieldBash", "heroLanding", "yeetSlam", "overheat", "finisher", "down", "playerDown", "environmentDown"]);

export function captureReplaySounds(time: number, events: readonly TaggedEvent[]): ReplaySound[] {
  return events.flatMap((e): ReplaySound[] => {
    if ((e.type === "pvpHit" || e.type === "hit") && e.headshot) {
      return [{ time: e.time ?? time, type: "headshot", p: e.type === "pvpHit" ? e.by : e.p, at: { ...e.at } }];
    }
    if (!SOUND_EVENTS.has(e.type)) return [];
    return [{ time: e.time ?? time, type: e.type, weapon: "weapon" in e ? e.weapon : undefined,
      p: e.p ?? (e.type === "pvpDown" ? e.by : e.type === "environmentDown" ? e.target : undefined),
      at: "at" in e && e.at ? { ...e.at } : undefined,
      how: "how" in e ? e.how : e.type === "bonk" && e.who === "player" ? "player" : e.type === "explode" ? e.kind : undefined,
      speed: e.type === "yeet" ? e.speed : undefined,
      charged: e.type === "shieldBash" ? e.charged : undefined, hit: e.type === "shieldBash" ? e.hits > 0 : undefined }];
  }).sort((a, b) => a.time - b.time);
}
export interface ReplayClip { slot: number; shooter?: number; shooterName?: string; speed: number; peak: number; frames: ReplayFrame[]; killAt?: number; name?: string; operator?: OperatorId; operators?: OperatorId[]; winner?: { slot: number; name: string; score: number }; intro?: ReplayFrame; sounds?: ReplaySound[]; camera?: "fight" | "victim" | "environment"; how?: string; environment?: Vec3 }
export const HIGHLIGHT = { interval: 0.05, before: 3, killerBefore: 5, after: 2, minSpeed: 0.1 };
export function captureReplayFrame(time: number, players: PlayerState[], active: boolean[], held?: readonly HeldAim[]): ReplayFrame {
  return { time, actors: players.map((p, s) => active[s] ? {
    x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch,
    speed: Math.hypot(p.vel.x, p.vel.y, p.vel.z), weapon: p.weapon, dead: p.dead > 0, ground: p.onGround, hidden: p.swallowed, shotAt: p.lastShotAt,
    aiming: !!held?.[s]?.aiming || !!p.shielding, stance: p.stance, slashAt: p.lastSlashAt, hook: p.hook >= 0,
    healing: p.healing > 0, tumbling: p.tumbling > 0, grip: replayGripState(p), ...(p.lastFlip ? { flip: { ...p.lastFlip } } : {}),
    ...bodyMoment(players, s, time),
  } : null) };
}

/** The body fields of a replay figure, only while they matter: most frames of most figures carry none. */
function bodyMoment(players: PlayerState[], s: number, time: number): Pick<ReplayActor, "ko" | "roll" | "lie" | "getUp" | "hit"> {
  const p = players[s], lie = lying(p);
  const length = p.dead <= 0 && p.getUp > 0 && p.getUpId >= 0 ? p.getUpLength ?? getUpSeconds(p.getUpId) : 0;
  return {
    ...(p.dead > 0 ? { ko: { cause: koCause(players, s, time), age: koAge(p), seed: koSeed(p, s), ...(p.koRoll ? { dir: p.koRoll.dir } : {}) } } : {}),
    ...(p.dead > 0 || p.tumbling > 0 ? { roll: Math.round(p.tumbleRoll * 100) / 100 } : {}),
    ...(lie ? { lie } : {}),
    ...(length ? { getUp: { id: p.getUpId, elapsed: Math.max(0, getUpSeconds(p.getUpId) * (1 - p.getUp / length)) } } : {}),
    ...(p.dead === 0 && p.lastHitBy >= 0 && time - p.lastHitAt <= BODY_MOTION.flinch.window ? { hit: { at: p.lastHitAt, by: p.lastHitBy, weapon: p.lastHitWeapon } } : {}),
  };
}

/** A recorded figure's velocity at a time (m/s), from the frames either side; none across a respawn. */
export function replayVelocity(clip: Pick<ReplayClip, "frames">, time: number, slot: number): Vec3 {
  const none = { x: 0, y: 0, z: 0 };
  const next = clip.frames.findIndex((f) => f.time >= time);
  const i = Math.max(1, next < 0 ? clip.frames.length - 1 : next);
  const a = clip.frames[i - 1], b = clip.frames[i];
  const p = a?.actors[slot], q = b?.actors[slot], dt = a && b ? b.time - a.time : 0;
  if (!p || !q || dt <= 0) return none;
  const v = { x: (q.x - p.x) / dt, y: (q.y - p.y) / dt, z: (q.z - p.z) / dt };
  return Math.hypot(v.x, v.y, v.z) > 80 ? none : v;
}

type ReplayEffect = Extract<TaggedEvent, { type: "fire" | "blast" | "explode" }> & { time: number };

export interface KillcamClip extends ReplayClip {
  effects: ReplayEffect[];
  how?: string;
  killAt: number;
  camera: "fight" | "victim" | "environment";
  environment?: Vec3;
}

export const KILLCAM = { before: 4, after: 2, interval: 1 / 30 };

export class KillcamRecorder {
  private history: ReplayFrame[] = [];
  private effects: ReplayEffect[] = [];
  private sounds: ReplaySound[] = [];
  private pending = new Map<number, KillcamClip>();
  private ready = new Map<number, KillcamClip>();
  private lastTime = -Infinity;

  reset(): void {
    this.history = [];
    this.effects = [];
    this.sounds = [];
    this.pending.clear();
    this.ready.clear();
    this.lastTime = -Infinity;
  }

  record(time: number, players: PlayerState[], active: boolean[], events: TaggedEvent[], seats: readonly number[], held?: readonly HeldAim[]): void {
    if (time < this.lastTime) this.reset();
    if (time <= this.lastTime) return;
    this.lastTime = time;
    const downs = events.filter((e) => e.type === "pvpDown" || e.type === "environmentDown" || e.type === "playerDown");
    const effects = events.flatMap((e) => e.type === "fire" || e.type === "blast" || e.type === "explode"
      ? [{ ...e, time: e.time ?? time }] : []);
    this.effects.push(...effects);
    const heard = captureReplaySounds(time, events);
    const oldest = Math.min(time, ...downs.map((e) => e.time ?? time)) - KILLCAM.before;
    this.sounds.push(...heard);
    this.sounds = this.sounds.filter((sound) => sound.time >= oldest);
    const endDue = [...this.pending.values()].some((c) => time + 1e-8 >= c.killAt + KILLCAM.after);
    for (const clip of this.pending.values()) {
      clip.effects.push(...effects);
      clip.sounds?.push(...heard);
    }
    if (!downs.length && !endDue && time - (this.history.at(-1)?.time ?? -Infinity) < KILLCAM.interval - 1e-8) return;
    const frame = captureReplayFrame(time, players, active.map((isActive, slot) => isActive || this.pending.has(slot)
      || downs.some((e) => (e.type === "playerDown" ? e.p ?? 0 : e.target) === slot)), held);
    this.history.push(frame);
    while (this.effects.length && this.effects[0].time < oldest) this.effects.shift();
    while (this.history.length > 1 && this.history[1].time <= oldest) this.history.shift();

    for (const [slot, clip] of this.pending) {
      clip.frames.push(frame);
      if (time + 1e-8 < clip.killAt + KILLCAM.after) continue;
      this.pending.delete(slot);
      this.ready.set(slot, clip);
    }

    for (const e of downs) {
      const slot = e.type === "playerDown" ? e.p ?? 0 : e.target;
      if (!seats.includes(slot) || !frame.actors[slot]) continue;
      const shooter = e.type === "pvpDown" ? e.by : undefined;
      const how = e.type === "playerDown" ? undefined : e.how;
      const environment = e.type === "environmentDown" ? e.at : e.type === "pvpDown" ? e.environment : undefined;
      const camera = how === "bonk" ? "victim" : environment ? "environment" : shooter !== undefined ? "fight" : "victim";
      const killAt = e.time ?? time;
      this.pending.set(slot, { slot, shooter, speed: 0, peak: killAt, killAt, camera, how, environment,
        frames: [...this.history], effects: [...this.effects], sounds: [...this.sounds] });
    }
  }

  waiting(slot: number): boolean {
    return this.pending.has(slot) || this.ready.has(slot);
  }

  take(slot: number): KillcamClip | undefined {
    const clip = this.ready.get(slot);
    this.ready.delete(slot);
    return clip;
  }
}

export class HighlightRecorder {
  private history: ReplayFrame[] = [];
  private best: ReplayClip | null = null;
  /** Knockouts still being watched: the victim's flight after the KO counts too (playtest 2026-11-29). */
  private pending: ReplayClip[] = [];
  private next = 0;
  private recent: ReplayFrame[] = [];
  private sounds: ReplaySound[] = [];
  record(time: number, players: PlayerState[], active: boolean[], events: TaggedEvent[] = [], held?: readonly HeldAim[]): void {
    const frame = captureReplayFrame(time, players, active, held);
    this.recent.push(frame); this.recent = this.recent.filter((f) => time - f.time <= HIGHLIGHT.after);
    const sampled = time >= this.next;
    if (sampled) { this.next = time + HIGHLIGHT.interval; this.history.push(frame); }
    this.history = this.history.filter((f) => time - f.time <= HIGHLIGHT.killerBefore + HIGHLIGHT.interval);
    const heard = captureReplaySounds(time, events);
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
      const events = sim.step([]);
      this.record(sim.time, sim.players, active, events);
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
  const index = clip.frames.findIndex((f) => f.time >= time);
  const b = clip.frames[index] ?? clip.frames.at(-1)!;
  const a = index <= 0 || b.time === time ? b : clip.frames[index - 1];
  const k = a === b ? 0 : (time - a.time) / (b.time - a.time);
  return { time, actors: a.actors.map((p, i) => {
    const q = b.actors[i]; if (!p || !q) return p;
    const angle = Math.atan2(Math.sin(q.yaw - p.yaw), Math.cos(q.yaw - p.yaw));
    return { ...p, x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k,
      yaw: p.yaw + angle * k, pitch: p.pitch + (q.pitch - p.pitch) * k, speed: p.speed + (q.speed - p.speed) * k,
      // a flip that began between the two frames starts on time, not a frame late
      ...(q.flip && q.flip.at <= time ? { flip: q.flip } : {}),
      // the knockout and the get-up run on between frames, or slow motion shows them step
      ...(p.ko ? { ko: { ...p.ko, age: p.ko.age + time - a.time } } : {}),
      ...(p.getUp ? { getUp: { ...p.getUp, elapsed: p.getUp.elapsed + time - a.time } } : {}) };
  }) };
}

/** The move grip state recorded for replays: the part of YeetWorld.moveGrip the sim alone knows. */
export function replayGripState(p: { weapon: string; ultraLeft: number; stance: boolean; stanceDashed: boolean; onGround: boolean }): string | undefined {
  if (p.weapon !== "sakura") return undefined;
  if (p.ultraLeft > 0) return "ultra";
  if (p.stance && p.stanceDashed && !p.onGround) return "dash";
  return undefined;
}
