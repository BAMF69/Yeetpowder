// ---------------------------------------------------------------------------
// protocol.ts
// Purpose : The duel's wire format (ADR 0002): what a browser and the duel server (server/main.ts) say to each other
//           over a WebSocket. Inputs go up (one per fixed sim step, with look deltas), snapshots come down.
// Usage   : import { DUEL_PORT, type ClientMsg, type ServerMsg } from "../net/protocol"
// Notes   : JSON for now (a 2-player LAN slice; a binary format is a later optimisation if snapshots get big).
//           Inputs carry look CHANGES (dYaw, dPitch), not angles: the sim turns you too (twist, copter, flips), so
//           only deltas keep the server and the predicting client identical. No three or DOM import: Node and the
//           browser both use this file.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import type { SimState, TaggedEvent, YeetInput } from "../core/yeet/sim";
import type { LevelId } from "../core/yeet/levels";
import type { BotSkill } from "../core/yeet/bot";
import type { MatchStatus, RoomOptions } from "./roomOptions";
import type { ReplayClip } from "./highlight";
import type { SeatDisplay } from "./roomSeats";
import type { VoiceRequest, VoiceRoster } from "./voiceProtocol";
import type { OperatorId, PlayerProfile } from "./profile";

export const MAX_CLIENT_WIRE_BYTES = 64 * 1024;
/** A whole server message. The end-of-match replay makes one about 300 KB (PeerJS sends it in pieces, wireChunks.ts). */
export const MAX_SERVER_WIRE_BYTES = 2 * 1024 * 1024;

export function parseWireJson(raw: unknown, limit: number): object | null {
  if (typeof raw !== "string" || raw.length > limit ||
    (raw.length * 3 > limit && new TextEncoder().encode(raw).length > limit)) return null;
  try {
    const msg: unknown = JSON.parse(raw);
    return msg && typeof msg === "object" && !Array.isArray(msg) ? msg : null;
  } catch {
    return null;
  }
}

/** The duel server's port on this PC (the page itself is served by Vite). */
export const DUEL_PORT = 7357;
/** Sim steps per snapshot: 4 at 120 Hz = 30 snapshots a second. */
export const SNAP_EVERY = 4;
/** Most inputs the server keeps queued per player (older ones are dropped: a client far ahead is lagging). */
export const MAX_QUEUE = 120;
/** Letters for room codes: no I or O (they read as 1 and 0). */
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** One player's input for one sim step, numbered so the server can acknowledge it. */
export interface NetInput extends YeetInput {
  round?: number;
  seq: number;
  dYaw: number;
  dPitch: number;
}

export type ClientMsg =
  | VoiceRequest
  /** spectate: the browser hosting the room watches it first (the landing page's warm start, warmStart.ts). */
  | { t: "create"; options?: Partial<RoomOptions>; profile?: PlayerProfile; spectate?: boolean; display?: SeatDisplay }
  /** spectate: watch a Quick Play room without a seat (the landing page's warm start); "claim" seats you later. */
  | { t: "quick"; profile?: PlayerProfile; spectate?: boolean }
  /** A spectator takes a seat in the room it watches: answered with "joined" (its new slot) or "error". */
  | { t: "claim"; profile?: PlayerProfile; wait?: boolean; display?: SeatDisplay }
  | { t: "cancelClaim" }
  | { t: "display"; display: SeatDisplay }
  | { t: "releaseSeat" }
  | { t: "next" }
  | { t: "start" }
  | { t: "ready" }
  | { t: "rematch" }
  /** TV couch: the owner starts a waiting match once two or more players are in (Room.begin). */
  | { t: "start" }
  /** TV couch: the captain's new map, mode and bots from their phone (Room.reconfigure). */
  | { t: "setup"; options: Partial<RoomOptions> }
  | { t: "leave" }
  /** Change your name or operator mid-match (the respawn screen, the pause menu). Sanitised by the room. */
  | { t: "profile"; profile: PlayerProfile }
  /** A chat line from a seated player. Raw text: the HOST filters it (Room.say, chatFilter.ts), never the sender. */
  | { t: "chat"; text: string }
  /** `seat`: TV couch (ADR 0010) - a phone's seat token, so a phone that reconnects gets its own seat back. */
  | { t: "join"; code: string; spectate?: boolean; profile?: PlayerProfile; seat?: string; display?: SeatDisplay; /** this guest reads compressed binary messages (wireZip.ts) */ zip?: boolean }
  | { t: "in"; inputs: NetInput[] }
  | { t: "ping"; at: number };

