// Connect before constructing the world: the authoritative room chooses the map, capacity and mode.
import { NetClient } from "./netClient";
import { PeerGuest, PeerHost } from "./peerLink";
import type { Transport } from "./transport";
import { DUEL_PORT, SNAP_EVERY, type ClientMsg, type NetInput, type ServerMsg, type Snapshot } from "../../net/protocol";
import { Room } from "../../net/room";
import { quickOptions, type RoomOptions } from "../../net/roomOptions";
import { TUNING } from "../../core/yeet/tuning";
import { shell } from "../../shell/app";
import { trackLocalWeaponKos } from "../weaponKos";
import { localProfile } from "../playerProfile";
import { Log } from "../../core/log";
import type { OnlineSplit } from "./onlineSplit";
import { seatDisplay, type SeatDisplay, type SeatInput } from "../../net/roomSeats";
import type { PlayerProfile } from "../../net/profile";

export class PartySession {
  round = 1;
  inputSeq = 0;
  split: OnlineSplit | null = null;
  auxiliary = false;
  input: SeatInput = "auto";
  sharedOutput = false;
  lan = false;
  displayError = "";
  /** Chosen in "Show my view on" but not applied yet. */
  pendingDisplay: SeatDisplay | null = null;
  queue(input: NetInput): void {
    this.inputSeq = Math.max(this.inputSeq, input.seq);
    this.transport.queue(input);
  }
  useSharedOutput(shared: boolean): void {
    if (this.sharedOutput === shared) return;
    this.sharedOutput = shared;
    this.reloadWorld(true);
  }
  initialDisplay: SeatDisplay = "device";
  get display(): SeatDisplay { return this.latest?.displays?.[this.slot] ?? this.initialDisplay; }
  addOfflineSeat(profile: PlayerProfile): PartySession | null {
    return this.transport instanceof LocalParty ? this.transport.addSeat(profile) : null;
  }
  setDisplay(display: SeatDisplay): void {
    if (this.watching) return;
    this.displayError = "";
    this.transport.send({ t: "display", display });
  }
  /** Opened by the landing page's warm start: the spectator world shows the join screen (respawnScreen.ts). */
  dropIn = false;
  get waitingForSeat(): boolean { return this.claiming !== null; }
  private keepForReload = false;
  private reloadRound = 1;
  latest: Snapshot | null = null;
  private listener: ((message: ServerMsg) => void) | null = null;
  /** A claim is on its way (the drop-in's SPAWN): the answer is "joined" with a seat, or "error". */
  private claiming: ((ok: boolean, reason: string) => void) | null = null;
  constructor(readonly transport: Transport, public slot: number, readonly code: string,
    public options: RoomOptions, readonly offline = false) {}
  /** Watching without a seat (slot -1): the landing page's drop-in, or Spectate a Room. */
  get watching(): boolean { return this.slot < 0; }
  /**
   * A watcher takes a seat in the room it watches. On "joined" the session reloads the world as a player (YeetWorld,
   * the same hand-over as a new round); `done(false, reason)` when the room refuses (full).
   */
  claim(profile: PlayerProfile, done: (ok: boolean, reason: string) => void, wait = false): void {
    if (!this.watching || this.claiming) return;
    this.claiming = done;
    this.transport.send({ t: "claim", profile, wait });
    Log.info("net", `CLAIM_SENT ${this.code}`);
  }
  updateClaimProfile(profile: PlayerProfile): void {
    if (this.claiming) this.transport.send({ t: "claim", profile, wait: true });
  }

  cancelClaim(): void {
    if (!this.claiming) return;
    this.transport.send({ t: "cancelClaim" });
    this.claiming = null;
  }

  /** Rebuilds the world for this session; inPlace swaps it without a loading screen (same match, new layout). */
  reloadWorld(inPlace = false): void {
    if (this.split) this.transport.voice?.disable();
    this.keepForReload = true;
    this.listener = null;
    prepareParty(this);
    shell.worldOption = this.options.level;
    if (inPlace) shell.swapGame("main");
    else shell.startGame("main");
  }

