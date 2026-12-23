// ---------------------------------------------------------------------------
// room.ts
// Purpose : One authoritative room, with no sockets in it (so Vitest runs it): 2–8 player slots, a queue of
//           inputs per player, the authoritative YeetSim stepped at a fixed rate, and the snapshots sent back.
// Usage   : const room = new Room("ABCD"); const slot = room.join(); room.push(slot, inputs);
//           every sim step: room.step(); every SNAP_EVERY steps: send(room.snapshot())
// Notes   : The server owns the truth (GDD netcode plan). Each step takes each player's next queued input; with none
//           queued it repeats the last one with its one-shot presses cleared and no look change (so a late packet
//           never fires twice or turns you twice). Look deltas are applied before the step, exactly as the
//           predicting client does (src/net/predict.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { IDLE, isActiveInput } from "./idlePolicy";
import { BotBrain, type BotSkill } from "../core/yeet/bot";
import { BotBanter, type Talker } from "../core/yeet/botChat";
import { botName, PERSONAS, personaForSeat, type PersonaId } from "../core/yeet/botPersonas";
import { roomOptions, roomLevel, type RoomOptions, type MatchStatus } from "./roomOptions";
import { NO_INPUT, YeetSim, type TaggedEvent, type YeetInput } from "../core/yeet/sim";
import { EIGHT_SPAWN_LEVELS } from "../core/yeet/levels";
import { TUNING } from "../core/yeet/tuning";
import { MAX_QUEUE, type ChatLine, type NetInput, type Snapshot } from "./protocol";
import { ChatThrottle, filterChat } from "./chatFilter";
import { LookLimiter } from "./lookLimit";
import type { CheatWatch } from "./cheatWatch";

/** Seconds between accepted renames per seat (anti-spam; docs/SECURITY_AUDIT.md finding 7). */
const RENAME_GAP = 1;
import { seatDisplay, displayedSeats, type SeatDisplay } from "./roomSeats";
import { HighlightRecorder, KILLCAM } from "./highlight";
import { playerProfile, pickBotOperator, baseOf, type OperatorId, type PlayerProfile } from "./profile";

export const SLOTS = 2;

const quiet = (i: NetInput): NetInput => ({
  ...i, jump: false, firePressed: false, select: -1, reset: false, reload: false, slash: false, guardShake: false, heal: false, spawn: false, dYaw: 0, dPitch: 0,
});

/** The held part of an input as a plain YeetInput (no seq or look), for the snapshot's `held`. */
function heldOf(i: NetInput): YeetInput {
  const { seq: _s, dYaw: _y, dPitch: _p, ...rest } = quiet(i);
  return rest;
}

/**
 * Folds a seat's input backlog down to `keep` entries, pseudocode:
 *   the oldest (length - keep + 1) inputs become one: their look deltas summed, any tap in them kept (jump, fire,
 *   reload, slash, heal, spawn, a weapon pick), what was held taken from the newest of them, its seq the newest
 * Why (TV couch field test, 2026-11-29): a phone that got ahead of the TV left up to a second of inputs queued, and
 * the room plays one per step, so every action landed late for as long as the phone kept sending.
 */
export function collapseQueue(q: readonly NetInput[], keep: number): NetInput[] {
  if (keep < 1 || q.length <= keep) return [...q];
  const n = q.length - keep + 1, old = q.slice(0, n), last = old[n - 1];
  const merged: NetInput = { ...last, dYaw: 0, dPitch: 0 };
  for (const i of old) {
    merged.dYaw += i.dYaw; merged.dPitch += i.dPitch;
    for (const key of ["jump", "firePressed", "reload", "slash", "guardShake", "heal", "spawn"] as const) merged[key] = !!(merged[key] || i[key]);
    if (i.select >= 0) merged.select = i.select;
  }
  return [merged, ...q.slice(n)];
}

