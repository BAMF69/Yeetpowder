// ---------------------------------------------------------------------------
// peerLink.ts
// Purpose : Online duels with no game server (ADR 0004): the player who makes the room hosts it in their own
//           browser tab (the same Room the home server runs, stepped at 120 Hz here), and the other player connects
//           to that tab directly over WebRTC. PeerJS's free public broker only introduces the two browsers by room
//           code; the game traffic then goes player to player.
// Usage   : host:  new PeerHost(onMsg)  -> send({ t: "create" }) once status is "open"
//           guest: new PeerGuest(onMsg) -> send({ t: "join", code }) once status is "open"
//           both are Transports (transport.ts) for DuelLink.
// Notes   : The broker knows each room as "yeetpowder-v1-<CODE>". A data channel set reliable and ordered, so inputs
//           are sent once (as on the WebSocket). The host plays with no network delay (their inputs go straight into
//           the room); their prediction still runs, and is exact. The room's clock ticks from a tiny Web Worker:
//           a hidden tab's own timers slow to about once a second (tested: snapshots fell from 30 to 7 per second),
//           a worker's far less. A phone that sleeps the browser still pauses it: the host keeps the game open. Some networks block direct connections
//           (no relay server yet): then joining fails with a message. DEBUG: ?debug logs on the "net" channel.
//           Snapshots go out in pieces when large (wireChunks.ts): the one with the end-of-match replay is ~300 KB.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { Peer, type DataConnection } from "peerjs";
import { Log } from "../../core/log";
import { TUNING } from "../../core/yeet/tuning";
import { makeCode, MAX_CLIENT_WIRE_BYTES, MAX_SERVER_WIRE_BYTES, parseWireJson, secureRandom, SNAP_EVERY, type ClientMsg, type NetInput, type ServerMsg } from "../../net/protocol";
import { WireJoiner } from "../../net/wireChunks";
import { canZip, Inbox, Outbox, Wire } from "../../net/wireZip";
import { IDLE, KICK_REASON, WATCH_REASON } from "../../net/idlePolicy";
import { shell } from "../../shell/app";
import { trackLocalWeaponKos } from "../weaponKos";
import { Room } from "../../net/room";
import type { NetStatus, Transport } from "./transport";
import { validVoiceRoster, type VoiceMember, type VoiceRequest, type VoiceRoster } from "../../net/voiceProtocol";
import { RoomVoice } from "./roomVoice";
import { peerOptions, type PeerSetup } from "./peerRelay";

export const PREFIX = "yeetpowder-v1-";
export const CONNECT = { reliable: true, serialization: "raw" } as const;
const STEP_MS = TUNING.step * 1000;
const MAX_STEPS_PER_TICK = 30; // after a long stall, catch up this much and drop the rest (as the server does)

export const parse = (raw: unknown, limit = MAX_CLIENT_WIRE_BYTES): ClientMsg | ServerMsg | null =>
  parseWireJson(raw, limit) as ClientMsg | ServerMsg | null;

/** Words for a PeerJS error a player might see. */
export function reasonFor(type: string): string {
  if (type === "network" || type === "server-error" || type === "socket-error" || type === "socket-closed") {
    return "Could not reach the matchmaking service (check the internet connection).";
  }
  if (type === "browser-incompatible") return "This browser cannot make direct connections (WebRTC).";
  if (type === "webrtc") return "The direct connection failed (some networks block it).";
  return `Connection problem (${type}).`;
}

/**
 * Calls `fn` about every 4 ms from a Web Worker's timer (made from a few lines of code, no file), which a hidden tab
 * slows far less than its own. Falls back to a page timer if workers are blocked.
 */
function tickWorker(fn: () => void): () => void {
  try {
    const src = "setInterval(() => postMessage(0), 4);";
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const w = new Worker(url);
    let fallback = 0;
    const revoke = () => URL.revokeObjectURL(url);
    w.onmessage = () => { revoke(); w.onmessage = fn; fn(); };
    w.onerror = () => {
      revoke();
      w.terminate();
      if (!fallback) fallback = window.setInterval(fn, 4);
    };
    return () => { revoke(); w.terminate(); window.clearInterval(fallback); };
  } catch (err) {
    Log.warn("net", `no worker clock (${String(err)}): the room slows while this tab is hidden`);
    const timer = window.setInterval(fn, 4);
    return () => window.clearInterval(timer);
  }
}


