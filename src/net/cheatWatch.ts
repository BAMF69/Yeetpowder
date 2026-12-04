// ---------------------------------------------------------------------------
// cheatWatch.ts
// Purpose : Anti-cheat evidence logging (docs/SECURITY_AUDIT.md plan steps 2 and 5). Watches one authoritative room
//           and writes rows of per-seat statistics; it never kicks or bans: a human reviews (tools/cheat_report.py).
// Usage   : room.watch = new CheatWatch(room, (row) => writeJsonl(row));   // server/main.ts does this per room
//           Room calls watch.received(...) per accepted input and watch.afterStep(...) per sim step.
//           watch.summary("match") at a match's end writes one row per combatant, bots included (the honest baseline).
// Notes   : What is measured, pseudocode:
//   input rate   accepted inputs / steps present. An honest client sends one per step; > RATE_FLAG over a window
//                means a sped-up client clock (the room already refuses to move it faster: this is the evidence).
//   over cap     a look delta above TUNING.maxLookPerStep. The real client spreads turns (lookLimit.ts), so any of
//                these means a modified client.
//   accuracy     hitscan shots and hits per weapon, and headshots (a hit that took the weapon's full damage).
//   snap hits    a turn of >= SNAP_MIN in one step that stops dead (< SNAP_STOP the next step), then a hit within
//                SNAP_WINDOW steps: the aimbot signature. Humans flick too: it is the RATE of these that matters.
//   hidden aim   ~10 times a second: for each enemy within HIDDEN_RANGE that a wall hides from the player's eye, is
//                the aim within HIDDEN_CONE of it? Honest players rarely aim at what they cannot see; wallhacks do.
//   A row is written per human every WINDOW seconds when something in it crosses a flag, and per combatant at
//   summary(). Rows carry an id from the server (a salted address hash), never a raw address.
//   DEBUG: YEET_DEBUG=1 on the server prints each flagged row as it is written.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { rayArena } from "../core/yeet/arena";
import type { TaggedEvent, YeetSim } from "../core/yeet/sim";
import { TUNING } from "../core/yeet/tuning";

export const WATCH = {
  /** Seconds per evidence window. */
  window: 30,
  /** Inputs per step above which a window's input rate is flagged (honest: ~1.0; catch-up bursts average out). */
  rateFlag: 1.1,
  /** Rad in one step that counts as a flick, and the next step's turn below which it "stopped dead". */
  snapMin: 0.3,
  snapStop: 0.02,
  /** Steps after a snap in which a hit counts as a snap hit. */
  snapWindow: 4,
  /** Hidden-aim sampling: every N steps, enemies within this range (m), aim within this cone (rad). */
  hiddenEvery: 12,
  hiddenRange: 40,
  hiddenCone: 0.05,
  /** A window is flagged at these: snap hits with snapRatio of all hits, hidden aim share, over-cap looks. */
  snapHitsFlag: 5,
  snapRatioFlag: 0.5,
  hiddenShareFlag: 0.25,
  hiddenMinSamples: 30,
  overCapFlag: 1,
} as const;

/** The room facts the watch reads (Room satisfies this; a test can fake it). */
export interface WatchedRoom {
  code: string;
  options: { level: string; mode: string };
  present: readonly boolean[];
  profiles: readonly { name: string }[];
  bots: readonly (string | null)[];
}

interface Stats {
  steps: number; received: number; overCap: number;
  shots: Record<string, number>; hits: Record<string, number>; heads: number;
  snapHits: number; hiddenSamples: number; hiddenOnTarget: number; kos: number;
}

const empty = (): Stats => ({ steps: 0, received: 0, overCap: 0, shots: {}, hits: {}, heads: 0, snapHits: 0,
  hiddenSamples: 0, hiddenOnTarget: 0, kos: 0 });
const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
const add = (r: Record<string, number>, k: string, n = 1) => { r[k] = (r[k] ?? 0) + n; };
const CHEST = 1.1;

