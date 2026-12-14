// ---------------------------------------------------------------------------
// netClient.ts
// Purpose : The browser end of the duel connection (ADR 0002): a WebSocket to the duel server on the page's host,
//           inputs sent once per frame in a batch, a ping each second for the round-trip time, and an optional
//           simulated lag for testing (?lag=ms adds that delay each way).
// Usage   : const net = new NetClient(url, lagMs, (msg) => ...); net.send({ t: "create" }); net.queue(input);
//           each frame: net.flush();   net.rtt is the last ping time (ms); net.close() when leaving
// Notes   : WebSockets are reliable and ordered, so inputs are sent once (no resends). Messages that are not valid
//           JSON are ignored. DEBUG: ?debug logs the connection on the "net" channel.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { Peer } from "peerjs";
import { validVoiceRoster } from "../../net/voiceProtocol";
import { relayPeerOptions, validVoiceRelay, type VoiceRelay } from "../../net/voiceRelay";
import { RoomVoice } from "./roomVoice";
import { Log } from "../../core/log";
import type { ClientMsg, NetInput, ServerMsg } from "../../net/protocol";
import type { NetStatus, Transport } from "./transport";

export type { NetStatus } from "./transport";

/** The home duel server (npm run duel, ADR 0002) over a WebSocket; ?net=server picks it (ADR 0004). */
export class NetClient implements Transport {
  status: NetStatus = "connecting";
  failReason = "";
  /** Last measured round trip (ms), simulated lag included. */
  rtt = 0;
  private voiceId = "";
  /** Voice is relay-only: without a relay from the server there is no voice (fails closed, voiceRelay.ts). */
  private voiceRelay: VoiceRelay | null = null;
  readonly voice = new RoomVoice(() => new Peer(this.voiceId, relayPeerOptions(this.requireRelay())), (enabled) => this.send({ t: "voiceOptIn", enabled }));
  private readonly ws: WebSocket;
  private outbox: NetInput[] = [];
  private readonly pinger: number;
  private readonly onPageHide = () => this.close();

  constructor(url: string, private readonly lagMs: number, private readonly onMsg: (m: ServerMsg) => void) {
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.status = "open";
      Log.debug("net", `connected to ${url}`);
    };
    this.ws.onclose = () => {
      this.voice.setAvailable(false);
      this.status = "closed";
      this.failReason ||= 'Could not reach the duel server. Start it with "npm run duel" on the PC.';
      Log.debug("net", "connection closed");
    };
    this.ws.onerror = () => Log.warn("net", `could not reach the duel server at ${url} (is "npm run duel" running?)`);
    this.ws.onmessage = (e) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(e.data)) as ServerMsg;
      } catch {
        return;
      }
      if (msg.t === "pong") {
        this.later(() => (this.rtt = performance.now() - msg.at));
        return;
      }
      this.later(() => {
        if (this.status !== "open") return;
        if (msg.t === "voiceRoster") {
          if (validVoiceRoster(msg.members)) this.voice.setRoster(msg.members);
          return;
        }
        if (msg.t === "kicked") {
          this.failReason = msg.reason; // the server closes the socket next; onclose keeps this reason
          return;
        }
        if (msg.t === "voiceRelay") {
          if (!this.voiceId || !validVoiceRelay(msg.relay)) return;
          this.voiceRelay = msg.relay;
          this.voice.setAvailable(true);
          return;
        }
        if (msg.t === "joined") {
          const next = msg.slot >= 0 && typeof msg.voiceId === "string" ? msg.voiceId : "";
          // a new seat waits for its own relay credentials ("voiceRelay"); none arriving means no voice
          if (this.voiceId !== next) {
            this.voice.setAvailable(false);
            this.voiceRelay = null;
          }
          this.voiceId = next;
        }
        this.onMsg(msg);
      });
    };
    this.pinger = window.setInterval(() => this.send({ t: "ping", at: performance.now() }), 1000);
    window.addEventListener("pagehide", this.onPageHide);
  }

  /** Fails closed: voice is only offered once a relay arrived, so a missing one here is a bug, not a fallback. */
  private requireRelay(): VoiceRelay {
    if (!this.voiceRelay) throw new Error("voice without a relay");
    return this.voiceRelay;
  }

  /** Runs fn now, or after the simulated lag. */
  private later(fn: () => void): void {
    if (this.lagMs > 0) window.setTimeout(fn, this.lagMs);
    else fn();
  }

  send(msg: ClientMsg): void {
    if (msg.t === "releaseSeat") this.voice.setAvailable(false);
    const data = JSON.stringify(msg);
    this.later(() => {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(data);
    });
  }

  /** Queues one step's input; flush() sends the batch. */
  queue(input: NetInput): void {
    this.outbox.push(input);
  }

  flush(): void {
    if (!this.outbox.length || this.status !== "open") return;
    this.send({ t: "in", inputs: this.outbox });
    this.outbox = [];
  }

  close(): void {
    this.voice.close();
    this.status = "closed";
    window.clearInterval(this.pinger);
    window.removeEventListener("pagehide", this.onPageHide);
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: "leave" }));
    this.ws.close();
  }
}