// ---- host ----------------------------------------------------------------------------
export class PeerHost implements Transport {
  status: NetStatus = "connecting";
  rtt = 0;
  failReason = "";
  private peer: Peer | null = null;
  voice?: RoomVoice;
  private hostVoiceEnabled = false;
  private readonly voiceGuests = new Set<DataConnection>();
  private code = "";
  private room: Room | null = null;
  private hostSlot = -1;
  private readonly conns: Array<DataConnection | null> = Array(8).fill(null);
  private readonly watchers = new Set<DataConnection>();
  private stopClock: (() => void) | null = null;
  private last = 0;
  private acc = 0;
  private announcedRound = 1;

  /** Relay-only on the public site (peerRelay.ts): players never learn the host's address, nor it theirs. */
  private peerSetup: PeerSetup = {};

  private preparing = true;
  settingUp(): boolean { return this.preparing; }

  constructor(private readonly onMsg: (m: ServerMsg) => void) {
    peerOptions().then((setup) => {
      this.preparing = false;
      if (this.status === "closed") return;
      this.peerSetup = setup;
      this.register(0);
    }, (error: Error) => {
      this.preparing = false;
      this.failReason = error.message;
      this.status = "closed";
    });
  }

  /** Takes a free room code on the broker (a taken one: try another). */
  private register(tries: number): void {
    this.code = makeCode(secureRandom, tries);
    const peer = new Peer(PREFIX + this.code, this.peerSetup);
    this.peer = peer;
    this.voice = new RoomVoice(peer, (enabled) => {
      this.hostVoiceEnabled = enabled;
      this.broadcastVoice();
    });
    peer.on("open", () => {
      this.status = "open";
      Log.debug("net", `hosting as ${this.code}`);
    });
    peer.on("connection", (conn) => this.accept(conn));
    peer.on("error", (err) => {
      if (err.type === "unavailable-id" && tries < 5 && !this.room) {
        this.voice?.close();
        peer.destroy();
        this.register(tries + 1);
        return;
      }
      Log.warn("net", `host: ${err.type} ${String(err.message ?? "")}`);
      if (!this.room) {
        this.failReason = reasonFor(err.type);
        this.status = "closed";
      }
    });
    // the broker dropping us after the room exists does not end the duel (players are already connected)
    peer.on("disconnected", () => Log.debug("net", "host: broker connection dropped (the duel goes on)"));
  }

  send(msg: ClientMsg): void {
    if (msg.t === "start") { this.room?.start(this.hostSlot); return; }
    if (msg.t === "ready") { this.room?.ready(this.hostSlot); return; }
    if (msg.t === "next") { this.room?.nextRound(this.hostSlot); return; }
    if (msg.t === "rematch") { this.room?.restart(this.hostSlot); return; }
    if (msg.t === "display") {
      if (this.room && !this.room.setDisplay(this.hostSlot, msg.display)) this.onMsg({ t: "error", reason: "All four shared views are in use." });
      return;
    }
    if (msg.t === "profile") { this.room?.setProfile(this.hostSlot, msg.profile); return; }
    if (msg.t === "chat") { this.say(this.hostSlot, msg.text, this.onMsg); return; }
    if (msg.t === "releaseSeat" && this.room && this.hostSlot >= 0) {
      this.room.leave(this.hostSlot);
      this.hostSlot = -1;
      this.updateHostVoice();
      this.onMsg({ t: "joined", code: this.code, slot: -1, level: this.room.options.level, options: this.room.options });
      return;
    }
    if (msg.t === "cancelClaim") { this.room?.cancelJoin(this); return; }
    if (msg.t === "claim") {
      // the host stops watching its own room and takes a seat (the warm start's drop-in)
      if (!this.room || this.hostSlot >= 0) return;
      const room = this.room;
      if (msg.wait) {
        room.queueJoin(this, msg.profile, slot => {
          this.hostSlot = slot;
          this.updateHostVoice();
          this.onMsg({ t: "joined", code: this.code, slot, level: room.options.level, options: room.options });
        });
        return;
      }
      this.hostSlot = room.join(msg.profile, false, msg.display);
      this.updateHostVoice();
      this.onMsg(this.hostSlot < 0 ? { t: "error", reason: "That room is full." }
        : { t: "joined", code: this.code, slot: this.hostSlot, level: this.room.options.level, options: this.room.options, display: this.room.displays[this.hostSlot] });
      return;
    }
    if (msg.t !== "create" || this.room) return; // the host only ever makes its own room
    this.room = new Room(this.code, msg.options);
    trackLocalWeaponKos(this.room, shell.store);
    this.hostSlot = msg.spectate ? -1 : this.room.join(msg.profile, false, msg.display); // spectate: watch your own room until "claim"
    this.updateHostVoice();
    this.onMsg({ t: "joined", code: this.code, slot: this.hostSlot, level: this.room.options.level, options: this.room.options, display: this.room.displays[this.hostSlot] });
    this.last = performance.now();
    this.stopClock = tickWorker(() => this.tick());
    this.onMsg(this.room.snapshot(false));
  }