  receive(message: ServerMsg): void {
    if (this.split && message.t === "joined" && message.slot < 0) { this.slot = -1; return; }
    if ((message.t === "joined" && this.watching && message.slot >= 0) || (this.claiming && message.t === "error")) {
      const done = this.claiming;
      this.claiming = null;
      if (message.t === "error" || message.slot < 0) { done?.(false, message.t === "error" ? message.reason : "No seat"); return; }
      this.slot = message.slot;
      this.initialDisplay = seatDisplay(message.display);
      Log.info("net", `CLAIMED ${this.code} slot=${this.slot}`);
      done?.(true, "");
      if (this.listener && !this.auxiliary && !this.split) this.reloadWorld(true);
      return;
    }
    if (message.t === "round") {
      if (message.round <= this.reloadRound) return;
      this.reloadRound = message.round;
      this.round = message.round;
      this.options = { ...message.options }; this.latest = null;
      if (this.listener && !this.auxiliary) this.reloadWorld();
      return;
    }
    if (message.t === "error") this.displayError = message.reason;
    if (message.t === "snap") {
      this.round = message.round ?? this.round;
      this.latest = message.match?.phase === "finished" ? { ...message, replay: message.replay === undefined ? this.latest?.replay : message.replay } : message;
    }
    this.listener?.(message);
  }
  subscribe(listener: (message: ServerMsg) => void): void {
    this.listener = listener;
    if (this.latest) listener({ ...this.latest, events: [] });
  }
  close(): void { this.listener = null; if (this.keepForReload) { this.keepForReload = false; return; } this.split?.close(); this.split = null; this.transport.close(); }
}

let prepared: PartySession | null = null;
export function peekParty(): PartySession | null { return prepared; }
export function prepareParty(session: PartySession): void { if (prepared !== session) prepared?.close(); prepared = session; }
export function takeParty(): PartySession | null { const result = prepared; prepared = null; return result; }

/** Same authoritative Room locally when Quick Play cannot reach matchmaking. It still has eight combatants. */
class LocalParty implements Transport {
  status = "open" as const;
  rtt = 0;
  failReason = "";
  readonly room: Room;
  private readonly timer: number;
  private last = performance.now();
  private accumulator = 0;
  private announcedRound = 1;
  private readonly guests = new Set<PartySession>();
  onMessage: (message: ServerMsg) => void = () => {};
  slot: number;
  constructor(options = quickOptions(), spectate = false) {
    this.room = new Room("LOCAL", options);
    trackLocalWeaponKos(this.room, shell.store);
    this.slot = spectate ? -1 : this.room.join(localProfile());
    this.timer = window.setInterval(() => {
      const now = performance.now();
      this.accumulator = Math.min(0.25, this.accumulator + (now - this.last) / 1000); this.last = now;
      while (this.accumulator >= TUNING.step) {
        this.accumulator -= TUNING.step;
        this.room.step();
        for (const line of this.room.takeChat()) this.broadcast(line); // bots' banter (read-only offline)
        if (this.room.round !== this.announcedRound) { this.announcedRound = this.room.round; this.broadcast({ t: "round", options: { ...this.room.options }, round: this.room.round }); }
        if (this.room.tick % SNAP_EVERY === 0) this.broadcast(this.room.snapshot());
      }
    }, 8);
  }
  private broadcast(message: ServerMsg): void {
    this.onMessage(message);
    for (const guest of this.guests) guest.receive(message);
  }

  addSeat(profile: PlayerProfile): PartySession | null {
    const slot = this.room.join(profile, true, "shared");
    if (slot < 0) return null;
    const guest: PartySession = new PartySession({
      status: "open", rtt: 0, failReason: "",
      send: (msg) => {
        if (msg.t === "profile") this.room.setProfile(slot, msg.profile);
        if (msg.t === "display") this.room.setDisplay(slot, msg.display);
      },
      queue: (input) => this.room.push(slot, [input]),
      flush: () => {},
      close: () => { if (this.guests.delete(guest)) this.room.leave(slot); },
    }, slot, this.room.code, this.room.options, true);
    guest.receive(this.room.snapshot(false));
    this.guests.add(guest);
    return guest;
  }

