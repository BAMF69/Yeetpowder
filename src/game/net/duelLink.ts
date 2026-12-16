// ---------------------------------------------------------------------------
// duelLink.ts
// Purpose : Everything the play world needs for an online duel, in one place: the connection, client prediction
//           (src/net/predict.ts), the other player's snapshot buffer (remote.ts), and the lobby screen ("Make a
//           room" / join by code, then the code and a link to share, then "Waiting for player 2...").
// Usage   : const link = new DuelLink(shell.params); world.sim = link.predictor.sim;
//           each fixed step: const events = link.stepLocal(input, dYaw, dPitch)
//           each frame: link.flush(); for (const e of link.takeServerEvents()) ...; link.remote.sample(...)
// Notes   : Who runs the room (ADR 0004): by default the player who makes it, in their own browser tab, and the
//           other player connects to them over WebRTC (peerLink.ts) - no game server needed. ?net=server uses the
//           home duel server instead (npm run duel, ADR 0002; ?lag=ms simulates a slow link there). ?room=ABCD joins
//           at once. Your own predicted pvpHit/pvpDown are dropped: the server's are the
//           real ones. ?debug shows ping, snapshot rate and prediction corrections.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import type { BotSkill } from "../../core/yeet/bot";
import type { MatchStatus } from "../../net/roomOptions";
import { OnlineSplit } from "./onlineSplit";
import { roomInvite, roomPreferences } from "./roomPresentation";
import type { PartySession } from "./partySession";
import { shell } from "../../shell/app";
import { NO_INPUT, type TaggedEvent, type YeetInput } from "../../core/yeet/sim";
import { cleanCode, DUEL_PORT, type ClientMsg, type ServerMsg, type Snapshot } from "../../net/protocol";
import { PeerGuest, PeerHost } from "./peerLink";
import type { Transport } from "./transport";
import { Predictor } from "../../net/predict";
import { NetClient } from "./netClient";
import { KillcamRecorder } from "../../net/highlight";
import { RemoteBuffer } from "./remote";
import { requireFreshClick } from "../freshClick";
import { roomQrSvg } from "./roomQr";
import { joinStage } from "../../net/joinStatus";
import { Log } from "../../core/log";
import type { ReplayClip } from "../../net/highlight";
import type { PlayerProfile } from "../../net/profile";
import { RoomVoiceControls } from "./roomVoiceControls";
import { IdleBanner } from "./idleBanner";
import { ChatPanel } from "./chatPanel";