export interface WatchRow {
  at: string; kind: "window" | "match" | "left"; room: string; level: string; mode: string; slot: number; name: string;
  who: "player" | "bot"; id: string; seconds: number; inputRate: number | null; overCap: number;
  shots: Record<string, number>; hits: Record<string, number>; accuracy: number | null; headRatio: number | null;
  snapHits: number; snapRatio: number | null; hiddenShare: number | null; hiddenSamples: number; kos: number;
  flags: string[];
}

export class CheatWatch {
  private win: Stats[] = [];
  private match: Stats[] = [];
  private lastLook: number[] = [];
  /** Steps since each seat's last snap (Infinity: none recent). */
  private sinceSnap: number[] = [];
  private stepCount = 0;
  /** The server's id for a seat (a salted address hash); "" for bots and unknown. */
  idOf: (slot: number) => string = () => "";

  constructor(private readonly room: WatchedRoom, private readonly write: (row: WatchRow) => void) {}

  private seat(slot: number): void {
    while (this.win.length <= slot) { this.win.push(empty()); this.match.push(empty()); this.lastLook.push(0); this.sinceSnap.push(Infinity); }
  }

  /** A seat's input as it arrived, before the look cap (Room.push). */
  received(slot: number, rawYaw: number, rawPitch: number): void {
    this.seat(slot);
    const over = Math.max(Math.abs(rawYaw), Math.abs(rawPitch)) > TUNING.maxLookPerStep + 1e-9;
    for (const s of [this.win[slot], this.match[slot]]) { s.received++; if (over) s.overCap++; }
  }

  /**
   * After one sim step: `looks` is each seat's applied yaw change this step, `counted` whether the seat is a live
   * combatant (present human or bot, alive), `playing` whether the match is on (warm-up is not measured).
   */
  afterStep(sim: YeetSim, events: readonly TaggedEvent[], looks: readonly number[], counted: readonly boolean[], playing: boolean): void {
    if (!playing) return;
    this.stepCount++;
    const fired = new Map<number, string>();
    for (let s = 0; s < counted.length; s++) {
      this.seat(s);
      if (!counted[s]) { this.sinceSnap[s] = Infinity; continue; }
      for (const st of [this.win[s], this.match[s]]) st.steps++;
      const look = Math.abs(looks[s] ?? 0);
      if (this.lastLook[s] >= WATCH.snapMin && look < WATCH.snapStop) this.sinceSnap[s] = 0;
      else this.sinceSnap[s]++;
      this.lastLook[s] = look;
    }
    for (const e of events) {
      const p = e.p;
      if (p === undefined || p < 0 || !counted[p]) continue;
      if (e.type === "fire" && !("projectile" in (TUNING.weapons[e.weapon] ?? {}))) {
        fired.set(p, e.weapon);
        for (const st of [this.win[p], this.match[p]]) add(st.shots, e.weapon);
      } else if (e.type === "pvpHit" && e.by === p && fired.has(p)) {
        const weapon = fired.get(p)!;
        const head = Math.abs(e.damage - (TUNING.weapons[weapon as keyof typeof TUNING.weapons]?.damage ?? -1)) < 1e-6;
        const snap = this.sinceSnap[p] <= WATCH.snapWindow;
        for (const st of [this.win[p], this.match[p]]) { add(st.hits, weapon); if (head) st.heads++; if (snap) st.snapHits++; }
      } else if (e.type === "pvpDown" && e.by === p) {
        for (const st of [this.win[p], this.match[p]]) st.kos++;
      }
    }
    if (this.stepCount % WATCH.hiddenEvery === 0) this.sampleHidden(sim, counted);
    if (this.stepCount % Math.round(WATCH.window / TUNING.step) === 0) this.flushWindow();
  }