  send(msg: ClientMsg): void {
    if (msg.t === "rematch") this.room.restart(this.slot);
    if (msg.t === "next") this.room.nextRound(this.slot);
    if (msg.t === "display") this.room.setDisplay(this.slot, msg.display);
    if (msg.t === "start") this.room.start(this.slot);
    if (msg.t === "profile") this.room.setProfile(this.slot, msg.profile);
    if (msg.t === "releaseSeat" && this.slot >= 0) {
      this.room.leave(this.slot);
      this.slot = -1;
      this.onMessage({ t: "joined", code: "LOCAL", slot: -1, level: this.room.options.level, options: this.room.options });
    }
    if (msg.t === "cancelClaim") this.room.cancelJoin(this);
    if (msg.t === "claim" && this.slot < 0) {
      if (msg.wait) {
        this.room.queueJoin(this, msg.profile, slot => {
          this.slot = slot;
          this.onMessage({ t: "joined", code: "LOCAL", slot, level: this.room.options.level, options: { ...this.room.options } });
        });
        return;
      }
      this.slot = this.room.join(msg.profile ?? localProfile());
      this.onMessage(this.slot < 0 ? { t: "error", reason: "That room is full." }
        : { t: "joined", code: "LOCAL", slot: this.slot, level: this.room.options.level, options: { ...this.room.options } });
    }
  }
  queue(input: NetInput): void { if (this.slot >= 0) this.room.push(this.slot, [input]); }
  flush(): void {}
  close(): void { window.clearInterval(this.timer); }
}

export function localParty(options = quickOptions(), spectate = false): PartySession {
  const transport = new LocalParty(options, spectate);
  const session = new PartySession(transport, transport.slot, "LOCAL", transport.room.options, true);
  transport.onMessage = (m) => session.receive(m);
  session.receive(transport.room.snapshot(false));
  return session;
}

/**
 * The LAN match server (`npm run duel`) only exists beside the dev server. A static production build (OpenGame,
 * itch.io) has none, and its ws:// fallback is blocked there, so it skips straight to the browser-hosted room.
 */
const MATCH_SERVER = import.meta.env.DEV;

export function partySocketUrl(): string {
  return location.protocol === "https:" ? `wss://${location.host}/duel-ws` : `ws://${location.hostname || "localhost"}:${DUEL_PORT}`;
}

class RoomResponseError extends Error {}

/**
 * The code was a shared screen's controller code: this device should be its controller (launch.ts). Playing there as
 * a full client showed the view twice and stayed on the old map after a match (playtest 2026-12-08).
 */
export class ControllerCodeError extends Error {
  constructor(readonly code: string) { super("That code is a shared screen: joining as its controller."); }
}

function connect(factory: (receive: (message: ServerMsg) => void) => Transport,
  request: ClientMsg, signal: AbortSignal, timeoutMs: number): Promise<PartySession> {
  return new Promise((resolve, reject) => {
    let session: PartySession | null = null;
    let done = false, sent = false;
    const transport = factory((message) => {
      if (session) { session.receive(message); return; }
      if (done) return;
      if (message.t === "error") { fail(message.reason, true); return; }
      if (message.t !== "joined") return;
      if (message.pad) {
        done = true; window.clearInterval(timer); signal.removeEventListener("abort", aborted);
        transport.close(); reject(new ControllerCodeError(message.code));
        return;
      }
      if (!message.options) return;
      const options = message.options;
      done = true; window.clearInterval(timer); signal.removeEventListener("abort", aborted);
      session = new PartySession(transport, message.slot, message.code, options);
      session.initialDisplay = seatDisplay(message.display);
      if (message.display === "device" && "display" in request && request.display && request.display !== "device") {
        session.displayError = "All four shared views are in use. You can play on this device.";
      }
      resolve(session);
    });
    const fail = (reason: string, response = false) => {
      if (done) return;
      done = true; window.clearInterval(timer); signal.removeEventListener("abort", aborted);
      transport.close(); reject(response ? new RoomResponseError(reason) : new Error(reason));
    };
    const aborted = () => fail("Cancelled");
    let started = performance.now();
    const timer = window.setInterval(() => {
      if (signal.aborted) { aborted(); return; }
      if (transport.status === "closed") { fail(transport.failReason || "Connection closed"); return; }
      if (!sent && transport.status === "open") { sent = true; transport.send(request); }
      // the human check can wait on a click for up to 90 s and fails with its own message: the room's clock starts after it
      if (transport.settingUp?.()) started = performance.now();
      if (performance.now() - started > timeoutMs) {
        const peerJoin = transport.joinProgress?.();
        fail(peerJoin && sent
          ? "The direct connection timed out. Keep the host’s game open and try again. If the tablet is hosting, try hosting from the PC."
          : sent ? "The room server did not respond in time." : "Online matchmaking is unavailable.");
      }
    }, 30);
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
  });
}