export class Room {
  /**
   * Most inputs a seat may have waiting before the oldest are folded together (collapseQueue); 0 = never.
   * TV couch sets it (ADR 0010); online rooms keep 0, so their prediction replays stay exact.
   */
  maxLag = 0;
  readonly options: RoomOptions;
  sim: YeetSim;
  readonly profiles: PlayerProfile[];
  round = 1;
  private finishedTick = 0;
  /** Bots' chat lines ("glhf", "pwned", "gg"); the host sends what takeChat() returns, like a human's line. */
  private readonly banter: BotBanter;
  /** The match phase the banter last saw: a change to playing or finished is a greeting or a gg. */
  private banterPhase: MatchStatus["phase"] = "waiting";
  readonly displays: SeatDisplay[];
  private finishTail: YeetSim | null = null;
  readonly present: boolean[];
  readonly bots: (BotSkill | null)[];
  readonly acks: number[];
  private readonly brains: (BotBrain | null)[];
  private readonly queues: NetInput[][];
  private readonly last: NetInput[];
  private readonly queuedSeq: number[];
  /** Per slot: look change still owed after a capped step (anti-snap, TUNING.maxLookPerStep). */
  private readonly looks: LookLimiter[];
  /** Per slot: the tick of the last accepted rename (rename spam churns every snapshot's roster). */
  private readonly renamedAt: number[];
  private readonly pendingProfiles: (Partial<PlayerProfile> | null)[];
  private events: TaggedEvent[] = [];
  onWeaponKo?: (event: Extract<TaggedEvent, { type: "pvpDown" }>) => void;
  private startedAt: number | null = null;
  readonly match: MatchStatus;
  tick = 0;
  /** Anti-cheat evidence (cheatWatch.ts): set by the server; local and P2P rooms leave it unset. */
  watch?: CheatWatch;
  readonly legacy: boolean;
  private recorder = new HighlightRecorder();
  private replaySent = false;
  private waitingForHost: boolean;
  /** Seats held by people on another device (idlePolicy.ts): only these are removed for being idle. */
  private readonly remote = new Set<number>();
  /** The tick of each seat's last real input. */
  private readonly activeTick: number[] = [];
  private readonly idleKicks: number[] = [];
  private soloLivesWaiting = false;
  mixedCouch = false;
  private readonly readySeats = new Set<number>();
  /** TV couch: the owner pressed START, so the match may begin without every seat filled (begin()). */
  private startAsked = false;

  constructor(readonly code: string, options?: Partial<RoomOptions>) {
    this.legacy = options === undefined;
    this.options = roomOptions(options ?? { level: "duel", capacity: 2, botFill: false });
    this.waitingForHost = this.options.waitForHost === true;
    const n = this.options.capacity;
    this.profiles = Array.from({ length: n }, (_, i) => playerProfile(undefined, `Player ${i + 1}`));
    this.sim = new YeetSim(TUNING, roomLevel(this.options), n);
    this.banter = new BotBanter(this.sim.level.seed * 7919 + code.length);
    this.present = Array(n).fill(false);
    this.bots = Array(n).fill(null);
    this.brains = Array(n).fill(null);
    this.acks = Array(n).fill(0);
    this.queuedSeq = Array(n).fill(0);
    this.looks = Array.from({ length: n }, () => new LookLimiter());
    this.renamedAt = Array(n).fill(-Infinity);
    this.pendingProfiles = Array(n).fill(null);
    this.queues = Array.from({ length: n }, () => []);
    this.last = Array.from({ length: n }, () => ({ ...NO_INPUT, seq: 0, dYaw: 0, dPitch: 0 }));
    this.displays = Array(n).fill("device");
    this.match = { phase: "waiting", elapsed: 0, remaining: this.options.minutes * 60,
      lives: Array(n).fill(this.options.lives), winners: [] };
    for (let s = 0; s < n; s++) this.fill(s);
    this.rebalance();
  }