const CSS = `
.yd { position: fixed; inset: var(--play-top, 0px) auto auto var(--play-left, 0px); width: var(--play-width, 100%); height: var(--play-height, 100%); box-sizing: border-box; z-index: 8; /* over the touch controls (6) and HUD (7): the lobby needs taps */ display: flex; align-items: center; justify-content: center;
  pointer-events: none; font-family: system-ui, "Segoe UI", sans-serif; color: #fff; }
.yd-panel { pointer-events: auto; background: rgba(20, 24, 34, 0.92); border: 3px solid #ffd84a; border-radius: 18px;
  padding: 22px 26px; min-width: 300px; max-width: 90vw; text-align: center; }
.yd-panel h2 { margin: 0 0 12px; font-size: 26px; }
.yd-panel button { font: inherit; font-weight: 800; font-size: 18px; padding: 10px 18px; margin: 6px; border-radius: 12px;
  border: 0; background: #ffd84a; color: #1b1b1b; cursor: pointer; }
.yd-panel input { font: inherit; font-size: 22px; width: 5.5em; text-align: center; letter-spacing: 4px; text-transform: uppercase;
  padding: 8px; border-radius: 10px; border: 2px solid #fff5; background: #0008; color: #fff; }
.yd-code { font-size: 44px; font-weight: 900; letter-spacing: 8px; color: #ffd84a; margin: 6px 0; }
.yd-link { font-size: 14px; word-break: break-all; opacity: 0.9; user-select: all; }
.yd-note { font-size: 13px; opacity: 0.8; margin-top: 4px; }
.yd-err { color: #ff8a80; min-height: 1.3em; margin-top: 8px; }
/* waiting for player 2: tucked in the top right (under the kill feed's row) so you can warm up with a clear view */
.yd.corner { align-items: flex-start; justify-content: flex-end; padding: 56px 14px 0 0; box-sizing: border-box; }
/* Keep room controls below the top-left tools and off the right-hand combat cluster. */
body.yt-touch .yd.corner {
  justify-content: flex-start;
  padding: calc(14px + 76px * var(--ui-scale, 1) + env(safe-area-inset-top, 0px)) 0 0
    calc(10px + env(safe-area-inset-left, 0px));
}
.yd.corner .yd-panel { padding: 10px 14px; min-width: 0; max-width: min(320px, 46vw); text-align: left; }
.yd.corner h2 { font-size: 16px; margin: 0 0 2px; }
.yd.corner .yd-code { font-size: 28px; letter-spacing: 5px; margin: 0 0 4px; }
.yd.corner .yd-link { font-size: 12px; }
.yd.corner .yd-wait { font-size: 13px; margin-top: 6px; opacity: 0.85; }
.yd.corner .yd-err { min-height: 0; }
/* in play: the chips alone, stacked down the right edge, no panel behind them (playtest 2026-11-29) */
.yd.corner .yd-panel.yd-bare { background: none !important; border: 0 !important; box-shadow: none !important; clip-path: none !important;
  padding: 0 !important; text-align: right; filter: none !important; }
.yd.corner .yd-panel.yd-bare::before, .yd.corner .yd-panel.yd-bare::after { display: none !important; }
.yd.corner .yd-panel.yd-bare { display: grid !important; grid-template-columns: auto auto; column-gap: 12px; align-content: start; max-width: 70vw !important; }
.yd.corner .yd-bare .yd-row { flex-direction: column; align-items: flex-end; gap: 6px; grid-column: 2; grid-row: 1 / span 30; }
.yd.corner .yd-bare > :not(.yd-row) { grid-column: 1; }
.yd.corner .yd-bare .yd-row button { min-width: 7.5em; }
.yd.corner .yd-bare h2, .yd.corner .yd-bare .yd-note, .yd.corner .yd-bare > div:not(.yd-row) {
  text-shadow: 0 1px 2px #000, 0 0 6px #000; margin-top: 4px; }
.yd-row { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
.yd .yd-row button { margin: 0; }
.yd .yd-chip { font-family: var(--bz-stencil, inherit); letter-spacing: .12em; }
.yd .yd-row button.on { outline: 2px solid #ff5fae; }
.yd .yd-row button[hidden] { display: none !important; }
.yd.yd-invite { inset: 14% max(8px, env(safe-area-inset-right)) auto auto; width: auto; height: auto; z-index: 14; pointer-events: none; }
.yd .yd-invitebox { display: flex; flex-direction: column; align-items: center; gap: 4px; max-width: min(36vw, 290px); max-height: 73vh; overflow: auto; text-align: center; padding: 14px 22px; }
body .yd-qr.yd-qrbig, body.yt-touch .yd-qr.yd-qrbig { width: min(27vmin, 176px); height: auto; aspect-ratio: 1; flex: none; }
body .yd-qr.yd-qrbig svg { width: 100%; height: 100%; display: block; }
body.yt-touch .yd.corner .yd-panel.yd-bare {
  display: flex !important; flex-direction: column; align-items: flex-start;
  max-width: min(310px, calc(var(--play-width, 100vw) / 2 - 20px - env(safe-area-inset-left, 0px))) !important;
  text-align: left; pointer-events: none;
}
body.yt-touch .yd.corner .yd-bare .yd-row { flex-direction: row; align-items: center; gap: 4px; }
body.yt-touch .yd.corner .yd-bare .yd-row button { min-width: 0; min-height: 32px; margin: 0; pointer-events: auto; }
body.yt-touch .yd.corner h2 { font-size: 13px; }
body.yt-touch .yd.corner .yd-panel button { font-size: 13px !important; padding: 2px 10px !important; margin: 3px; }
.yd-qr { width: 132px; height: 132px; margin: 6px 0 2px; border-radius: 4px; overflow: hidden; }
.yd-qr svg { display: block; width: 100%; height: 100%; }
body.yt-touch .yd-qr { width: 104px; height: 104px; }
.yd-net { position: fixed; left: 50%; bottom: 8px; transform: translateX(-50%); z-index: 6; font: 12px monospace;
  background: rgba(0, 0, 0, 0.55); color: #cfd8dc; padding: 3px 8px; border-radius: 6px; pointer-events: none; }
`;

