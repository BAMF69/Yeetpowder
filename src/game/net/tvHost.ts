// ---------------------------------------------------------------------------
// tvHost.ts
// Purpose : The TV page's side of TV couch play (ADR 0010): it registers a room code, accepts phones as players in
//           the TV's own Room (ArenaWorld steps it), passes their inputs in and sends every snapshot back out, so
//           each phone can show its own health, ammo and weapons.
// Usage   : const tv = new TvHost(room, shell.params.has("local-link"));
//           after the world steps the room and takes a snapshot: tv.broadcast(snap); tv.code once tv.status is "open"
// Notes   : Same messages as every other room (src/net/protocol.ts). Phones connect over PeerJS like a browser-hosted
//           invite room (ADR 0004); ?local-link swaps in a same-browser BroadcastChannel for tests (localLink.ts).
//           At most four phones (tvCouch.ts TV_SEATS: the split screen's 2x2 grid); a fifth hears "The TV is full".
//           No spectators here: anyone else can watch the TV. DEBUG: ?debug logs joins and leaves on "net".
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import { Peer, type DataConnection } from "peerjs";
import { Log } from "../../core/log";
import { makeCode, secureRandom, type ClientMsg, type NetInput, type ServerMsg, type Snapshot } from "../../net/protocol";
import type { PlayerProfile } from "../../net/profile";
import type { Room } from "../../net/room";
import type { RoomOptions } from "../../net/roomOptions";
import { phoneJson, tvHasSeat, TV_SILENT_S } from "../../net/tvCouch";
import { parse, PREFIX, reasonFor } from "./peerLink";
import { LocalListener } from "./localLink";
import { Outbox, Wire } from "../../net/wireZip";
import { KICK_REASON } from "../../net/idlePolicy";
import { peerOptions, type PeerSetup } from "./peerRelay";
import type { NetStatus } from "./transport";

/** One phone's connection, whatever carries it (a PeerJS DataConnection or the local test channel). */
export interface LinkConn {
  readonly open: boolean;
  send(data: string | Uint8Array): void;
  close(): void;
  on(event: "data", fn: (raw: unknown) => void): void;
  on(event: "close" | "error", fn: () => void): void;
  /** PeerJS only: the WebRTC connection, read for its ICE state (how far the direct link got). */
  readonly peerConnection?: RTCPeerConnection;
}

/** Hands out phone connections for one room code. */
export interface LinkListener {
  status: NetStatus;
  failReason: string;
  readonly code: string;
  close(): void;
}

/** PeerJS: takes a free room code on the public broker (a taken one: try another), as PeerHost does. */
class PeerListener implements LinkListener {
  status: NetStatus = "connecting";
  failReason = "";
  code = "";
  private peer: Peer | null = null;
  /** Relay-only on the public site (peerRelay.ts): phones and the TV never learn each other's addresses. */
  private setup: PeerSetup = {};
  constructor(private readonly onConnection: (c: LinkConn) => void) {
    peerOptions().then((setup) => { if (this.status !== "closed") { this.setup = setup; this.register(0); } },
      (error: Error) => { this.failReason = error.message; this.status = "closed"; });
  }
  private register(tries: number): void {
    this.code = makeCode(secureRandom, tries);
    const peer = new Peer(PREFIX + this.code, this.setup);
    this.peer = peer;
    peer.on("open", () => { this.status = "open"; Log.debug("net", `TV hosting as ${this.code}`); });
    peer.on("connection", (conn: DataConnection) => this.onConnection(conn as unknown as LinkConn));
    peer.on("error", (err) => {
      if (err.type === "unavailable-id" && tries < 5 && this.status !== "open") { peer.destroy(); this.register(tries + 1); return; }
      Log.warn("net", `TV host: ${err.type} ${String(err.message ?? "")}`);
      if (this.status !== "open") { this.failReason = reasonFor(err.type); this.status = "closed"; }
    });
    peer.on("disconnected", () => Log.debug("net", "TV host: broker connection dropped (joined phones play on; new ones cannot join)"));
  }
  close(): void { this.peer?.destroy(); this.status = "closed"; }
}

export class TvHost {
  private readonly listener: LinkListener;
  /** Seated phones: their connection, the seat token they joined with (to reclaim it), when last heard from. */
  private readonly conns = new Map<number, { conn: LinkConn; token: string; seen: number }>();
  /** Phones that reached the TV through the matchmaker but have not taken a seat yet (their link is opening). */
  private readonly pending = new Set<LinkConn>();
  private failedAt = 0;
  /** The world's answer to a captain's setup message (ArenaWorld: reconfigure the room, rebuild the world). */
  onSetup: (slot: number, options: Partial<RoomOptions>) => void = () => {};
  private failedIce = "";
  onJoin: (slot: number, profile: PlayerProfile) => void = () => {};
  onLeave: (slot: number) => void = () => {};
  onInput: (slot: number, inputs: NetInput[]) => void = (slot, inputs) => this.room.push(slot, inputs);
  onProfile: (slot: number, profile: PlayerProfile | undefined) => void = (slot, profile) => this.room.setProfile(slot, profile);