  private fill(slot: number, bot = this.options.botFill): void {
    const was = !!this.bots[slot];
    this.banter.forget(slot); // a new occupant: the old bot's pending lines go with it
    const mix: readonly BotSkill[] = this.options.botMix ?? ["easy", "medium"];
    const skill: BotSkill = !this.options.botSkill || this.options.botSkill === "mixed" ? mix[slot % mix.length] : this.options.botSkill;
    // One bot of each persona per room (botPersonas.ts), each naming itself; the other seats get plain bots that say
    // "bot" in their name, so players can tell.
    const seed = this.sim.level.seed * 101 + slot;
    const inUse = this.brains.map((b, s) => s !== slot && this.bots[s] ? b?.persona ?? null : null);
    const persona = bot ? personaForSeat(slot, this.sim.level.seed + this.round, inUse) : null;
    const taken = this.profiles.filter((_, s) => s !== slot && (this.present[s] || !!this.bots[s])).map((p) => p.name);
    const name = persona ? botName(persona, seed + this.round, taken) : `${skill[0].toUpperCase() + skill.slice(1)} bot ${slot + 1}`;
    this.profiles[slot] = playerProfile({ name, operator: pickBotOperator(this.operatorsBesides(slot)) });
    this.bots[slot] = bot ? skill : null;
    this.brains[slot] = bot ? new BotBrain(TUNING, slot, skill, seed, persona) : null;
    if (!bot) { this.sim.players[slot].hp = 0; this.sim.players[slot].dead = 1e9; }
    else if (!was && this.sim.players[slot].dead >= 1e9) this.sim.resetSlot(slot); // an empty seat's bot spawns
  }

  /** The operators worn by every human and bot in the room except `slot` (bots pick from the rest). */
  private operatorsBesides(slot: number): OperatorId[] {
    return this.profiles.filter((_, s) => s !== slot && (this.present[s] || !!this.bots[s])).map((p) => p.operator);
  }

  /**
   * A human who joins as, or switches to, an operator a bot wears: that bot changes to a free one, so no two in a
   * match look alike while operators remain (playtest 2026-12-08).
   */
  private unclashBots(): void {
    this.profiles.forEach((p, s) => {
      if (!this.bots[s]) return;
      const others = this.operatorsBesides(s);
      if (others.some((o) => baseOf(o) === baseOf(p.operator))) this.profiles[s] = { ...p, operator: pickBotOperator(others) };
    });
  }

  /**
   * With options.botCount: exactly that many bots, in the highest seats no human holds; the rest stay empty.
   * Runs after every join, leave and restart, so the count holds however many phones come and go.
   */
  private rebalance(): void {
    const want = this.options.botCount;
    if (want === undefined) return;
    let left = want;
    for (let s = this.present.length - 1; s >= 0; s--) {
      if (this.present[s]) continue;
      const bot = left > 0; if (bot) left--;
      if (bot !== !!this.bots[s] || (!bot && this.sim.players[s].dead < 1e9)) this.fill(s, bot);
    }
    this.keepPersonas();
  }

  /**
   * A persona whose bot lost its seat (a human took it) moves to a plain bot, from the last seat down (humans fill
   * the first seats), so the room keeps one of each while it has bots to spare. The bot keeps its body; it gets the
   * persona's brain and names itself.
   */
  /** The persona playing a seat (null for a human, an empty seat or a plain bot). */
  personaOf(slot: number): PersonaId | null { return this.bots[slot] ? this.brains[slot]?.persona ?? null : null; }

  private keepPersonas(): void {
    for (const persona of PERSONAS) {
      if (this.brains.some((b, s) => this.bots[s] && b?.persona === persona)) continue;
      let plain = this.bots.length - 1;
      while (plain >= 0 && !(this.bots[plain] && !this.brains[plain]?.persona)) plain--;
      if (plain < 0) return;
      const skill = this.bots[plain]!;
      const seed = this.sim.level.seed * 101 + plain;
      const taken = this.profiles.filter((_, s) => s !== plain && (this.present[s] || !!this.bots[s])).map((p) => p.name);
      this.brains[plain] = new BotBrain(TUNING, plain, skill, seed, persona);
      this.profiles[plain] = playerProfile({ ...this.profiles[plain], name: botName(persona, seed + this.round, taken) });
      this.banter.forget(plain);
    }
  }

  get active(): boolean[] {
    return this.present.map((human, s) => (human || !!this.bots[s]) && (this.options.mode !== "lives" || this.match.lives[s] > 0));
  }
  get owner(): number { return this.present.indexOf(true); }
  get empty(): boolean { return this.present.every((p) => !p); }
  get full(): boolean { return this.present.every(Boolean); }

  private readonly joinQueue = new Map<object, { profile?: PlayerProfile; admit: (slot: number) => void }>();