  private sampleHidden(sim: YeetSim, counted: readonly boolean[]): void {
    const t = TUNING.player;
    sim.players.forEach((me, s) => {
      if (!counted[s]) return;
      const eye = { x: me.pos.x, y: me.pos.y + t.eyeHeight, z: me.pos.z };
      // aim direction: yaw 0 looks down -z, yaw going down turns right (tuning.ts header)
      const aim = { x: -Math.sin(me.yaw) * Math.cos(me.pitch), y: Math.sin(me.pitch), z: -Math.cos(me.yaw) * Math.cos(me.pitch) };
      sim.players.forEach((them, j) => {
        if (j === s || !counted[j]) return;
        const to = { x: them.pos.x - eye.x, y: them.pos.y + CHEST - eye.y, z: them.pos.z - eye.z };
        const d = Math.hypot(to.x, to.y, to.z);
        if (d < 1 || d > WATCH.hiddenRange) return;
        const dir = { x: to.x / d, y: to.y / d, z: to.z / d };
        if (rayArena(sim.arena, eye, dir, d) >= d - 0.3) return; // visible: not this test
        const on = Math.acos(Math.max(-1, Math.min(1, aim.x * dir.x + aim.y * dir.y + aim.z * dir.z))) < WATCH.hiddenCone;
        for (const st of [this.win[s], this.match[s]]) { st.hiddenSamples++; if (on) st.hiddenOnTarget++; }
      });
    });
  }

  private row(kind: WatchRow["kind"], slot: number, st: Stats): WatchRow {
    const shots = sum(st.shots), hits = sum(st.hits);
    const bot = !!this.room.bots[slot];
    const inputRate = bot || !st.steps ? null : st.received / st.steps;
    const r: WatchRow = {
      at: new Date().toISOString(), kind, room: this.room.code, level: this.room.options.level, mode: this.room.options.mode,
      slot, name: this.room.profiles[slot]?.name ?? "", who: bot ? "bot" : "player", id: bot ? "" : this.idOf(slot),
      seconds: +(st.steps * TUNING.step).toFixed(1), inputRate: inputRate === null ? null : +inputRate.toFixed(3),
      overCap: st.overCap, shots: st.shots, hits: st.hits, accuracy: shots ? +(hits / shots).toFixed(3) : null,
      headRatio: hits ? +(st.heads / hits).toFixed(3) : null, snapHits: st.snapHits,
      snapRatio: hits ? +(st.snapHits / hits).toFixed(3) : null,
      hiddenShare: st.hiddenSamples ? +(st.hiddenOnTarget / st.hiddenSamples).toFixed(3) : null,
      hiddenSamples: st.hiddenSamples, kos: st.kos, flags: [],
    };
    if (!bot) {
      if (inputRate !== null && st.steps * TUNING.step >= 10 && inputRate > WATCH.rateFlag) r.flags.push("input-rate");
      if (st.overCap >= WATCH.overCapFlag) r.flags.push("look-over-cap");
      if (st.snapHits >= WATCH.snapHitsFlag && (r.snapRatio ?? 0) >= WATCH.snapRatioFlag) r.flags.push("snap-hits");
      if (st.hiddenSamples >= WATCH.hiddenMinSamples && (r.hiddenShare ?? 0) >= WATCH.hiddenShareFlag) r.flags.push("hidden-aim");
    }
    return r;
  }

  /** Window rows: only humans, only when flagged (quiet logs for honest play). */
  private flushWindow(): void {
    this.win.forEach((st, slot) => {
      if (this.room.present[slot] && st.steps) { const r = this.row("window", slot, st); if (r.flags.length) this.write(r); }
      this.win[slot] = empty();
    });
  }

  /** One row per combatant who played (humans and bots), then the counts start again (a match's end, a new map). */
  summary(): void {
    this.match.forEach((st, slot) => {
      if (st.steps && (this.room.present[slot] || this.room.bots[slot])) this.write(this.row("match", slot, st));
      this.match[slot] = empty(); this.win[slot] = empty();
    });
  }

  /** A seat's player left mid-match: write what they did (so leaving does not hide it), then clear the seat. */
  seatLeft(slot: number): void {
    this.seat(slot);
    if (this.match[slot].steps) this.write(this.row("left", slot, this.match[slot]));
    this.win[slot] = empty(); this.match[slot] = empty(); this.lastLook[slot] = 0; this.sinceSnap[slot] = Infinity;
  }
}

// ---------------------------------------------------------------------------
// end of cheatWatch.ts
// ---------------------------------------------------------------------------