/**
 * Where the duel server is. On an https page (`npm run duel` serves https for the gyro, ADR 0003) a plain ws://
 * socket is refused, so it goes through the page's own host and port at /duel-ws (Vite passes it on); on http it is
 * the duel server's own port on the same host, as before.
 */
function duelSocketUrl(): string {
  if (location.protocol === "https:") return `wss://${location.host}/duel-ws`;
  return `ws://${location.hostname || "localhost"}:${DUEL_PORT}`;
}

/**
 * The origin to put in the room link. Opened on the PC as localhost, the link would point a phone at itself, so it
 * swaps in the PC's home-network address that `npm run duel` hands Vite (VITE_LAN_HOST), keeping the port.
 */
function shareOrigin(): string {
  const lan = import.meta.env.VITE_LAN_HOST as string | undefined;
  const local = ["localhost", "127.0.0.1", "[::1]", ""].includes(location.hostname);
  return local && lan ? `${location.protocol}//${lan}${location.port ? ":" + location.port : ""}` : location.origin;
}

export function onlineInvite(code: string): string {
  const url = new URL(location.pathname, shareOrigin());
  url.searchParams.set("online", "1");
  url.searchParams.set("room", code);
  url.searchParams.set("choose", "1");
  return url.href;
}

export class DuelLink {
  readonly predictor: Predictor;
  readonly party: PartySession | null;
  active = [false, false];
  bots: (BotSkill | null)[] = [null, null];
  match: MatchStatus | null = null;
  profiles: PlayerProfile[] = [];
  replay: ReplayClip | null = null;
  onReplay: (() => void) | null = null;
  onMatchReset: (() => void) | null = null;
  /** The world's announcer: buttons that have a line (Rematch, Next match). */
  onVoice: ((id: string) => void) | null = null;
  setReplayPlaying(playing: boolean): void {
    this.root.style.visibility = playing ? "hidden" : "visible";
    if (playing) this.voiceControls?.hide();
  }
  private owner = 0;
  private rosterStamp = "";
  private detailsOpen = false;
  private inviteOpen = false;
  /** The collapsed card's room chip, opened: the title and the match rules (playtest 2026-11-29). */
  private roomOpen = false;
  private inviteEl: HTMLElement | null = null; // on <body>: the card's clip-path would clip a fixed child
  private countdownLine: HTMLParagraphElement | null = null;
  private modeLine: HTMLDivElement | null = null;
  private readonly scoreDown = (e: KeyboardEvent) => { if (e.code === "Tab" && shell.top?.gameplay) { e.preventDefault(); this.detailsOpen = true; this.showParty(true); } };
  private readonly scoreUp = (e: KeyboardEvent) => { if (e.code === "Tab") { this.detailsOpen = false; this.showParty(true); } };
  readonly remote = new RemoteBuffer();
  readonly killcams = new KillcamRecorder();
  private killcamRound: number | undefined;
  slot = -1;
  code = "";
  present = [false, false];
  /** The connection, made when you host or join (the home server's at once with ?net=server). */
  private net: Transport | null = null;
  private readonly serverMode: boolean;
  private readonly lagMs: number;
  /** Told the player the connection dropped (once). */
  private lostShown = false;
  private serverEvents: TaggedEvent[] = [];
  private readonly root: HTMLDivElement;
  private readonly style: HTMLStyleElement;
  private readonly panel: HTMLDivElement;
  private readonly netLine: HTMLDivElement | null;
  /** "Move or you'll be removed" before the room drops an idle remote seat (idlePolicy.ts). */
  private readonly idleBanner = new IdleBanner();
  /**
   * Text chat: online rooms, never a split screen (the people are in the same room). Offline rooms show it read-only:
   * only the bots talk there (botChat.ts).
   */
  readonly chat: ChatPanel | null;
  private readonly voiceControls?: RoomVoiceControls;
  private snapTimes: number[] = [];
  private corrections: number[] = [];