  queueJoin(key: object, profile: PlayerProfile | undefined, admit: (slot: number) => void): void {
    this.joinQueue.set(key, { profile, admit });
  }

  cancelJoin(key: object): void { this.joinQueue.delete(key); }

  private admitQueuedPlayers(): void {
    for (const [key, request] of this.joinQueue) {
      const slot = this.join(request.profile);
      if (slot < 0) break;
      this.joinQueue.delete(key);
      request.admit(slot);
    }
  }

  join(profile?: PlayerProfile, localSeat = false, display?: SeatDisplay): number {
    if (!this.legacy && this.match.phase === "finished") return -1;
    if (!localSeat && !this.legacy && this.options.mode === "lives" && !this.options.botFill && this.match.phase === "playing" && !this.soloLivesWaiting && !this.mixedCouch) return -1;
    const liveSeat = this.present.findIndex((human, s) => !human && (this.options.mode !== "lives" || this.match.lives[s] > 0));
    const slot = !this.mixedCouch && liveSeat >= 0 ? liveSeat : this.present.indexOf(false);
    if (slot < 0) return -1;
    this.present[slot] = true;
    this.setDisplay(slot, display);
    if ((localSeat || this.mixedCouch) && this.options.mode === "lives") this.match.lives[slot] = this.options.lives;
    this.profiles[slot] = playerProfile(profile?.name === "Player" ? { ...profile, name: `Player ${slot + 1}` } : profile, `Player ${slot + 1}`);
    this.bots[slot] = null; this.brains[slot] = null;
    this.queues[slot].length = 0; this.queuedSeq[slot] = this.acks[slot] = 0; this.looks[slot].reset();
    this.last[slot] = { ...NO_INPUT, seq: 0, dYaw: 0, dPitch: 0 };
    this.sim.resetSlot(slot); this.sim.kos[slot] = 0;
    this.rebalance();
    this.keepPersonas();
    this.unclashBots();
    if (this.soloLivesWaiting && this.active.filter(Boolean).length > 1) this.soloLivesWaiting = false;
    return slot;
  }

  /**
   * TV couch (ADR 0010): seats fill one phone at a time, so a room without bots cannot wait for every seat. The
   * owner starts the match once at least two players are in; until then everyone warms up.
   */
  begin(slot: number): void {
    if (slot !== this.owner || this.match.phase !== "waiting") return;
    if (!this.options.practice && this.present.filter(Boolean).length < 2 && !this.options.botFill && !this.mixedCouch) return;
    this.startAsked = true;
    if (this.mixedCouch) for (const queue of this.queues) queue.length = 0;
  }

  /** What a seat is holding down right now (the TV draws each player's aim zoom and grenade guide from it). */
  heldInput(slot: number): YeetInput {
    return this.last[slot] ? heldOf(this.last[slot]) : NO_INPUT;
  }

  private readonly chatLimit = new ChatThrottle();

  /**
   * A seated human says something. Only people count: a bot or an empty seat says nothing, and spectators have no
   * seat to call this with. Returns the line for everyone (null when nothing is left to say) and a word for the
   * sender when the line was slowed or had personal information removed. `now` is passed in by tests.
   */
  say(slot: number, raw: unknown, now = Date.now()): { line: ChatLine | null; note?: string } {
    if (slot < 0 || slot >= this.present.length || !this.present[slot] || this.bots[slot]) return { line: null };
    const result = filterChat(raw);
    if (!result.ok) return { line: null, note: result.hidden ? "Personal information is not sent in chat." : undefined };
    const verdict = this.chatLimit.allow(slot, now, result.text);
    if (verdict === "slow") return { line: null, note: "Slow down." };
    if (verdict === "repeat") return { line: null };
    return {
      line: { t: "chat", slot, name: this.profiles[slot]?.name ?? `Player ${slot + 1}`, text: result.text },
      note: result.hidden ? "Personal information was removed from your message." : undefined,
    };
  }

  /** Room time in seconds: keeps running across rounds (each round's sim starts again at 0). */
  private get clock(): number { return this.tick * TUNING.step; }

  private talker(slot: number): Talker {
    return { slot, skill: this.bots[slot]!, persona: this.brains[slot]?.persona ?? null };
  }

