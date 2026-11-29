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
import { makeCode, type ClientMsg, type ServerMsg, type Snapshot } from "../../net/protocol";
import type { Room } from "../../net/room";
import { tvHasSeat } from "../../net/tvCouch";
import { parse, PREFIX, reasonFor } from "./peerLink";
import { LocalListener } from "./localLink";
import type { NetStatus } from "./transport";

/** One phone's connection, whatever carries it (a PeerJS DataConnection or the local test channel). */
export interface LinkConn {
  readonly open: boolean;
  send(data: string): void;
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
  constructor(private readonly onConnection: (c: LinkConn) => void) { this.register(0); }
  private register(tries: number): void {
    this.code = makeCode(Math.random);
    const peer = new Peer(PREFIX + this.code);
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
  private readonly conns = new Map<number, LinkConn>();
  /** Phones that reached the TV through the matchmaker but have not taken a seat yet (their link is opening). */
  private readonly pending = new Set<LinkConn>();
  private failedAt = 0;
  private failedIce = "";

  constructor(private readonly room: Room, local: boolean) {
    const accept = (c: LinkConn) => this.accept(c);
    this.listener = local ? new LocalListener(accept) : new PeerListener(accept);
  }

  get status(): NetStatus { return this.listener.status; }
  get code(): string { return this.listener.status === "open" ? this.listener.code : ""; }
  get failReason(): string { return this.listener.failReason; }

  /** Every snapshot the TV takes goes to every phone (each shows its own slot's health and ammo). */
  broadcast(snap: Snapshot): void {
    if (!this.conns.size) return;
    const json = JSON.stringify(snap);
    for (const c of this.conns.values()) if (c.open) c.send(json);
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
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.listener.close();
  }

  /**
   * A phone's messages, pseudocode:
   *   join   -> a free seat (and fewer than 4 phones)? take it, answer joined + the current snapshot; else an error
   *   in     -> its inputs into the room;  profile -> rename / operator;  start / rematch -> only the owner's count
   *   closed -> its seat goes back to a bot (or empty), and the TV's views close up
   */
  private accept(conn: LinkConn): void {
    let slot = -1;
    this.pending.add(conn);
    Log.info("net", `TV_PHONE_KNOCKING ice=${conn.peerConnection?.iceConnectionState ?? "n/a"}`);
    const send = (m: ServerMsg) => conn.send(JSON.stringify(m));
    conn.on("data", (raw) => {
      const msg = parse(raw) as ClientMsg | null;
      if (!msg) return;
      const room = this.room;
      if (msg.t === "ping") send({ t: "pong", at: msg.at });
      else if (msg.t === "in" && slot >= 0 && Array.isArray(msg.inputs)) room.push(slot, msg.inputs);
      else if (msg.t === "profile" && slot >= 0) room.setProfile(slot, msg.profile);
      else if (msg.t === "start" && slot >= 0) room.begin(slot);
      else if (msg.t === "rematch" && slot >= 0) room.restart(slot);
      else if (msg.t === "join" && slot < 0) {
        if (!tvHasSeat(room.present)) { send({ t: "error", reason: "The TV is full (4 players)." }); return; }
        slot = room.join(msg.profile);
        if (slot < 0) { send({ t: "error", reason: room.match.phase === "finished" ? "This match just ended: join when the rematch starts." : "No free seat in this match." }); return; }
        this.conns.set(slot, conn); this.pending.delete(conn);
        send({ t: "joined", code: this.listener.code, slot, level: room.options.level, options: room.options });
        send({ ...room.snapshot(false), events: [] });
        Log.info("net", `TV_PHONE_JOINED slot=${slot} phones=${this.conns.size}`);
      }
    });
    const gone = () => {
      this.pending.delete(conn);
      if (slot < 0) return;
      this.room.leave(slot);
      this.conns.delete(slot);
      Log.info("net", `TV_PHONE_LEFT slot=${slot} phones=${this.conns.size}`);
      slot = -1;
    };
    conn.on("close", gone);
    conn.on("error", gone);
  }
}

// ---------------------------------------------------------------------------
// End of tvHost.ts
// ---------------------------------------------------------------------------