  /** The respawn screen is up: tuck the room card away (never the results, which need their buttons). */
  cover(on: boolean): void { if (this.match?.phase !== "finished") this.root.style.visibility = on ? "hidden" : ""; }

  /** Rename or swap operator mid-match (the respawn screen): the room sanitises it and every roster follows. */
  sendProfile(profile: PlayerProfile): void { this.net?.send({ t: "profile", profile }); }

  constructor(params: URLSearchParams, party: PartySession | null = null) {
    window.addEventListener("keydown", this.scoreDown); window.addEventListener("keyup", this.scoreUp);
    this.party = party;
    this.chat = party && !party.split
      ? new ChatPanel(party.offline
        ? { send: () => {}, canChat: () => !!shell.top?.gameplay, readOnly: true }
        : { send: (text) => this.net?.send({ t: "chat", text }), canChat: () => this.slot >= 0 && !!shell.top?.gameplay })
      : null;
    this.predictor = new Predictor(0, party?.options, party?.inputSeq);
    this.serverMode = params.get("net") === "server";
    this.lagMs = Number(params.get("lag")) || 0;
    if (this.serverMode && !party) this.net = new NetClient(duelSocketUrl(), this.lagMs, (m) => this.onMsg(m));
    this.style = document.createElement("style");
    this.style.textContent = CSS;
    document.head.append(this.style);
    this.root = document.createElement("div");
    this.root.className = "yd";
    this.panel = document.createElement("div");
    this.panel.className = "yd-panel";
    this.root.append(this.panel);
    document.body.append(this.root);
    this.netLine = params.has("debug") ? this.addNetLine() : null;
    if (party) {
      this.net = party.transport; this.slot = party.slot; this.code = party.code;
      this.predictor.setSlot(party.slot);
      this.present = Array(party.options.capacity).fill(false);
      this.active = Array(party.options.capacity).fill(false);
      this.bots = Array(party.options.capacity).fill(null);
      if (party.transport.voice && !party.split) {
        this.voiceControls = new RoomVoiceControls(party.transport.voice, () => this.code, (slot) => this.name(slot));
      }
      party.subscribe((m) => this.onMsg(m));
      this.showParty();
      return;
    }
    const room = cleanCode(params.get("room") ?? "");
    if (room.length === 4) {
      this.showMessage("Joining room " + room + "...");
      this.whenOpen("guest", { t: "join", code: room });
    } else {
      this.showLobby();
    }
  }

  /** In a room and predicting. */
  get ready(): boolean {
    return this.slot >= 0;
  }

  /** Both players are here: the duel is on. */
  get full(): boolean {
    return this.party ? this.active.every(Boolean) : this.present.every(Boolean);
  }

  markLoaded(): void {
    if (this.party?.options.waitForHost && this.match?.launching) this.net?.send({ t: "ready" });
  }

  /** Predicts one step of your input and queues it for the server; returns the step's events to play now. */
  stepLocal(input: YeetInput, dYaw: number, dPitch: number): TaggedEvent[] {
    if (!this.ready || this.net?.status !== "open" || this.party && (this.match?.phase === "finished" || this.match?.launching || !this.active[this.slot])) return [];
    const { msg, events } = this.predictor.local(input, dYaw, dPitch);
    msg.round = this.party?.round ?? 1;
    if (this.party) this.party.queue(msg);
    else this.net?.queue(msg);
    // only your own moves: the other player's (their landing, pickups, bonks) come from the server, and hits are its call
    return events.filter((e) => e.p === this.slot && e.type !== "pvpHit" && e.type !== "pvpDown" && e.type !== "environmentDown");
  }

  suspend(): void {
    if (this.party) { this.stepLocal(NO_INPUT, 0, 0); this.net?.flush(); }
  }