  /** Greetings when play starts, a gg when the match ends (checked at the top of each step). */
  private banterOnPhase(): void {
    const phase = this.match.phase;
    if (phase === this.banterPhase) return;
    const bots = this.bots.flatMap((skill, slot) => skill ? [this.talker(slot)] : []);
    if (phase === "playing") this.banter.matchStart(bots, this.clock);
    if (phase === "finished" && this.banterPhase === "playing") this.banter.matchEnd(bots, this.match.winners, this.clock);
    this.banterPhase = phase;
  }

  /**
   * Bot chat lines that are due, filtered like a human's (Room.say), for the host to send to everyone. A seat that
   * is no longer a bot says nothing.
   */
  takeChat(): ChatLine[] {
    return this.banter.take(this.clock).flatMap(({ slot, text }) => {
      const clean = filterChat(text);
      if (!this.personaOf(slot) || !clean.ok) return [];
      return [{ t: "chat" as const, slot, name: this.profiles[slot]?.name ?? `Player ${slot + 1}`, text: clean.text }];
    });
  }

  /** A seated human renames or swaps operator; the next snapshot's roster carries it to everyone. */
  setProfile(slot: number, profile: unknown): void {
    if (slot < 0 || slot >= this.present.length || !this.present[slot] || !profile || typeof profile !== "object") return;
    // at most one rename per RENAME_GAP; a faster one waits and the latest wins (applyRenames, every step)
    this.pendingProfiles[slot] = profile as Partial<PlayerProfile>;
    this.applyRenames();
  }

  private applyRenames(): void {
    this.pendingProfiles.forEach((p, slot) => {
      if (!p || this.tick - this.renamedAt[slot] < RENAME_GAP / TUNING.step) return;
      this.pendingProfiles[slot] = null; this.renamedAt[slot] = this.tick;
      if (this.present[slot]) { this.profiles[slot] = playerProfile(p, `Player ${slot + 1}`); this.unclashBots(); }
    });
  }

  /** Shared output has four tiles. Existing assignments keep their place until a seat releases one. */
  setDisplay(slot: number, value: unknown): boolean {
    if (!this.present[slot]) return false;
    const requested = seatDisplay(value);
    if (requested !== "device" && this.displays[slot] === "device" && displayedSeats(this.present, this.displays).length >= 4) return false;
    this.displays[slot] = requested;
    return true;
  }

  /** A seat a remote person holds (a guest, a phone): it may be removed for being idle (idlePolicy.ts). */
  markRemote(slot: number): void {
    if (slot < 0 || !this.present[slot]) return;
    this.remote.add(slot);
    this.activeTick[slot] = this.tick;
  }

  /** Seats removed for being idle since the last call: the transport tells each one and closes its link. */
  takeIdleKicks(): number[] {
    return this.idleKicks.splice(0);
  }

  /** Seconds left before an idle remote seat is removed, for the ones being warned (snapshot.afk). */
  private idleWarnings(): Array<[number, number]> | undefined {
    const out: Array<[number, number]> = [];
    for (const slot of this.remote) {
      const idle = (this.tick - (this.activeTick[slot] ?? this.tick)) * TUNING.step;
      if (idle >= IDLE.warnAt) out.push([slot, Math.max(0, Math.ceil(IDLE.kickAfter - idle))]);
    }
    return out.length ? out : undefined;
  }

  private checkIdle(): void {
    if (this.tick % 30 !== 0 || !this.remote.size) return;
    const counting = !this.waitingForHost && this.match.phase !== "finished";
    for (const slot of [...this.remote]) {
      if (!counting) { this.activeTick[slot] = this.tick; continue; }
      if ((this.tick - (this.activeTick[slot] ?? this.tick)) * TUNING.step < IDLE.kickAfter) continue;
      this.idleKicks.push(slot);
      this.leave(slot);
    }
  }

  leave(slot: number): void {
    if (slot < 0 || slot >= this.present.length || !this.present[slot]) return;
    this.remote.delete(slot);
    this.chatLimit.forget(slot);
    this.watch?.seatLeft(slot);
    this.present[slot] = false;
    this.readySeats.delete(slot);
    this.displays[slot] = "device";
    this.queues[slot].length = 0;
    this.last[slot] = { ...NO_INPUT, seq: 0, dYaw: 0, dPitch: 0 };
    this.sim.resetSlot(slot); this.sim.kos[slot] = 0;
    this.fill(slot);
    this.rebalance();
  }

