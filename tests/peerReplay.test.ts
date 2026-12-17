// The end-of-match snapshot (about 300 KB with the replay) through the real PeerHost -> PeerGuest message path, over
// a stand-in for PeerJS whose data channel refuses anything of 64 KB or more (as a phone's WebRTC may).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerMsg, Snapshot } from "../src/net/protocol";
import type { ReplayClip, ReplayFrame } from "../src/net/highlight";
import { CHUNK_CHARS, splitWire, WireJoiner } from "../src/net/wireChunks";

const LIMIT = 64 * 1024;
const bytes = (s: string | Uint8Array) => (typeof s === "string" ? new TextEncoder().encode(s).length : s.byteLength);

const net = vi.hoisted(() => {
  type Handler = (arg?: unknown) => void;
  class Emitter {
    private handlers: Record<string, Handler[]> = {};
    on(name: string, fn: Handler) { (this.handlers[name] ??= []).push(fn); }
    off(name: string, fn: Handler) {
      this.handlers[name] = (this.handlers[name] ?? []).filter((handler) => handler !== fn);
    }
    emit(name: string, arg?: unknown) { for (const fn of this.handlers[name] ?? []) fn(arg); }
  }
  const sent: Array<string | Uint8Array> = [];
  const hosts = new Map<string, Emitter>();
  class Conn extends Emitter {
    open = true;
    other!: Conn;
    send(data: string | Uint8Array) { sent.push(data); this.other.emit("data", data); }
    close() { this.open = false; }
  }
  class Peer extends Emitter {
    // a guest is made with an options object and no id: only hosts are registered
    constructor(id?: unknown) { super(); if (typeof id === "string") hosts.set(id, this); }
    connect(id: string) {
      const guest = new Conn(), host = new Conn();
      guest.other = host; host.other = guest;
      hosts.get(id)!.emit("connection", host);
      return guest;
    }
    destroy() {}
  }
  return { Peer, sent, hosts };
});
vi.mock("peerjs", () => ({ Peer: net.Peer }));
vi.mock("../src/shell/app", () => ({ shell: {} }));
vi.mock("../src/game/weaponKos", () => ({ trackLocalWeaponKos() {} }));

/** A clip the size of a busy eight-player one: 140 frames of eight figures. */
function bigClip(): ReplayClip {
  const frames: ReplayFrame[] = Array.from({ length: 140 }, (_, f) => ({ time: f * 0.05, actors: Array.from({ length: 8 }, (_, s) => ({
    x: Math.sin(f + s) * 17, y: Math.cos(f) * 3, z: Math.sin(f * s) * 21, yaw: f / 7, pitch: s / 11, speed: f * 0.37,
    weapon: "pistol" as const, dead: false, ground: true, shotAt: f * 0.049, aiming: false, stance: false, slashAt: -1,
    hook: false, healing: false, tumbling: false })) }));
  return { slot: 1, shooter: 0, speed: 42, peak: 3, killAt: 4, frames };
}

interface HostGuts { room: { match: { phase: string }; recorder: { clip(): ReplayClip | null } }; last: number; tick(): void }

/** A moment for anything that should NOT arrive (a second replay) to show up. */
const drained = () => new Promise((resolve) => setTimeout(resolve, 50));
/** Peers and compressed messages are asynchronous and take as long as the machine takes: wait for the result. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 10 });

async function setUp() {
  const { PeerHost, PeerGuest, PREFIX } = await import("../src/game/net/peerLink");
  const before = net.hosts.size;
  const host = new PeerHost(() => {});
  // peers are made after the relay check (peerRelay.ts)
  await until(() => expect(net.hosts.size).toBeGreaterThan(before));
  host.send({ t: "create" });
  const guts = host as unknown as HostGuts;
  const code = [...net.hosts.keys()].at(-1)!.slice(PREFIX.length);
  const got: ServerMsg[] = [];
  const guest = new PeerGuest((m) => got.push(m));
  await until(() => expect((guest as unknown as { preparing: boolean }).preparing).toBe(false));
  const finish = () => { guts.room.match.phase = "finished"; guts.room.recorder.clip = () => bigClip(); };
  const replays = () => got.filter((m): m is Snapshot => m.t === "snap" && !!m.replay);
  return { host, guest, guts, code, got, finish, replays };
}

describe("the replay over PeerJS", () => {
  beforeEach(() => {
    net.sent.length = 0;
    net.hosts.clear(); // room codes come from a short word list: a second host can draw the first one's code
    vi.stubGlobal("window", { setInterval: () => 0, clearInterval: () => {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  const arrivesWhole = (replay: ReplayClip) => {
    const sentClip = bigClip();
    expect(JSON.stringify(replay).length).toBeGreaterThan(300 * 1024);
    expect(replay.frames).toEqual(sentClip.frames);
    expect(Math.max(...net.sent.map(bytes))).toBeLessThan(LIMIT);
  };

  it("reaches a seated player at match end", async () => {
    const t = await setUp();
    t.guest.send({ t: "join", code: t.code });
    // PeerJS opens the connection later; the stand-in is open already, so say hello by hand
    (t.guest as unknown as { conn: { emit(name: string): void } }).conn.emit("open");
    t.finish();
    t.guts.last = performance.now() - 40; // a few steps, so one snapshot is due
    t.guts.tick();
    await until(() => expect(t.replays()).not.toHaveLength(0));
    await drained();
    expect(t.replays()).toHaveLength(1);
    arrivesWhole(t.replays()[0].replay!);
    t.host.close(); t.guest.close();
  }, 40_000);

  it("reaches a spectator who arrives after the match ended", async () => {
    const t = await setUp();
    t.finish();
    t.guest.send({ t: "join", code: t.code, spectate: true });
    (t.guest as unknown as { conn: { emit(name: string): void } }).conn.emit("open");
    await until(() => expect(t.replays()).not.toHaveLength(0));
    await drained();
    expect(t.replays()).toHaveLength(1);
    arrivesWhole(t.replays()[0].replay!);
    t.host.close(); t.guest.close();
  }, 40_000);
});

describe("splitWire and WireJoiner", () => {
  const joinAll = (parts: string[], joiner = new WireJoiner()) => parts.map((p) => joiner.push(p));

  it("leaves a small message alone", () => {
    expect(splitWire('{"t":"pong"}')).toEqual(['{"t":"pong"}']);
    expect(new WireJoiner().push('{"t":"pong"}')).toBe('{"t":"pong"}');
  });

  it("keeps wide characters whole and every piece under the limit", () => {
    // the emoji straddles the first cut
    const message = "a".repeat(CHUNK_CHARS - 1) + "\u{1F4A5}" + "é€".repeat(CHUNK_CHARS * 2);
    const parts = splitWire(message);
    // a data channel sends UTF-8: a split surrogate pair would not survive the round trip
    const wire = parts.map((p) => new TextDecoder().decode(new TextEncoder().encode(p)));
    expect(Math.max(...parts.map(bytes))).toBeLessThan(LIMIT);
    expect(joinAll(wire).at(-1)).toBe(message);
  });

  it("drops a message with a missing piece, then takes the next one", () => {
    const message = "x".repeat(CHUNK_CHARS * 3);
    const parts = splitWire(message), joiner = new WireJoiner();
    expect(joinAll([parts[0], parts[2]], joiner)).toEqual([null, null]);
    expect(joinAll(parts, joiner).at(-1)).toBe(message);
  });

  it("refuses a bad or endless header", () => {
    const joiner = new WireJoiner();
    expect(joiner.push("~0/999~x")).toBeNull();
    expect(joiner.push("~nonsense")).toBeNull();
  });
});