  /** Sends this frame's inputs and refreshes the debug line. */
  flush(): void {
    this.voiceControls?.syncInput(this.match?.phase !== "finished");
    this.net?.flush();
    if (this.ready && this.net?.status === "closed" && !this.lostShown) {
      this.lostShown = true; // the host left, or the connection dropped: say so instead of freezing silently
      this.showMessage(this.net.failReason || "Connection lost.");
    }
    if (this.netLine) {
      const now = performance.now();
      this.snapTimes = this.snapTimes.filter((t) => now - t < 1000);
      const worst = this.corrections.length ? Math.max(...this.corrections) : 0;
      this.netLine.textContent = `room ${this.code || "-"} · slot ${this.slot + 1} · ping ${Math.round(this.net?.rtt ?? 0)} ms · ` +
        `${this.snapTimes.length} snap/s · pending ${this.predictor.pending.length} · worst correction ${worst.toFixed(3)} m`;
      this.corrections = [];
    }
  }

  /** The server's events since the last call (every player's, the authoritative hits and knockouts). */
  takeServerEvents(): TaggedEvent[] {
    const e = this.serverEvents;
    this.serverEvents = [];
    return e;
  }

  dispose(): void {
    window.removeEventListener("keydown", this.scoreDown); window.removeEventListener("keyup", this.scoreUp);
    this.voiceControls?.dispose();
    if (this.party) this.party.close(); else this.net?.close();
    this.root.remove(); this.inviteEl?.remove();
    this.netLine?.remove();
    this.idleBanner.dispose();
    this.chat?.dispose();
    this.style.remove();
  }

  get voiceChatAvailable(): boolean { return this.voiceControls?.available ?? false; }

  openVoiceChat(): void {
    shell.resumeGame();
    this.voiceControls?.show();
  }

  releaseVoice(): void { this.voiceControls?.release(); }

  // ---- messages -----------------------------------------------------------------
  private onMsg(m: ServerMsg): void {
    if (m.t === "error") {
      if (this.party) this.showParty(true);
      else this.showLobby(m.reason);
    } else if (m.t === "joined") {
      this.slot = m.slot;
      this.code = m.code;
      this.predictor.setSlot(m.slot);
      this.showWaiting();
    } else if (m.t === "snap") {
      this.onSnapshot(m);
    } else if (m.t === "chat") {
      this.chat?.receive(m);
    } else if (m.t === "chatNote") {
      this.chat?.note(m.text);
    }
  }

  private onSnapshot(s: Snapshot): void {
    if (!this.ready) return;
    const now = performance.now();
    this.snapTimes.push(now);
    this.corrections.push(this.predictor.onSnapshot(s));
    this.remote.push(now, s.state.players);
    if (s.round !== this.killcamRound) {
      this.killcams.reset();
      this.killcamRound = s.round;
    }
    this.killcams.record(s.state.time, s.state.players, s.active ?? s.present, s.events, [this.slot], s.held);
    this.serverEvents.push(...s.events);
    this.idleBanner.update(s.afk, this.slot);
    const wasFull = this.full;
    this.present = s.present;
    this.profiles = s.profiles ?? [];
    this.bots = s.bots ?? s.present.map(() => null);
    this.active = s.active ?? s.present;
    const wasFinished = this.match?.phase === "finished";
    this.match = s.match ?? null;
    if (s.replay !== undefined) this.replay = s.replay;
    if (this.match?.phase !== "finished") this.replay = null;
    this.owner = s.owner ?? 0;
    if (this.party) {
      this.showParty();
      if (!wasFinished && this.match?.phase === "finished") this.onReplay?.();
      if (wasFinished && this.match?.phase !== "finished") { this.killcams.reset(); this.onMatchReset?.(); }
      return;
    }
    if (this.full !== wasFull) {
      if (this.full) this.root.style.display = "none";
      else this.showWaiting("The other player left.");
    }
  }