  start(slot: number): void {
    if (this.waitingForHost && this.present[slot] && this.owner === slot) {
      this.match.launching = true;
    }
  }

  ready(slot: number): void {
    if (this.match.launching && this.present[slot]) this.readySeats.add(slot);
  }

  push(slot: number, inputs: NetInput[]): void {
    if (!this.present[slot] || this.waitingForHost) return;
    const q = this.queues[slot];
    for (const i of inputs.slice(-MAX_QUEUE)) {
      if ((i?.round ?? 1) !== this.round) continue;
      if (!i || !Number.isSafeInteger(i.seq) || i.seq <= this.queuedSeq[slot] ||
          ![i.dYaw, i.dPitch, i.moveX, i.moveZ, i.select].every(Number.isFinite)) continue;
      this.queuedSeq[slot] = i.seq;
      if (this.remote.has(slot) && isActiveInput(i)) this.activeTick[slot] = this.tick;
      this.watch?.received(slot, i.dYaw, i.dPitch);
      const clean: NetInput = { ...NO_INPUT, round: this.round, seq: i.seq, moveX: Math.max(-1, Math.min(1, i.moveX)), moveZ: Math.max(-1, Math.min(1, i.moveZ)),
        ...this.looks[slot].take(i.dYaw, i.dPitch),
        select: Math.max(-1, Math.min(TUNING.weaponOrder.length - 1, Math.floor(i.select))), reset: false };
      for (const key of ["jump", "firePressed", "fireHeld", "aiming", "sprint", "reload", "slash", "slashHeld", "touch", "guardShake", "heal", "spawn"] as const) clean[key] = i[key] === true;
      q.push(clean);
    }
    if (q.length > MAX_QUEUE) q.splice(0, q.length - MAX_QUEUE);
  }