export interface Snapshot {
  t: "snap";
  tick: number;
  /** The last input seq the server has applied, per slot. */
  acks: number[];
  state: SimState;
  /** Everything that happened since the previous snapshot, each tagged with its player (p). */
  events: TaggedEvent[];
  /** Which slots have a connected player. */
  present: boolean[];
  /**
   * What each player is holding down right now (their last input, one-shot presses cleared), so a client's
   * prediction steps the other player the way the server does: still holding F keeps you on their hook.
   */
  held?: YeetInput[];
  bots?: (BotSkill | null)[];
  active?: boolean[];
  match?: MatchStatus;
  owner?: number;
  profiles?: PlayerProfile[];
  displays?: SeatDisplay[];
  /** Remote seats about to be removed for being idle: [slot, seconds left] (idlePolicy.ts). */
  afk?: Array<[number, number]>;
  round?: number;
  /** Sent once at the end; retained by the session while its world loads. */
  replay?: ReplayClip | null;
  localWaiting?: string;
  /** `room`: the code of the match this controller's split screen is in ("" offline), for leaving to your own view. */
  /** A split screen's controller phone: its view, the room, and the party on that screen (shown between matches). */
  localView?: { index: number; count: number; room?: string; party?: { name: string; operator: OperatorId }[] };
}

export type ServerMsg =
  | VoiceRoster
  /** This seat or spectator was removed (idle, or watched too long): show the reason; the link closes next. */
  | { t: "kicked"; reason: string }
  | import("./voiceRelay").VoiceRelayMsg
  | { t: "round"; options: RoomOptions; round: number }
  /** `pad`: this code is a shared screen's controller host (TvHost), not a room a full client can play in. */
  | { t: "joined"; code: string; slot: number; level: LevelId; voiceId?: string; options?: RoomOptions; display?: SeatDisplay; pad?: true }
  | Snapshot
  | { t: "error"; reason: string }
  /** A shared screen's controller code (TvHost): this phone waits for the host's Allow (couchGuard.ts). */
  | { t: "pending"; reason: string }
  | { t: "pong"; at: number }
  /** A filtered chat line for everyone in the room, spectators included (Room.say). */
  | ChatLine
  /** Said only to the sender of a chat line: it was slowed down, or had personal information removed. */
  | { t: "chatNote"; text: string };

/** One chat line as the room sends it. `text` is already filtered; receivers filter again (chatFilter.ts). */
export interface ChatLine { t: "chat"; slot: number; name: string; text: string }

/**
 * A uniform number in [0, 1) from the platform's cryptographic generator (Web Crypto: browsers and Node 22), for room
 * codes and anything a guesser must not predict; Math.random is not built for that (SECURITY_AUDIT.md finding 5).
 */
export function secureRandom(): number {
  const word = new Uint32Array(1);
  globalThis.crypto.getRandomValues(word);
  return word[0] / 2 ** 32;
}

/** A 4-letter room code from a random source in [0, 1). Use secureRandom outside tests. */
const GAME_ROOM_CODES = ["YEET", "REAP", "BOOM", "BONK", "GRND", "XPLD", "SLAM", "AMMO", "BASH", "BLST",
  "DUEL", "AXES", "BOLT", "BANG", "FUSE", "FRAG", "ARMS", "AIMS", "JUMP", "SPIN", "WUPP", "BRRT", "SHOT", "SLCE"];

export function makeCode(rand: () => number, attempt = 0): string {
  if (attempt < 3) return GAME_ROOM_CODES[Math.floor(rand() * GAME_ROOM_CODES.length)] ?? GAME_ROOM_CODES[0];
  let s = "";
  for (let i = 0; i < 4; i++) s += CODE_LETTERS[Math.floor(rand() * CODE_LETTERS.length) % CODE_LETTERS.length];
  return s;
}

/** A typed-in code made comparable: upper case, letters only, at most 4. */
export function cleanCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
}