  // ---- lobby screens ------------------------------------------------------------
  /**
   * Sends `msg` once the connection is up, making the connection first: you host the room in this tab, or join
   * someone else's (ADR 0004); with ?net=server both go to the home duel server.
   */
  private whenOpen(role: "host" | "guest", msg: ClientMsg): void {
    if (!this.serverMode) {
      const want = role === "host" ? PeerHost : PeerGuest;
      if (!(this.net instanceof want) || this.net.status === "closed") {
        this.net?.close();
        this.net = new want((m) => this.onMsg(m));
      }
    }
    const net = this.net!;
    const started = performance.now();
    let sent = false;
    const t = window.setInterval(() => {
      if (net !== this.net || this.ready) {
        window.clearInterval(t); // joined (or replaced by another try)
        return;
      }
      if (net.status === "closed") {
        window.clearInterval(t);
        this.showLobby(net.failReason || "Could not connect.");
        return;
      }
      if (net.status === "open" && !sent) {
        sent = true;
        net.send(msg);
      }
      if (!net.joinProgress) {
        if (sent) window.clearInterval(t); // the home server and the host answer at once
        return;
      }
      // a guest: say where the join is, and give up with advice instead of hanging (iPhone on home Wi-Fi)
      const stage = joinStage({ ...net.joinProgress(), elapsedMs: performance.now() - started });
      if (stage.failed) {
        window.clearInterval(t);
        Log.warn("net", `join gave up: ${stage.text} (${JSON.stringify(net.joinProgress())})`);
        net.close();
        this.net = null;
        this.showLobby(stage.text);
      } else {
        this.setSubline(stage.text);
      }
    }, 50);
  }

  /** The small line under a message ("Joining room ABCD..."): where the join is. */
  private setSubline(text: string): void {
    let line = this.panel.querySelector(".yd-note") as HTMLDivElement | null;
    if (!line) {
      line = document.createElement("div");
      line.className = "yd-note";
      this.panel.append(line);
    }
    if (line.textContent !== text) line.textContent = text;
  }

  private showLobby(error = ""): void {
    this.root.style.display = "flex";
    this.root.classList.remove("corner");
    this.panel.innerHTML = `<h2>Duel</h2>
      <div><button data-act="create">Host a room</button></div>
      <div class="yd-note">${this.serverMode ? "On the home duel server." : "Your game hosts it: keep this tab open and in front."}</div>
      <div style="margin-top:10px">or join: <input maxlength="4" placeholder="CODE" data-act="code"> <button data-act="join">Join</button></div>
      <div class="yd-err"></div>`;
    (this.panel.querySelector(".yd-err") as HTMLDivElement).textContent = error;
    const input = this.panel.querySelector("input") as HTMLInputElement;
    this.panel.querySelector('[data-act="create"]')!.addEventListener("click", () => {
      this.showMessage("Making a room...");
      this.whenOpen("host", { t: "create" });
    });
    const join = () => {
      const code = cleanCode(input.value);
      if (code.length !== 4) return;
      this.showMessage("Joining room " + code + "...");
      this.whenOpen("guest", { t: "join", code });
    };
    this.panel.querySelector('[data-act="join"]')!.addEventListener("click", join);
    input.addEventListener("keydown", (e) => {
      e.stopPropagation(); // typing a code must not move the player or open the pause menu
      if (e.key === "Enter") join();
    });
  }

  private showMessage(text: string): void {
    this.root.style.display = "flex";
    this.root.classList.remove("corner");
    this.panel.innerHTML = "";
    const h = document.createElement("h2");
    h.textContent = text;
    this.panel.append(h);
  }

  private showWaiting(note = ""): void {
    this.root.style.display = "flex";
    this.root.classList.add("corner");
    const link = `${shareOrigin()}${location.pathname}?play&level=duel&room=${this.code}`;
    this.panel.innerHTML = `<h2>Room</h2><div class="yd-code"></div>
      <div class="yd-qr" title="Scan to join"></div><div class="yd-link"></div>
      <div class="yd-wait">Waiting for player 2... warm up meanwhile</div><div class="yd-err"></div>`;
    (this.panel.querySelector(".yd-code") as HTMLDivElement).textContent = this.code;
    (this.panel.querySelector(".yd-link") as HTMLDivElement).textContent = link;
    const qr = this.panel.querySelector(".yd-qr") as HTMLDivElement;
    qr.innerHTML = roomQrSvg(link); // made here from our own link text, never from a message
    if (!qr.innerHTML) qr.remove();
    (this.panel.querySelector(".yd-err") as HTMLDivElement).textContent = note;
    this.root.style.pointerEvents = "none"; // you can click past it into the game while you wait
    this.panel.style.pointerEvents = "auto";
  }