  queue(input: NetInput): void {
    if (this.hostSlot >= 0) this.room?.push(this.hostSlot, [input]); // no network between you and your own room
  }

  flush(): void {}

  close(): void {
    this.stopClock?.();
    this.stopClock = null;
    this.voice?.close();
    for (const c of this.conns) c?.close();
    for (const c of this.watchers) c.close();
    this.peer?.destroy();
    this.status = "closed";
  }

  private accept(conn: DataConnection): void {
    let slot = -1;
    let watching = false;
    const out = this.out(conn);
    conn.on("data", (raw) => {
      const msg = parse(raw) as ClientMsg | null;
      if (!msg || !this.room) return;
      if (msg.t === "voiceOptIn") {
        if (slot < 0 || typeof msg.enabled !== "boolean") return;
        if (this.voiceGuests.has(conn) === msg.enabled) {
          if (msg.enabled) this.broadcastVoice(conn);
          return;
        }
        if (msg.enabled) this.voiceGuests.add(conn);
        else this.voiceGuests.delete(conn);
        this.broadcastVoice();
      }
      else if (msg.t === "ping") out.send(JSON.stringify({ t: "pong", at: msg.at } satisfies ServerMsg));
      else if (msg.t === "display" && slot >= 0) {
        if (!this.room.setDisplay(slot, msg.display)) out.send(JSON.stringify({ t: "error", reason: "All four shared views are in use." } satisfies ServerMsg));
      }
      else if (msg.t === "profile" && slot >= 0) this.room.setProfile(slot, msg.profile);
      else if (msg.t === "chat" && slot >= 0) this.say(slot, msg.text, (m) => out.send(JSON.stringify(m)));
      else if (msg.t === "in" && slot >= 0 && Array.isArray(msg.inputs)) this.room.push(slot, msg.inputs);
      else if (msg.t === "next" && slot >= 0) this.room.nextRound(slot);
      else if (msg.t === "rematch" && slot >= 0) this.room.restart(slot);
      else if (msg.t === "start" && slot >= 0) this.room.start(slot);
      else if (msg.t === "ready" && slot >= 0) this.room.ready(slot);
      else if (msg.t === "releaseSeat" && slot >= 0) {
        this.room.leave(slot);
        this.conns[slot] = null;
        slot = -1; watching = true; this.watchers.add(conn); this.watchingSince.set(conn, Date.now());
        if (this.voiceGuests.delete(conn)) this.broadcastVoice();
        out.send(JSON.stringify({ t: "joined", code: this.code, slot, level: this.room.options.level, options: this.room.options } satisfies ServerMsg));
      }
      else if (msg.t === "cancelClaim") this.room.cancelJoin(conn);
      else if (msg.t === "claim" && watching) {
        const room = this.room;
        const admit = (joined: number) => {
          slot = joined;
          room.markRemote(slot); // a guest on another device: an idle seat is removed (idlePolicy.ts)
          watching = false;
          this.watchers.delete(conn);
          this.conns[slot] = conn;
          out.send(JSON.stringify({ t: "joined", code: this.code, slot, level: room.options.level, options: room.options } satisfies ServerMsg));
          this.broadcastVoice();
        };
        if (msg.wait) room.queueJoin(conn, msg.profile, admit);
        else {
          const joined = room.join(msg.profile);
          if (joined < 0) out.send(JSON.stringify({ t: "error", reason: "That room is full." } satisfies ServerMsg));
          else admit(joined);
        }
      }
      else if (msg.t === "join" && slot < 0 && !watching) {
        out.zip = msg.zip === true; // the guest's page can inflate binary messages
        if (msg.spectate) {
          if (this.watchers.size >= 16) { out.send(JSON.stringify({ t: "error", reason: "Too many spectators." } satisfies ServerMsg)); return; }
          watching = true; this.watchers.add(conn); this.watchingSince.set(conn, Date.now());
          out.send(JSON.stringify({ t: "joined", code: this.code, slot: -1, level: this.room.options.level, options: this.room.options } satisfies ServerMsg));
          out.send(JSON.stringify({ ...this.room.snapshot(false), events: [] })); return;
        }
        slot = this.room.join(msg.profile, false, msg.display);
        if (slot < 0) {
          out.send(JSON.stringify({ t: "error", reason: "That room is full." } satisfies ServerMsg));
          return;
        }
        this.conns[slot] = conn;
        this.room.markRemote(slot); // a guest on another device: an idle seat is removed (idlePolicy.ts)
        out.send(JSON.stringify({ t: "joined", code: this.code, slot, level: this.room.options.level, options: this.room.options } satisfies ServerMsg));
        this.broadcastVoice();
        out.send(JSON.stringify(this.room.snapshot(false)));
        this.onMsg(this.room.snapshot(false));
        Log.debug("net", `player ${slot + 1} joined`);
      }
    });
    const gone = () => {
      this.room?.cancelJoin(conn);
      if (watching) { this.watchers.delete(conn); watching = false; return; }
      if (slot < 0 || !this.room) return;
      if (this.conns[slot] !== conn) { slot = -1; return; } // already removed (idle): the seat may be someone else's now
      this.room.leave(slot);
      this.conns[slot] = null;
      if (this.voiceGuests.delete(conn)) this.broadcastVoice();
      Log.debug("net", `player ${slot + 1} left`);
      slot = -1;
    };
    conn.on("close", gone);
    conn.on("error", gone);
  }