  step(): void {
    this.tick++;
    this.banterOnPhase();
    this.checkIdle();
    this.applyRenames();
    if (this.match.phase === "finished") {
      if ((this.tick - this.finishedTick - 1) * TUNING.step < KILLCAM.after) {
        this.finishTail?.step(this.sim.players.map(() => NO_INPUT));
      }
      if (this.options.visibility === "public") {
        this.match.nextRoundIn = Math.max(0, 30 - (this.tick - this.finishedTick) * TUNING.step);
        if (this.match.nextRoundIn === 0) this.nextRound(this.owner);
      }
      return;
    }
    this.admitQueuedPlayers();
    if (this.waitingForHost) {
      if (!this.match.launching || this.readySeats.size === 0 ||
          this.present.some((human, slot) => human && !this.readySeats.has(slot))) return;
      this.soloLivesWaiting = this.options.mode === "lives" && this.active.filter(Boolean).length === 1;
      this.waitingForHost = false;
      this.readySeats.clear();
      delete this.match.launching;
      this.match.phase = "playing";
      this.startedAt = this.sim.time;
    }
    const active = this.active;
    if (this.options.practice && !this.empty && this.match.phase === "waiting") {
      this.match.phase = "playing";
      this.startedAt ??= this.sim.time;
    }
    if (this.match.phase === "waiting" && !this.empty &&
        (active.filter(Boolean).length >= 2 || (this.startAsked && (this.options.waitForHost || this.mixedCouch))) &&
        (this.options.botFill || this.full || this.startAsked)) {
      if (!this.legacy && !this.options.botFill) {
        // Waiting players can warm up; scores, pickups and health start fresh once all human seats fill.
        this.sim.importState(new YeetSim(TUNING, roomLevel(this.options), this.options.capacity).exportState());
        this.events = [];
      }
      this.soloLivesWaiting = (this.options.waitForHost === true || this.mixedCouch) && this.options.mode === "lives" && active.filter(Boolean).length === 1;
      this.match.phase = "playing"; this.startedAt = this.sim.time;
    }
    const alive = this.sim.players.map((p, s) => active[s] && p.dead === 0);
    const inputs: YeetInput[] = [];
    const looks: number[] = [];
    for (let s = 0; s < this.present.length; s++) {
      if (!active[s]) {
        this.sim.players[s].dead = 1e9;
        inputs.push(NO_INPUT); continue;
      }
      if (this.brains[s]) {
        const out = this.brains[s]!.think(this.sim);
        this.sim.look(out.dYaw, out.dPitch, s); looks[s] = Math.hypot(out.dYaw, out.dPitch);
        this.last[s] = { ...out.input, seq: 0, dYaw: out.dYaw, dPitch: out.dPitch };
        inputs.push(out.input); continue;
      }
      if (this.maxLag > 0 && this.queues[s].length > this.maxLag) this.queues[s] = collapseQueue(this.queues[s], this.maxLag);
      const next = this.queues[s].shift();
      const inp = next ?? quiet(this.last[s]);
      if (next) { this.last[s] = next; this.acks[s] = next.seq; }
      this.sim.look(inp.dYaw, inp.dPitch, s); looks[s] = Math.hypot(inp.dYaw, inp.dPitch);
      inputs.push(inp);
    }
    const stepEvents = this.sim.step(inputs); this.events.push(...stepEvents);
    if (this.watch) {
      const playing = this.match.phase === "playing";
      this.watch.afterStep(this.sim, stepEvents, looks, alive, playing);
    }
    if (this.legacy || this.match.phase === "playing") {
      for (const event of stepEvents) {
        if (event.type === "pvpDown" && event.weapon && event.by >= 0 && event.by !== event.target) this.onWeaponKo?.(event);
        if (event.type === "pvpDown" && event.by >= 0 && event.by !== event.target && this.bots[event.by]) {
          this.banter.knockout(this.talker(event.by), this.clock);
        }
      }
    }
    if (this.legacy) return; // Keep the original unbounded duel flow; configured rooms own match rules.
    if (this.match.phase !== "playing") return;
    this.recorder.record(this.sim.time, this.sim.players, active, stepEvents, this.sim.players.map((_, slot) => this.heldInput(slot)));
    this.match.elapsed = this.sim.time - this.startedAt!;
    if (this.options.practice) return;
    this.match.remaining = Math.max(0, this.options.minutes * 60 - this.match.elapsed);
    if (this.options.mode === "lives") {
      this.sim.players.forEach((p, s) => { if (alive[s] && p.dead > 0) this.match.lives[s] = Math.max(0, this.match.lives[s] - 1); });
      const remaining = this.active.flatMap((yes, s) => yes ? [s] : []);
      if (remaining.length === 0 || (remaining.length === 1 && !this.soloLivesWaiting)) this.finish(remaining);
    } else if (this.options.mode === "timed") {
      if (this.match.remaining <= 0) {
        const best = Math.max(...this.sim.kos.filter((_, s) => active[s]));
        this.finish(this.sim.kos.flatMap((score, s) => active[s] && score === best ? [s] : []));
      }
    } else {
      const winners = this.sim.kos.flatMap((score, s) => active[s] && score >= this.options.scoreLimit ? [s] : []);
      if (winners.length) this.finish(winners);
    }
  }

  private finish(winners: number[]): void {
    this.match.phase = "finished"; this.match.winners = winners; this.finishedTick = this.tick;
    this.finishTail = new YeetSim(TUNING, { ...this.sim.level, arena: structuredClone(this.sim.arena) }, this.sim.players.length);
    this.finishTail.importState(this.sim.exportState());
    this.watch?.summary(); // one evidence row per combatant (bots are the honest baseline)
    if (this.recorder.awaitingTail) {
      const tail = new YeetSim(TUNING, this.sim.level, this.options.capacity);
      tail.importState(this.sim.exportState());
      this.recorder.finishTail(tail, this.present.map((human, slot) => human || !!this.bots[slot]));
    }
    if (this.options.visibility === "public") this.match.nextRoundIn = 30;
  }

  nextRound(slot: number): void {
    if (this.options.visibility !== "public" || !this.present[slot] || this.match.phase !== "finished") return;
    const maps = EIGHT_SPAWN_LEVELS;
    this.options.level = maps[(maps.indexOf(this.options.level as typeof maps[number]) + 1) % maps.length];
    this.options.mode = "kills";
    this.sim = new YeetSim(TUNING, roomLevel(this.options), this.options.capacity);
    this.restart(this.owner); this.round++;
    this.acks.fill(0); this.queuedSeq.fill(0); for (const l of this.looks) l.reset();
  }

