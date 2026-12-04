// ---------------------------------------------------------------------------
// localLink.ts
// Purpose : A stand-in for the PeerJS connection between pages of the SAME browser (a BroadcastChannel), so the TV
//           couch can be tested with no internet: the TV page and each phone page are tabs of one browser.
// Usage   : add ?local-link to the TV page; its QR link carries it to the phone pages (tvCouch.ts padLink).
//           TV:    new LocalListener(onConnection)  (tvHost.ts picks it)
//           phone: new LocalGuest(onMsg)            (a Transport, like PeerGuest)
// Notes   : DEBUG and test only: real phones are separate devices and use PeerJS (peerLink.ts, ADR 0004). Messages
//           are { room, from, to, k, d }; k is hello (guest knocks), welcome (TV accepts), data or bye. A guest whose
//           hello gets no welcome in 2 s hears "No room with that code", as PeerGuest does.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import { Log } from "../../core/log";
import { makeCode, secureRandom, type ClientMsg, type NetInput, type ServerMsg } from "../../net/protocol";
import type { NetStatus, Transport } from "./transport";
import type { LinkConn, LinkListener } from "./tvHost";

const CHANNEL = "yeetpowder-local-link-v1";
const NO_HOST_MS = 2000;
interface Packet { room: string; from: string; to: string; k: "hello" | "welcome" | "data" | "bye"; d?: string }
const newId = () => Math.random().toString(36).slice(2, 10);

/** The TV's side: one channel, one LinkConn per guest that says hello to this room's code. */
export class LocalListener implements LinkListener {
  status: NetStatus = "open";
  failReason = "";
  readonly code = makeCode(secureRandom);
  private readonly ch = new BroadcastChannel(CHANNEL);
  private readonly conns = new Map<string, LocalConn>();

  constructor(private readonly onConnection: (c: LinkConn) => void) {
    this.ch.onmessage = (e: MessageEvent<Packet>) => {
      const m = e.data;
      if (!m || m.room !== this.code || m.to !== "tv") return;
      if (m.k === "hello" && !this.conns.has(m.from)) {
        const conn = new LocalConn(this.ch, this.code, "tv", m.from, () => this.conns.delete(m.from));
        this.conns.set(m.from, conn);
        this.ch.postMessage({ room: this.code, from: "tv", to: m.from, k: "welcome" } satisfies Packet);
        Log.debug("net", `local link: guest ${m.from} joined ${this.code}`);
        this.onConnection(conn);
      } else this.conns.get(m.from)?.receive(m);
    };
  }

  close(): void {
    for (const c of [...this.conns.values()]) c.close();
    this.ch.close();
    this.status = "closed";
  }
}

/** One end of a local connection (the same shape tvHost.ts uses for a PeerJS DataConnection). */
class LocalConn implements LinkConn {
  open = true;
  private onData: ((raw: unknown) => void)[] = [];
  private onClose: (() => void)[] = [];
  constructor(private readonly ch: BroadcastChannel, private readonly room: string, private readonly me: string,
    private readonly peer: string, private readonly gone: () => void) {}
  send(data: string): void {
    if (this.open) this.ch.postMessage({ room: this.room, from: this.me, to: this.peer, k: "data", d: data } satisfies Packet);
  }
  close(): void {
    if (!this.open) return;
    this.ch.postMessage({ room: this.room, from: this.me, to: this.peer, k: "bye" } satisfies Packet);
    this.closed();
  }
  receive(m: Packet): void {
    if (m.k === "data") for (const f of this.onData) f(m.d);
    if (m.k === "bye") this.closed();
  }
  on(event: "data" | "close" | "error", fn: ((raw: unknown) => void) | (() => void)): void {
    if (event === "data") this.onData.push(fn as (raw: unknown) => void);
    else if (event === "close") this.onClose.push(fn as () => void);
  }
  private closed(): void {
    if (!this.open) return;
    this.open = false; this.gone();
    for (const f of this.onClose) f();
  }
}

/** The phone's side: a Transport that talks to a LocalListener (stand-in for PeerGuest). */
export class LocalGuest implements Transport {
  status: NetStatus = "open";
  rtt = 0;
  failReason = "";
  private readonly ch = new BroadcastChannel(CHANNEL);
  private readonly id = newId();
  private room = "";
  private welcomed = false;
  private outbox: NetInput[] = [];
  private noHost = 0;
  /** Keep-alive, as PeerGuest's: the TV frees a seat that goes silent (TV_SILENT_S). */
  private readonly pinger = window.setInterval(() => { if (this.welcomed) this.send({ t: "ping", at: performance.now() }); }, 1000);

  constructor(private readonly onMsg: (m: ServerMsg) => void) {
    this.ch.onmessage = (e: MessageEvent<Packet>) => {
      const m = e.data;
      if (!m || m.to !== this.id || m.room !== this.room) return;
      if (m.k === "welcome") { this.welcomed = true; window.clearTimeout(this.noHost); return; }
      if (m.k === "bye") { this.failReason = "The TV left (its game closed)."; this.status = "closed"; return; }
      if (m.k === "data" && m.d) {
        try { this.onMsg(JSON.parse(m.d) as ServerMsg); } catch { /* not ours */ }
      }
    };
  }

  send(msg: ClientMsg): void {
    if (msg.t === "join") {
      this.room = msg.code;
      this.post("hello");
      this.noHost = window.setTimeout(() => { if (!this.welcomed) this.onMsg({ t: "error", reason: "No room with that code (is the TV's game still open?)." }); }, NO_HOST_MS);
    }
    this.post("data", JSON.stringify(msg));
  }
  queue(input: NetInput): void { this.outbox.push(input); }
  flush(): void {
    if (!this.outbox.length || !this.welcomed) return;
    this.send({ t: "in", inputs: this.outbox });
    this.outbox = [];
  }
  close(): void {
    window.clearTimeout(this.noHost); window.clearInterval(this.pinger);
    if (this.room) this.post("bye");
    this.ch.close();
    this.status = "closed";
  }
  private post(k: Packet["k"], d?: string): void {
    if (this.status !== "closed") this.ch.postMessage({ room: this.room, from: this.id, to: "tv", k, d } satisfies Packet);
  }
}

// ---------------------------------------------------------------------------
// End of localLink.ts
// ---------------------------------------------------------------------------