  /** When each spectator started watching (idlePolicy.ts). */
  private readonly watchingSince = new WeakMap<DataConnection, number>();

  /** Tells a guest why it is being removed, then closes its link once the message has gone out. */
  private kick(conn: DataConnection, reason: string): void {
    this.out(conn).send(JSON.stringify({ t: "kicked", reason } satisfies ServerMsg));
    window.setTimeout(() => conn.close(), 1000);
  }

  /** Idle guests (the room already gave their seats to bots) and spectators who have watched long enough. */
  private removeIdle(room: Room): void {
    for (const slot of room.takeIdleKicks()) {
      const conn = this.conns[slot];
      if (!conn) continue;
      this.conns[slot] = null;
      if (this.voiceGuests.delete(conn)) this.broadcastVoice();
      Log.debug("net", `player ${slot + 1} removed for being idle`);
      this.kick(conn, KICK_REASON);
    }
    if (room.tick % 120 !== 0) return;
    const now = Date.now();
    for (const conn of this.watchers) {
      if (now - (this.watchingSince.get(conn) ?? now) < IDLE.spectatorMax * 1000) continue;
      this.watchers.delete(conn);
      this.kick(conn, WATCH_REASON);
    }
  }

  /** Each guest's ordered, possibly compressed, outgoing queue (wireZip.ts). */
  private readonly outboxes = new WeakMap<DataConnection, Outbox>();
  private out(conn: DataConnection): Outbox {
    let box = this.outboxes.get(conn);
    if (!box) this.outboxes.set(conn, (box = new Outbox(conn)));
    return box;
  }