  /**
   * TV couch (ADR 0010): the captain picks another map, mode or bot count from their phone, pseudocode:
   *   only the owner may -> new options (seats and privacy kept) -> a fresh sim on the new level -> back to warm-up
   *   with the same humans seated -> a new round number, so inputs from the old map are refused
   * Returns false when refused (not the owner).
   */
  reconfigure(slot: number, raw: Partial<RoomOptions>): boolean {
    if (slot < 0 || slot !== this.owner || !raw || typeof raw !== "object") return false;
    this.watch?.summary(); // before the map changes, so the rows name the map that was played
    const next = roomOptions({ ...this.options, ...raw, capacity: this.options.capacity, visibility: this.options.visibility });
    if (next.botCount === undefined) delete this.options.botCount;
    Object.assign(this.options, next);
    this.sim = new YeetSim(TUNING, roomLevel(this.options), this.options.capacity);
    this.match.phase = "finished"; // restart() resets from a finished match
    this.restart(slot);
    this.round++; this.acks.fill(0); this.queuedSeq.fill(0); for (const l of this.looks) l.reset();
    return true;
  }

  restart(slot: number): void {
    if (slot !== this.owner || this.match.phase !== "finished") return;
    this.sim.importState(new YeetSim(TUNING, roomLevel(this.options), this.options.capacity).exportState());
    this.match.phase = "waiting"; this.match.elapsed = 0; this.match.remaining = this.options.minutes * 60;
    this.match.winners = []; this.match.lives.fill(this.options.lives); this.startedAt = null; this.events = [];
    delete this.match.nextRoundIn;
    this.finishTail = null;
    this.banter.clear(); this.banterPhase = "waiting";
    this.recorder = new HighlightRecorder(); this.replaySent = false; this.startAsked = this.options.waitForHost === true || this.mixedCouch; this.soloLivesWaiting = false;
    for (let s = 0; s < this.present.length; s++) {
      this.queues[s].length = 0;
      this.last[s] = { ...NO_INPUT, seq: this.acks[s], dYaw: 0, dPitch: 0 };
      if (!this.present[s]) this.fill(s);
    }
    this.rebalance();
  }

  snapshot(clearEvents = true): Snapshot {
    const snap: Snapshot = { t: "snap", tick: this.tick, acks: [...this.acks], state: this.sim.exportState(),
      events: [...this.events], present: [...this.present], bots: [...this.bots], active: this.active,
      held: this.last.map((l, s) => this.active[s] ? heldOf(l) : NO_INPUT),
      match: structuredClone(this.match), owner: this.owner };
    if (this.finishTail) {
      const tail = this.finishTail.exportState();
      snap.state = { ...tail, kos: snap.state.kos };
    }
    snap.displays = [...this.displays];
    const afk = this.idleWarnings();
    if (afk) snap.afk = afk;
    snap.round = this.round; snap.profiles = structuredClone(this.profiles);
    if (this.match.phase === "finished" && (!this.replaySent || !clearEvents)) {
      snap.replay = this.recorder.clip();
      if (snap.replay) {
        const winner = this.match.winners[0] ?? snap.replay.slot;
        snap.replay.name = this.profiles[snap.replay.slot].name;
        snap.replay.operator = this.profiles[snap.replay.slot].operator;
        if (snap.replay.shooter !== undefined) snap.replay.shooterName = this.profiles[snap.replay.shooter]?.name;
        snap.replay.operators = this.profiles.map(profile => profile.operator);
        snap.replay.winner = { slot: winner, name: this.profiles[winner].name, score: this.sim.kos[winner] };
        snap.replay.intro = { time: this.sim.time, actors: this.sim.players.map((p, i) => this.active[i] ? { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch,
          speed: Math.hypot(p.vel.x, p.vel.y, p.vel.z), weapon: p.weapon, dead: p.dead > 0, ground: p.onGround, hidden: p.swallowed } : null) };
      }
      if (clearEvents) this.replaySent = true;
    }
    if (clearEvents) this.events = [];
    return snap;
  }
}