  sendSeat(slot: number, actual: number, options: RoomOptions, snap: Snapshot): void {
    const conn = this.conns.get(slot)?.conn;
    if (!conn?.open) return;
    this.out(conn).send(JSON.stringify({ t: "joined", code: this.code, slot: actual, level: options.level, options, pad: true } satisfies ServerMsg));
    this.out(conn).send(phoneJson(snap));
  }

  rejectSeat(slot: number, reason: string): void {
    const conn = this.conns.get(slot)?.conn;
    if (conn?.open) this.out(conn).send(JSON.stringify({ t: "error", reason } satisfies ServerMsg));
    this.free(slot, "left");
  }

  sendSnapshot(slot: number, snap: Snapshot): void {
    const conn = this.conns.get(slot)?.conn;
    if (conn?.open) this.out(conn).send(phoneJson(snap));
  }

  constructor(private readonly room: Room, local: boolean) {
    const accept = (c: LinkConn) => this.accept(c);
    this.listener = local ? new LocalListener(accept) : new PeerListener(accept);
  }

  get status(): NetStatus { return this.listener.status; }
  get code(): string { return this.listener.status === "open" ? this.listener.code : ""; }
  get failReason(): string { return this.listener.failReason; }

  /** A new round (the captain changed map or rules): every phone rebuilds its copy of the level. */
  announce(): void {
    const json = JSON.stringify({ t: "round", options: { ...this.room.options }, round: this.room.round } satisfies ServerMsg);
    for (const { conn } of this.conns.values()) if (conn.open) this.out(conn).send(json);
  }

  /** Every snapshot the TV takes goes to every phone (each shows its own slot's health and ammo). */
  broadcast(snap: Snapshot): void {
    for (const slot of this.room.takeIdleKicks()) this.kickIdle(slot);
    if (!this.conns.size) return;
    const wire = new Wire(phoneJson(snap)); // compressed once for every phone that reads it (wireZip.ts)
    for (const { conn } of this.conns.values()) if (conn.open) this.out(conn).send(wire);
  }

  /**
   * For the TV's join card while a phone connects, pseudocode:
   *   a phone is mid-connect -> "A phone is connecting (link: checking)"
   *   one gave up in the last 15 s -> why, with the same-Wi-Fi advice
   * "" when there is nothing to say. Field notes: 2026-11-29 Fire TV + iPhones never connected.
   */
  linkNote(): string {
    let ice = "";
    for (const c of this.pending) {
      const state = c.peerConnection?.iceConnectionState ?? "opening";
      if (state === "failed" || state === "closed") { this.pending.delete(c); this.failedAt = performance.now(); this.failedIce = state; Log.warn("net", `TV_PHONE_LINK_FAILED ice=${state}`); continue; }
      ice = state;
    }
    if (ice) return `A phone is connecting (link: ${ice})`;
    if (this.failedAt && performance.now() - this.failedAt < 15000) return `A phone could not connect (link ${this.failedIce}): this Wi-Fi may keep devices apart`;
    return "";
  }

  close(): void {
    for (const c of this.pending) c.close();
    this.pending.clear();
    for (const { conn } of this.conns.values()) conn.close();
    this.conns.clear();
    this.listener.close();
  }

  /**
   * A phone's messages, pseudocode:
   *   join   -> a free seat (and fewer than 4 phones)? take it, answer joined + the current snapshot; else an error
   *   in     -> its inputs into the room;  profile -> rename / operator;  start / rematch -> only the owner's count
   *   closed -> its seat goes back to a bot (or empty), and the TV's views close up
   */
  /** A phone the room removed for being idle (its seat already went back to a bot): say why, then close. */
  private kickIdle(slot: number): void {
    const held = this.conns.get(slot);
    if (!held) return;
    this.conns.delete(slot);
    this.out(held.conn).send(JSON.stringify({ t: "kicked", reason: KICK_REASON } satisfies ServerMsg));
    window.setTimeout(() => held.conn.close(), 1000);
    this.onLeave(slot);
    Log.info("net", `TV_PHONE_IDLE slot=${slot}`);
  }

  /** Each phone's ordered, possibly compressed, outgoing queue (wireZip.ts). */
  private readonly outboxes = new WeakMap<LinkConn, Outbox>();
  private out(conn: LinkConn): Outbox {
    let box = this.outboxes.get(conn);
    if (!box) this.outboxes.set(conn, (box = new Outbox(conn)));
    return box;
  }