  /**
   * A chat line from `slot` (a guest's, or yours): the room filters and limits it, then it goes to every guest,
   * every spectator and this tab. `reply` carries a word back to the sender only (slowed, or info removed).
   */
  private say(slot: number, text: unknown, reply: (m: ServerMsg) => void): void {
    const said = this.room?.say(slot, text);
    if (!said) return;
    if (said.note) reply({ t: "chatNote", text: said.note });
    if (!said.line) return;
    const json = JSON.stringify(said.line);
    for (const c of [...this.conns, ...this.watchers]) if (c?.open) this.out(c).send(json);
    this.onMsg(said.line);
  }

  private updateHostVoice(): void {
    this.voice?.setAvailable(this.hostSlot >= 0);
    this.broadcastVoice();
  }

  private broadcastVoice(target?: DataConnection): void {
    if (!this.room) return;
    const members: VoiceMember[] = [];
    if (this.hostVoiceEnabled && this.hostSlot >= 0 && this.peer?.id) {
      members.push({ id: this.peer.id, slot: this.hostSlot });
    }
    this.conns.forEach((conn, slot) => {
      if (conn?.open && this.voiceGuests.has(conn)) members.push({ id: conn.peer, slot });
    });
    const packet = JSON.stringify({ t: "voiceRoster", members } satisfies VoiceRoster);
    const available = JSON.stringify({ t: "voiceRoster", members: [] } satisfies VoiceRoster);
    if (target) {
      if (target.open) this.out(target).send(packet);
      return;
    }
    for (const conn of this.conns) if (conn?.open) this.out(conn).send(this.voiceGuests.has(conn) ? packet : available);
    this.voice?.setRoster(members);
  }

  /** The room's clock, as the server's: fixed 120 Hz steps, a snapshot every SNAP_EVERY to you and the guest. */
  private tick(): void {
    const room = this.room;
    if (!room) return;
    const now = performance.now();
    this.acc += now - this.last;
    this.last = now;
    let steps = 0;
    while (this.acc >= STEP_MS && steps < MAX_STEPS_PER_TICK) {
      this.acc -= STEP_MS;
      steps++;
      room.step();
      this.removeIdle(room);
      for (const line of room.takeChat()) { // bots' banter, sent like a human's line
        const json = JSON.stringify(line);
        for (const c of [...this.conns, ...this.watchers]) if (c?.open) this.out(c).send(json);
        this.onMsg(line);
      }
      if (room.round !== this.announcedRound) {
        this.announcedRound = room.round;
        const message = { t: "round", options: { ...room.options }, round: room.round } as const;
        const json = JSON.stringify(message);
        for (const c of [...this.conns, ...this.watchers]) if (c?.open) this.out(c).send(json);
        this.onMsg(message);
      }
      if (room.tick % SNAP_EVERY !== 0) continue;
      const snap = room.snapshot();
      const wire = new Wire(JSON.stringify(snap)); // compressed once for every guest that reads it
      for (const c of this.conns) if (c?.open) this.out(c).send(wire);
      for (const c of this.watchers) if (c.open) this.out(c).send(wire);
      this.onMsg(snap);
    }
    if (steps === MAX_STEPS_PER_TICK) this.acc = 0;
  }
}

// ---- guest ---------------------------------------------------------------------------
export class PeerGuest implements Transport {
  status: NetStatus = "connecting";
  rtt = 0;
  failReason = "";
  private peer: Peer | null = null;
  readonly voice: RoomVoice;
  private conn: DataConnection | null = null;
  private voiceSeat = false;
  private kickedReason = "";
  private outbox: NetInput[] = [];
  private joiner = new WireJoiner();
  private readonly pinger: number;
  private preparing = true;
  settingUp(): boolean { return this.preparing; }