  private showParty(force = false): void {
    const party = this.party;
    if (!party) return;
    const humans = this.present.filter(Boolean).length;
    const bots = this.bots.filter(Boolean).length;
    const finished = this.match?.phase === "finished";
    const mode = party.options.practice ?? { kills: "Deathmatch", lives: "Last player standing", timed: "Timed", ringout: "Ring Out · unlimited HP" }[party.options.mode];
    const modeText = party.options.practice ? "Practice room" : `${mode} · ${this.match?.phase === "waiting" ? "Waiting for players" : party.options.mode === "timed" ? Math.ceil(this.match?.remaining ?? party.options.minutes * 60) + "s left" : party.options.mode === "lives" ? party.options.lives + " lives" : "First to " + party.options.scoreLimit}`;
    const countdownText = `Next match on a new map in ${Math.ceil(this.match?.nextRoundIn ?? 0)}s`;
    if (this.modeLine) this.modeLine.textContent = modeText;
    if (this.countdownLine) this.countdownLine.textContent = countdownText;
    // Clock ticks must preserve the buttons and keyboard focus, even on a slow renderer.
    const state = JSON.stringify([humans, bots, this.bots, this.match?.phase,
      this.predictor.sim.kos, this.match?.lives, this.detailsOpen, this.inviteOpen, this.roomOpen, this.owner, this.profiles, party.display, party.displayError]);
    if (!force && state === this.rosterStamp) return;
    // an open drop-down would close under the player's finger (a knockout rebuilds this card)
    if (!force && document.activeElement?.tagName === "SELECT" && this.panel.contains(document.activeElement)) return;
    this.rosterStamp = state;
    this.root.style.display = "flex";
    if (finished) this.root.dataset.padMenu = "results";
    else delete this.root.dataset.padMenu;
    this.root.classList.toggle("corner", !finished);
    this.panel.classList.toggle("yd-bare", !finished);
    // Room controls stay usable after focus loss opens the shell's pause overlay (z-index 10).
    this.root.style.zIndex = finished ? "50" : "12";
    this.panel.replaceChildren(); this.inviteEl?.remove(); this.inviteEl = null;
    this.countdownLine = null;
    // In play the card is one row: the room chip, Players and Invite; each opens its own details (playtest
    // 2026-11-29: the full card covered the phone's controls). The end screen shows everything.
    const row = document.createElement("div"); row.className = "yd-row";
    if (!finished) {
      const chip = document.createElement("button"); chip.className = "yd-chip" + (this.roomOpen ? " on" : "");
      chip.textContent = party.offline ? "Offline" : this.code;
      chip.onclick = () => { this.roomOpen = !this.roomOpen; this.showParty(true); };
      row.append(chip);
      this.panel.append(row);
    }
    this.modeLine = null;
    if (finished || this.roomOpen) {
      const title = document.createElement("h2");
      title.textContent = finished ? "Match complete" : `${party.offline ? "Offline" : "Room " + this.code} · ${humans} player${humans === 1 ? "" : "s"} + ${bots} bots`;
      this.panel.append(title);
      const note = document.createElement("div"); note.className = "yd-note"; this.modeLine = note;
      note.textContent = modeText;
      this.panel.append(note);
    }
    if (finished) {
      const result = document.createElement("p");
      result.textContent = this.match!.winners.length === 1 ? `Winner: ${this.name(this.match!.winners[0])}` : "Draw";
      this.panel.append(result);
      if (this.match?.nextRoundIn !== undefined) { const countdown = document.createElement("p"); this.countdownLine = countdown; countdown.textContent = countdownText; this.panel.append(countdown); }
    }
    const button = (label: string, action: () => void, inRow = false) => {
      const b = document.createElement("button"); b.textContent = label; b.onclick = action; (inRow ? row : this.panel).append(b);
      return b;
    };
    if (!finished && this.roomOpen && !party.offline) button("Local split-screen", () => {
      party.split = new OnlineSplit(party);
      party.reloadWorld(true);
    });
    if (!finished && this.roomOpen && !party.offline) {
      this.panel.append(roomPreferences(party));
      button("Use this as shared screen", () => {
        party.split ??= new OnlineSplit(party);
        if (party.display === "device") party.setDisplay("both");
        party.useSharedOutput(true);
      });
      button("Open shared screen in a new window", () => { window.open(roomInvite(this.code, party.lan, "display"), "_blank", "noopener"); });
      if (this.owner === this.slot && this.match?.phase === "waiting") button("Start match", () => this.net?.send({ t: "start" }));
    }
    if (finished && this.replay) button("Yeet of the match", () => { shell.resumeGame(); this.onReplay?.(); });
    if (finished && party.options.visibility === "public") button("Next match · new map", () => { this.onVoice?.("new_map"); this.net?.send({ t: "next" }); shell.resumeGame(); });
    if (!finished) button("Players", () => { this.detailsOpen = !this.detailsOpen; this.showParty(true); }, true).classList.toggle("on", this.detailsOpen);
    if (this.detailsOpen || finished) {
      this.predictor.sim.players.forEach((_, slot) => {
        if (!this.present[slot] && !this.bots[slot]) return;
        const row = document.createElement("div");
        row.textContent = `${this.name(slot)}${slot === this.slot ? " (you)" : ""} · ${this.predictor.sim.kos[slot]} KOs${party.options.mode === "lives" ? " · " + this.match?.lives[slot] + " lives" : ""}`;
        this.panel.append(row);
      });
    }
    if (!party.offline && !finished) {
      const url = new URL(roomInvite(this.code, party.lan));
      button("Invite", () => {
        this.inviteOpen = !this.inviteOpen; this.showParty(true);
        void navigator.clipboard?.writeText(url.href).catch(() => {});
      }, true);
      // Invite opens its own centred panel: inside the corner card the QR fell off the bottom of a phone screen
      // (iPhone playtest 2026-11-29)
      if (this.inviteOpen) {
        const veil = document.createElement("div"); veil.className = "yd-invite";
        const box = document.createElement("div"); box.className = "yd-panel yd-invitebox";
        const head = document.createElement("h2"); head.textContent = "Scan to join";
        const code = document.createElement("div"); code.className = "yd-code"; code.textContent = this.code;
        const qr = document.createElement("div"); qr.className = "yd-qr yd-qrbig"; qr.innerHTML = roomQrSvg(url.href); // our own link text
        const link = document.createElement("div"); link.className = "yd-link"; link.textContent = url.href;
        const done = document.createElement("button"); done.textContent = "Done";
        done.onclick = () => { this.inviteOpen = false; this.showParty(true); };
        box.append(head, qr, code, link, done); veil.append(box); veil.classList.add("yd"); document.body.append(veil); this.inviteEl = veil;
        veil.onclick = (e) => { if (e.target === veil) done.click(); };
        const controller = document.createElement("a");
        controller.href = roomInvite(this.code, party.lan, "controller"); controller.textContent = "Join as phone controller";
        box.append(head, qr, code, link, controller, done); veil.append(box); veil.classList.add("yd"); document.body.append(veil); this.inviteEl = veil;
      }
    }
    if (this.voiceControls) {
      (finished ? this.panel : row).append(this.voiceControls.button);
      this.voiceControls.render();
    }
    if (finished && this.slot === this.owner) button("Rematch", () => { this.onVoice?.("rematch"); this.net?.send({ t: "rematch" }); shell.resumeGame(); });
    if (finished) requireFreshClick(button("Back to menu", () => shell.quitToTitle()));
    if (finished && document.pointerLockElement) void document.exitPointerLock();
  }

  name(slot: number): string {
    if (this.profiles[slot]) return this.profiles[slot].name;
    const skill = this.bots[slot];
    return skill ? `${skill === "easy" ? "Easy" : "Medium"} bot ${slot + 1}` : `Player ${slot + 1}`;
  }

  private addNetLine(): HTMLDivElement {
    const d = document.createElement("div");
    d.className = "yd-net";
    document.body.append(d);
    return d;
  }
}