/** The room this browser hosts for PLAY when no match server answers: Quick Play's own rules, joined by code or QR. */
export function quickHostRequest(profile?: PlayerProfile, spectate = false): ClientMsg {
  return { t: "create", options: quickOptions(), ...(profile ? { profile } : {}), ...(spectate ? { spectate } : {}) };
}

/**
 * Watch a Quick Play match without a seat (the landing page's warm start, warmStart.ts): the match server's Quick
 * Play when one answers, else a Quick Play room this browser hosts and watches (friends can still join it by code),
 * else an offline one. claim() seats you later.
 */
export async function watchQuick(signal: AbortSignal, offline = false, lan = false): Promise<PartySession> {
  if (offline) return localParty(quickOptions(), true);
  try {
    if (!MATCH_SERVER && !lan) throw new Error("no match server in this build");
    return await connect((receive) => new NetClient(partySocketUrl(), 0, receive), { t: "quick", spectate: true }, signal, 5000);
  } catch (error) {
    if (signal.aborted) throw error;
    try {
      return await connect((receive) => new PeerHost(receive), quickHostRequest(localProfile(), true), signal, 12000);
    } catch (hostError) {
      if (signal.aborted) throw hostError;
      Log.warn("net", `WATCH_HOST_FAILED ${hostError instanceof Error ? hostError.message : String(hostError)}: offline room`);
      return localParty(quickOptions(), true);
    }
  }
}

/** This PC or a home-network address: a page served from one may have a match server beside it. */
const privateHost = (host: string): boolean => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/.test(host);

async function connectLan(request: ClientMsg, signal: AbortSignal): Promise<PartySession> {
  const session = await connect((receive) => new NetClient(partySocketUrl(), 0, receive), request, signal, 5000);
  session.lan = true;
  return session;
}

/**
 * Players are never asked "online or LAN": online is tried first, and a page served from the home network falls
 * back to the match server there when online is unavailable. `lan` is only set by an old ?lan=1 link.
 */
export async function connectParty(request: ClientMsg, signal: AbortSignal, offline = false, lan = false): Promise<PartySession> {
  if (request.t === "create" || request.t === "quick" || request.t === "join") request = { ...request, profile: request.profile ?? localProfile() };
  if (lan) return connectLan(request, signal);
  if (offline && request.t === "quick") return localParty();
  try {
    return await connectOnline(request, signal);
  } catch (error) {
    // the dev server's match server was already tried first (MATCH_SERVER); a built page has not tried it yet
    if (signal.aborted || MATCH_SERVER || error instanceof ControllerCodeError || !privateHost(location.hostname)) throw error;
    return connectLan(request, signal).catch(() => { throw error; });
  }
}

async function connectOnline(request: ClientMsg, signal: AbortSignal): Promise<PartySession> {
  try {
    if (!MATCH_SERVER) throw new Error("no match server in this build");
    return await connect((receive) => new NetClient(partySocketUrl(), 0, receive), request, signal,
      request.t === "quick" ? 5000 : 15000);
  } catch (error) {
    if (signal.aborted) throw error;
    // No match server (a static build, e.g. GitHub Pages): PLAY still goes online. This browser hosts a Quick Play
    // room (eight seats, bots fill, maps rotate) that friends join by its code or QR; offline only if that fails too.
    // Tablet playtest 2026-11-28: "it should be online and have a join code and qr".
    if (request.t === "quick") {
      try {
        return await connect((receive) => new PeerHost(receive), quickHostRequest(request.profile), signal, 12000);
      } catch (hostError) {
        if (signal.aborted) throw hostError;
        Log.warn("net", `QUICK_HOST_FAILED ${hostError instanceof Error ? hostError.message : String(hostError)}: offline room`);
        throw hostError;
      }
    }
    if (error instanceof RoomResponseError && !(request.t === "join" && error.message.startsWith("No room"))) throw error;
    // Invite-only rooms also retain the existing browser-hosted connection when no room server is available.
    if (request.t === "create" && request.options?.visibility !== "public")
      return connect((receive) => new PeerHost(receive), request, signal, 12000);
    if (request.t === "join") return connect((receive) => new PeerGuest(receive), request, signal, 30000);
    if (request.t === "create" && request.options?.visibility === "public") {
      throw new Error("Open rooms need the online room server, which is unavailable. Choose Code to invite players directly.");
    }
    throw error;
  }
}