  constructor(private readonly onMsg: (m: ServerMsg) => void) {
    this.voice = new RoomVoice(null, (enabled) => {
      if (this.conn?.open) this.conn.send(JSON.stringify({ t: "voiceOptIn", enabled } satisfies VoiceRequest));
    });
    // Relay-only on the public site (peerRelay.ts): the host and other players never learn this player's address.
    peerOptions().then((setup) => { this.preparing = false; if (this.status !== "closed") this.start(new Peer(setup)); }, (error: Error) => {
      this.preparing = false;
      this.failReason = error.message;
      this.status = "closed";
    });
    this.pinger = window.setInterval(() => this.send({ t: "ping", at: performance.now() }), 1000);
  }

  private start(peer: Peer): void {
    this.peer = peer;
    this.voice.attach(peer);
    peer.on("open", () => (this.status = "open"));
    peer.on("error", (err) => {
      Log.warn("net", `guest: ${err.type} ${String(err.message ?? "")}`);
      if (err.type === "peer-unavailable") {
        // PeerJS uses the same error for gameplay joins and outgoing media calls.
        if (this.conn?.open) return;
        this.conn = null;
        this.onMsg({ t: "error", reason: "No room with that code (is the host's game still open?)." });
        return;
      }
      this.failReason = reasonFor(err.type);
      if (!this.conn?.open) this.status = "closed";
    });
  }

  send(msg: ClientMsg): void {
    if (msg.t === "join") {
      this.voiceSeat = false;
      this.voice.setAvailable(false);
      if (!this.peer) return; // the link is still being set up: connect() sends join only once status is "open"
      this.conn?.close();
      const conn = this.peer.connect(PREFIX + msg.code, CONNECT);
      this.conn = conn;
      this.joiner = new WireJoiner(); // a half-received message of an old link is no use
      conn.on("open", () => conn.send(JSON.stringify({ ...msg, zip: canZip() })));
      const inbox = new Inbox(); // inflates compressed snapshots, keeps arrival order
      conn.on("data", (raw) => { if (this.conn === conn) inbox.push(raw, (data) => { if (this.conn === conn) this.receive(data); }); });
      conn.on("error", (error) => {
        if (this.conn !== conn || conn.open) return;
        Log.warn("net", `guest data connection: ${String(error)}`);
      });
      conn.on("close", () => {
        if (this.conn !== conn) return;
        this.voiceSeat = false;
        this.voice.setAvailable(false);
        this.failReason = this.kickedReason || "The host left (their game closed).";
        this.status = "closed";
      });
      return;
    }
    if (msg.t === "releaseSeat") {
      this.voiceSeat = false;
      this.voice.setAvailable(false);
    }
    if (this.conn?.open) this.conn.send(JSON.stringify(msg));
  }

  queue(input: NetInput): void {
    this.outbox.push(input);
  }

  joinProgress(): { brokerOpen: boolean; ice?: string } {
    return { brokerOpen: this.status === "open", ice: this.conn?.peerConnection?.iceConnectionState };
  }

  flush(): void {
    if (!this.outbox.length || !this.conn?.open) return;
    this.send({ t: "in", inputs: this.outbox });
    this.outbox = [];
  }

  close(): void {
    window.clearInterval(this.pinger);
    this.voice.close();
    this.conn?.close();
    this.peer?.destroy();
    this.status = "closed";
  }

  private receive(raw: unknown): void {
    const msg = parse(this.joiner.push(raw), MAX_SERVER_WIRE_BYTES) as ServerMsg | null;
    if (!msg) return;
    if (msg.t === "pong") {
      this.rtt = performance.now() - msg.at;
      return;
    }
    if (msg.t === "kicked") {
      this.failReason = msg.reason; // shown when the link closes ("Connection lost" otherwise)
      this.kickedReason = msg.reason;
      this.onMsg(msg); // a phone pad shows it at once
      return;
    }
    if (msg.t === "voiceRoster") {
      if (!this.voiceSeat || !validVoiceRoster(msg.members)) return;
      this.voice.setAvailable(true);
      this.voice.setRoster(msg.members);
      return;
    }
    if (msg.t === "joined") {
      this.voiceSeat = msg.slot >= 0;
      if (!this.voiceSeat) this.voice.setAvailable(false);
    }
    this.onMsg(msg);
  }
}