  private accept(conn: LinkConn): void {
    const seat = { slot: -1 };
    this.pending.add(conn);
    Log.info("net", `TV_PHONE_KNOCKING ice=${conn.peerConnection?.iceConnectionState ?? "n/a"}`);
    const send = (m: ServerMsg) => this.out(conn).send(JSON.stringify(m));
    conn.on("data", (raw) => {
      const msg = parse(raw) as ClientMsg | null;
      if (!msg) return;
      this.pending.delete(conn); // it reached us: its link is open (a phone turned away must not read "connecting")
      const room = this.room, slot = seat.slot, held = slot >= 0 ? this.conns.get(slot) : undefined;
      if (held && held.conn === conn) held.seen = performance.now();
      if (msg.t === "ping") send({ t: "pong", at: msg.at });
      else if (!held || held.conn !== conn) { if (msg.t === "join" && slot < 0) this.seat(conn, seat, msg, send); }
      else if (msg.t === "in" && Array.isArray(msg.inputs)) this.onInput(slot, msg.inputs);
      else if (msg.t === "profile") this.onProfile(slot, msg.profile);
      else if (msg.t === "start") room.begin(slot);
      else if (msg.t === "rematch") room.restart(slot);
      else if (msg.t === "setup" && msg.options && typeof msg.options === "object") this.onSetup(slot, msg.options);
    });
    const gone = () => {
      this.pending.delete(conn);
      const held = seat.slot >= 0 ? this.conns.get(seat.slot) : undefined;
      if (held?.conn === conn) this.free(seat.slot, "left");
      seat.slot = -1;
    };
    conn.on("close", gone);
    conn.on("error", gone);
  }

  /**
   * A join, pseudocode:
   *   its seat token matches a held seat -> the same phone came back (reload, lock, Try again): hand it that seat,
   *                                         drop the old connection without freeing the seat
   *   else a free seat and fewer than 4 phones -> take one; else an error in words
   */
  private seat(conn: LinkConn, seat: { slot: number }, msg: Extract<ClientMsg, { t: "join" }>, send: (m: ServerMsg) => void): void {
    const room = this.room, token = typeof msg.seat === "string" ? msg.seat.slice(0, 40) : "";
    let slot = -1;
    for (const [s, held] of this.conns) if (token && held.token === token) slot = s;
    if (slot >= 0) {
      const old = this.conns.get(slot)!.conn;
      this.conns.set(slot, { conn, token, seen: performance.now() });
      old.close();
      this.onProfile(slot, msg.profile);
      Log.info("net", `TV_PHONE_BACK slot=${slot}`);
    } else {
      if (!tvHasSeat(room.present)) { send({ t: "error", reason: "The TV is full (4 players)." }); return; }
      slot = room.join(msg.profile);
      if (slot >= 0) room.markRemote(slot); // a phone: an idle seat is removed (idlePolicy.ts)
      if (slot < 0) { send({ t: "error", reason: room.match.phase === "finished" ? "This match just ended: join when the rematch starts." : "No free seat in this match." }); return; }
      this.conns.set(slot, { conn, token, seen: performance.now() });
      Log.info("net", `TV_PHONE_JOINED slot=${slot} phones=${this.conns.size}`);
    }
    seat.slot = slot; this.pending.delete(conn);
    this.out(conn).zip = msg.zip === true; // the phone's page can inflate binary messages
    send({ t: "joined", code: this.listener.code, slot, level: room.options.level, options: room.options, pad: true });
    this.out(conn).send(phoneJson({ ...room.snapshot(false), events: [] }));
    this.onJoin(slot, room.profiles[slot]);
  }

  /** A seat's phone left or went silent: the seat goes back to a bot (or empty) and the views close up. */
  private free(slot: number, why: string): void {
    const held = this.conns.get(slot);
    if (!held) return;
    this.conns.delete(slot);
    this.room.leave(slot);
    this.onLeave(slot);
    if (held.conn.open) held.conn.close();
    Log.info("net", `TV_PHONE_${why === "silent" ? "SILENT" : "LEFT"} slot=${slot} phones=${this.conns.size}`);
  }

  /**
   * Each TV frame: a phone that has said nothing for TV_SILENT_S (locked, tab killed, out of range: a vanished
   * phone does not always close its connection) frees its seat, so no ghost player waits in warm-up.
   */
  tick(): void {
    const now = performance.now();
    for (const [slot, held] of [...this.conns]) if (now - held.seen > TV_SILENT_S * 1000) this.free(slot, "silent");
  }
}

// ---------------------------------------------------------------------------
// End of tvHost.ts
// ---------------------------------------------------------------------------
