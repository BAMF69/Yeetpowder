// ---------------------------------------------------------------------------
// server/main.ts
// Purpose : The duel server (vertical slice, ADR 0002): runs on this PC, holds rooms by 4-letter code, steps each
//           room's authoritative YeetSim at 120 Hz and sends snapshots at 30 Hz over plain WebSockets (`ws`).
// Usage   : npm run duel        (builds this file, starts it, and starts the game reachable over Wi-Fi)
//           npm run duel:server (only this server)          Logs DUEL_SERVER_READY with the LAN addresses.
// Notes   : All the rules live in src/net/room.ts and src/core/yeet/ (tested in Vitest); this file is sockets,
//           codes and the clock. Windows may ask once to let Node through the firewall on private networks: allow
//           it, or the phone cannot connect. DEBUG: YEET_DEBUG=1 logs every join and leave with timings.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
/// <reference types="node" />
import { appendFileSync, renameSync, statSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { WebSocketServer, type WebSocket } from "ws";
import { TUNING } from "../src/core/yeet/tuning";
import { cleanCode, DUEL_PORT, SNAP_EVERY, type ClientMsg, type ServerMsg } from "../src/net/protocol";
import type { VoiceMember } from "../src/net/voiceProtocol";
import { Room } from "../src/net/room";
import { RoomDirectory } from "../src/net/roomDirectory";
import type { PlayerProfile } from "../src/net/profile";
import { CheatWatch, type WatchRow } from "../src/net/cheatWatch";
import { originAllowed, SERVER_LIMITS, ServerGuard, TokenBucket } from "../src/net/serverGuard";

const STEP_MS = TUNING.step * 1000;
const MAX_STEPS_PER_TICK = 30; // after a long stall, catch up this much and drop the rest
import { relayConfigured, relayFor } from "./turnCredentials";
import { IDLE, KICK_REASON, WATCH_REASON } from "../src/net/idlePolicy";
const debug = process.env.YEET_DEBUG === "1";
const balanceLog = process.env.YEET_WEAPON_KO_LOG || "weapon-kos.jsonl";
let balanceWriteFailed = false;
/** The KO log rotates to <name>.1 past this size, so bot matches cannot fill the disk (SECURITY_AUDIT.md finding 8). */
const BALANCE_LOG_MAX = 20 * 1024 * 1024;
let balanceRows = 0;

// ---- abuse limits (src/net/serverGuard.ts; SECURITY_AUDIT.md findings 1, 3, 4) -----------------------------
// YEET_ALLOWED_ORIGINS: comma-separated page origins allowed to connect in release (https://yeetpowder.example).
// YEET_TRUST_PROXY=1: take the player's address from X-Forwarded-For (only behind your own reverse proxy);
// =cloudflare: from CF-Connecting-IP (behind a Cloudflare Tunnel, docs/DEPLOY_SERVER.md).
// YEET_MAX_ROOMS: override the global room cap after measuring the host machine.
// YEET_SOCKETS_PER_IP / YEET_ROOMS_PER_IP: raise for test rigs or a LAN party where everyone shares one address.
const allowedOrigins = (process.env.YEET_ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
const trustProxy = process.env.YEET_TRUST_PROXY ?? "";
const envLimit = (name: string, fallback: number) => Number(process.env[name]) || fallback;
const guard = new ServerGuard({ ...SERVER_LIMITS, maxRooms: envLimit("YEET_MAX_ROOMS", SERVER_LIMITS.maxRooms),
  socketsPerIp: envLimit("YEET_SOCKETS_PER_IP", SERVER_LIMITS.socketsPerIp), roomsPerIp: envLimit("YEET_ROOMS_PER_IP", SERVER_LIMITS.roomsPerIp) });
const ipOf = new Map<WebSocket, string>();
const refuse = (what: string) => { if (debug) console.log(`[duel] refused: ${what}`); };
function clientIp(req: IncomingMessage): string {
  // Cloudflare Tunnel: cloudflared passes the player's address in CF-Connecting-IP (YEET_TRUST_PROXY=cloudflare).
  const header = trustProxy === "cloudflare" ? req.headers["cf-connecting-ip"] : trustProxy === "1" ? req.headers["x-forwarded-for"] : "";
  const fwd = String(header ?? "").split(",")[0].trim();
  return fwd || req.socket.remoteAddress || "unknown";
}

// ---- anti-cheat evidence (src/net/cheatWatch.ts; review with python tools/cheat_report.py) -----------------
// YEET_CHEAT_LOG: where rows go (default cheat-watch.jsonl). YEET_LOG_SALT: keep it fixed across restarts so one
// player's id stays the same between sessions; otherwise a random salt per run (ids then match within a run only).
// Rows carry a salted hash of the address, never the address itself.
const cheatLog = process.env.YEET_CHEAT_LOG || "cheat-watch.jsonl";
const logSalt = process.env.YEET_LOG_SALT || randomBytes(16).toString("hex");
const hashIp = (ip: string) => createHash("sha256").update(logSalt + ip).digest("hex").slice(0, 16);
let cheatRows = 0, cheatWriteFailed = false;
function writeCheatRow(row: WatchRow): void {
  if (debug && row.flags.length) console.log(`[duel] cheat-watch ${row.room} slot ${row.slot} "${row.name}": ${row.flags.join(", ")}`);
  try {
    if (++cheatRows % 500 === 1) {
      try { if (statSync(cheatLog).size > BALANCE_LOG_MAX) renameSync(cheatLog, `${cheatLog}.1`); } catch { /* no file yet */ }
    }
    appendFileSync(cheatLog, JSON.stringify(row) + "\n", "utf8");
    cheatWriteFailed = false;
  } catch (error) {
    if (!cheatWriteFailed) console.error("[duel] could not write the cheat-watch log", error);
    cheatWriteFailed = true;
  }
}
function watchRoom(room: Room): void {
  if (room.watch) return;
  room.watch = new CheatWatch(room, writeCheatRow);
  room.watch.idOf = (slot) => { const ws = sockets.get(room)?.[slot]; const ip = ws ? ipOf.get(ws) : undefined; return ip ? hashIp(ip) : ""; };
}

function trackWeaponKos(room: Room): void {
  room.onWeaponKo ??= ({ weapon, how, by, target }) => {
    const row = { at: new Date().toISOString(), weapon, how, mode: room.options.mode, map: room.options.level,
      attacker: room.present[by] ? "player" : "bot", victim: room.present[target] ? "player" : "bot" };
    try {
      if (++balanceRows % 500 === 1) { // check the size now and then, not on every KO
        try { if (statSync(balanceLog).size > BALANCE_LOG_MAX) renameSync(balanceLog, `${balanceLog}.1`); } catch { /* no file yet */ }
      }
      appendFileSync(balanceLog, JSON.stringify(row) + "\n", "utf8");
      balanceWriteFailed = false;
    } catch (error) {
      if (!balanceWriteFailed) console.error("[duel] could not write weapon KO log", error);
      balanceWriteFailed = true;
    }
  };
}

interface Seat {
  room: Room;
  slot: number;
  voiceId?: string;
  voiceEnabled?: boolean;
  /** Relay credentials were sent: only then may this seat join voice. */
  voiceRelay?: boolean;
}

const directory = new RoomDirectory();
const rooms = directory.rooms;
const sockets = new Map<Room, Array<WebSocket | null>>();
const seats = new Map<WebSocket, Seat>();
const spectators = new Map<Room, Set<WebSocket>>();
const announcedRounds = new WeakMap<Room, number>();
/** When each spectator started watching (idlePolicy.ts: spectators are disconnected after IDLE.spectatorMax). */
const watchingSince = new WeakMap<WebSocket, number>();

/** Tells a seat or spectator why it is being removed, frees its seat, then closes the socket. */
function kick(ws: WebSocket, reason: string): void {
  send(ws, { t: "kicked", reason });
  leave(ws);
  ws.close(4000, "removed");
}

const send = (ws: WebSocket, msg: ServerMsg) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
};

function broadcastVoice(room: Room, target?: WebSocket): void {
  const members: VoiceMember[] = [];
  const listeners: WebSocket[] = [];
  for (const ws of sockets.get(room) ?? []) {
    const seat = ws && seats.get(ws);
    if (!ws || !seat || !seat.voiceEnabled || !seat.voiceId) continue;
    members.push({ id: seat.voiceId, slot: seat.slot });
    listeners.push(ws);
  }
  for (const ws of listeners) if (!target || target === ws) send(ws, { t: "voiceRoster", members });
}

function seat(ws: WebSocket, room: Room, spectate = false, profile?: PlayerProfile, display?: import("../src/net/roomSeats").SeatDisplay): void {
  trackWeaponKos(room);
  watchRoom(room);
  if (spectate) {
    const watchers = spectators.get(room) ?? new Set<WebSocket>();
    if (watchers.size >= 16) { send(ws, { t: "error", reason: "That room has enough spectators." }); return; }
    watchers.add(ws); spectators.set(room, watchers); seats.set(ws, { room, slot: -1 }); watchingSince.set(ws, Date.now());
    send(ws, { t: "joined", code: room.code, slot: -1, level: room.options.level, options: room.options });
    send(ws, { ...room.snapshot(false), events: [] }); return;
  }
  const slot = room.join(profile, false, display);
  if (slot < 0) {
    send(ws, { t: "error", reason: room.match.phase === "finished" ? "That match has ended. Join after the host starts a rematch."
      : !room.full && room.options.mode === "lives" ? "That elimination round has started. Join after the rematch." : "That room is full." });
    return;
  }
  attachPlayer(ws, room, slot);
}

function attachPlayer(ws: WebSocket, room: Room, slot: number): void {
  room.markRemote(slot); // every socket is someone on another device: an idle seat is removed (idlePolicy.ts)
  const list = sockets.get(room) ?? Array(room.options.capacity).fill(null);
  list[slot] = ws;
  sockets.set(room, list);
  const voiceId = "yeetpowder-voice-" + randomBytes(16).toString("hex");
  seats.set(ws, { room, slot, voiceId });
  send(ws, { t: "joined", code: room.code, slot, voiceId, level: room.options.level, options: room.options, display: room.displays[slot] });
  send(ws, { ...room.snapshot(false), events: [] });
  if (debug) console.log(`[duel] ${room.code}: player ${slot + 1} joined`);
  // Voice is relay-only: the seat gets its relay credentials when they arrive (Cloudflare is an API call).
  if (relayConfigured(process.env)) void relayFor(process.env, voiceId).then((relay) => {
    const now = seats.get(ws);
    if (!relay || now?.voiceId !== voiceId) return;
    now.voiceRelay = true;
    send(ws, { t: "voiceRelay", relay });
  });
}

function leave(ws: WebSocket): void {
  const s = seats.get(ws);
  if (!s) return;
  seats.delete(ws);
  s.room.cancelJoin(ws);
  if (s.slot < 0) {
    const watchers = spectators.get(s.room);
    watchers?.delete(ws);
    // a Quick Play room opened only to be watched (the landing page's warm start) goes when its last watcher does
    if (s.room.empty && !watchers?.size) { spectators.delete(s.room); rooms.delete(s.room.code); guard.roomGone(s.room.code); sockets.delete(s.room); }
    return;
  }
  s.room.leave(s.slot);
  const list = sockets.get(s.room);
  if (list) list[s.slot] = null;
  if (s.voiceEnabled) broadcastVoice(s.room);
  if (debug) console.log(`[duel] ${s.room.code}: player ${s.slot + 1} left`);
  if (s.room.empty) {
    for (const watcher of spectators.get(s.room) ?? []) watcher.close(1000, "All players left");
    spectators.delete(s.room);
    rooms.delete(s.room.code); guard.roomGone(s.room.code);
    sockets.delete(s.room);
  }
}

function onMessage(ws: WebSocket, raw: string): void {
  let msg: ClientMsg;
  try {
    msg = JSON.parse(raw) as ClientMsg;
  } catch {
    return; // not ours: ignore
  }
  if (!msg || typeof msg !== "object") return;
  if (msg.t === "ping") return send(ws, { t: "pong", at: msg.at });
  if (msg.t === "leave") { leave(ws); ws.close(1000); return; }
  if (msg.t === "in") {
    const s = seats.get(ws);
    if (s && s.slot >= 0 && Array.isArray(msg.inputs)) s.room.push(s.slot, msg.inputs);
    return;
  }
  if (msg.t === "start" || msg.t === "ready") {
    const s = seats.get(ws);
    if (s && s.slot >= 0) {
      if (msg.t === "start") s.room.start(s.slot);
      else s.room.ready(s.slot);
    }
    return;
  }
  if (msg.t === "rematch") { const s = seats.get(ws); if (s && s.slot >= 0) s.room.restart(s.slot); return; }
  if (msg.t === "display") { const s = seats.get(ws); if (s && s.slot >= 0 && !s.room.setDisplay(s.slot, msg.display)) send(ws, { t: "error", reason: "All four shared views are in use." }); return; }
  if (msg.t === "profile") { const s = seats.get(ws); if (s && s.slot >= 0) s.room.setProfile(s.slot, msg.profile); return; }
  if (msg.t === "next") { const s = seats.get(ws); if (s && s.slot >= 0) s.room.nextRound(s.slot); return; }
  if (msg.t === "chat") {
    // seated players only; the room filters and limits (Room.say), then everyone in it hears, spectators too
    const s = seats.get(ws);
    if (!s || s.slot < 0) return;
    const said = s.room.say(s.slot, msg.text);
    if (said.note) send(ws, { t: "chatNote", text: said.note });
    if (said.line) for (const to of [...(sockets.get(s.room) ?? []), ...(spectators.get(s.room) ?? [])]) if (to) send(to, said.line);
    return;
  }
  if (msg.t === "voiceOptIn") {
    const seat = seats.get(ws);
    if (!seat?.voiceId || !seat.voiceRelay || typeof msg.enabled !== "boolean") return;
    if (Boolean(seat.voiceEnabled) === msg.enabled) {
      if (msg.enabled) broadcastVoice(seat.room, ws);
      return;
    }
    seat.voiceEnabled = msg.enabled;
    if (!msg.enabled) send(ws, { t: "voiceRoster", members: [] });
    broadcastVoice(seat.room);
    return;
  }
  if (msg.t === "releaseSeat") {
    const s = seats.get(ws);
    if (!s || s.slot < 0) return;
    const list = sockets.get(s.room);
    if (list) list[s.slot] = null;
    if (s.voiceEnabled) broadcastVoice(s.room);
    s.room.leave(s.slot);
    const watchers = spectators.get(s.room) ?? new Set<WebSocket>();
    watchers.add(ws); spectators.set(s.room, watchers);
    seats.set(ws, { room: s.room, slot: -1 });
    send(ws, { t: "joined", code: s.room.code, slot: -1, level: s.room.options.level, options: s.room.options });
    return;
  }
  if (msg.t === "cancelClaim") { seats.get(ws)?.room.cancelJoin(ws); return; }
  if (msg.t === "claim") {
    // a spectator takes a seat in the room it watches (the warm start's drop-in); full: it stays a spectator
    const s = seats.get(ws);
    if (!s || s.slot >= 0) return;
    if (msg.wait === true) {
      s.room.queueJoin(ws, msg.profile, slot => {
        spectators.get(s.room)?.delete(ws);
        attachPlayer(ws, s.room, slot);
      });
      return;
    }
    if (s.room.full || s.room.match.phase === "finished") { send(ws, { t: "error", reason: "That room is full." }); return; }
    spectators.get(s.room)?.delete(ws); seats.delete(ws);
    seat(ws, s.room, false, msg.profile, msg.display);
    if (!seats.has(ws)) seat(ws, s.room, true); // the room refused the seat: back to watching
    return;
  }
  if (seats.has(ws)) return; // already in a room
  const ip = ipOf.get(ws) ?? "unknown";
  if (msg.t === "create") {
    const why = guard.canCreateRoom(ip, rooms.size);
    if (why) { refuse(`create from ${ip}: ${why}`); send(ws, { t: "error", reason: why }); return; }
    const room = directory.create(msg.options);
    guard.roomMade(ip, room.code);
    seat(ws, room, false, msg.profile);
    dropIfUnused(room);
  } else if (msg.t === "quick") {
    // Quick Play reuses an open public room when there is one; only a newly opened room counts against the limits
    const before = rooms.size, why = guard.canCreateRoom(ip, before);
    const room = directory.quick();
    if (rooms.size > before) {
      if (why) { rooms.delete(room.code); refuse(`quick from ${ip}: ${why}`); send(ws, { t: "error", reason: why }); return; }
      guard.roomMade(ip, room.code);
    }
    seat(ws, room, msg.spectate === true, msg.profile);
    dropIfUnused(room);
  } else if (msg.t === "join") {
    if (guard.joinBlocked(ip)) {
      refuse(`join from ${ip}: too many wrong codes`);
      send(ws, { t: "error", reason: "Too many wrong codes. Wait a minute and try again." }); return;
    }
    const room = rooms.get(cleanCode(String(msg.code ?? "")));
    if (!room) { guard.joinFailed(ip); send(ws, { t: "error", reason: "No room with that code." }); }
    else seat(ws, room, msg.spectate === true, msg.profile, msg.display);
  }
}

/** A room made for a socket that then could not take it (refused seat): close it, so it holds no slot of the cap. */
function dropIfUnused(room: Room): void {
  const held = [...seats.values()].some((seat) => seat.room === room);
  if (!held && room.empty) {
    rooms.delete(room.code); guard.roomGone(room.code); sockets.delete(room); spectators.delete(room);
  }
}

// ---- the clock: every room steps at 120 Hz; snapshots every SNAP_EVERY steps -----------------------------
let last = performance.now();
let acc = 0;
setInterval(() => {
  // A close handshake can outlive its player. Do not hold a human seat while the socket is closing.
  for (const ws of seats.keys()) if (ws.readyState !== ws.OPEN) leave(ws);
  const nowMs = Date.now();
  for (const [ws, seat] of seats) {
    if (seat.slot < 0 && nowMs - (watchingSince.get(ws) ?? nowMs) > IDLE.spectatorMax * 1000) kick(ws, WATCH_REASON);
  }
  const now = performance.now();
  acc += now - last;
  last = now;
  let steps = 0;
  while (acc >= STEP_MS && steps < MAX_STEPS_PER_TICK) {
    acc -= STEP_MS;
    steps++;
    for (const room of rooms.values()) {
      room.step();
      for (const slot of room.takeIdleKicks()) {
        const ws = sockets.get(room)?.[slot];
        if (ws) kick(ws, KICK_REASON);
      }
      for (const line of room.takeChat()) { // bots' banter, sent like a human's line
        const message = JSON.stringify(line);
        for (const ws of [...(sockets.get(room) ?? []), ...(spectators.get(room) ?? [])]) if (ws && ws.readyState === ws.OPEN) ws.send(message);
      }
      if (room.round !== (announcedRounds.get(room) ?? 1)) {
        announcedRounds.set(room, room.round);
        const message = JSON.stringify({ t: "round", options: room.options, round: room.round } satisfies ServerMsg);
        for (const ws of [...(sockets.get(room) ?? []), ...(spectators.get(room) ?? [])]) if (ws && ws.readyState === ws.OPEN) ws.send(message);
      }
      if (room.tick % SNAP_EVERY !== 0) continue;
      const snap = JSON.stringify(room.snapshot());
      for (const ws of sockets.get(room) ?? []) if (ws && ws.readyState === ws.OPEN) ws.send(snap);
      for (const ws of spectators.get(room) ?? []) if (ws.readyState === ws.OPEN) ws.send(snap);
    }
  }
  if (steps === MAX_STEPS_PER_TICK) acc = 0;
}, 4);

const wss = new WebSocketServer({
  port: DUEL_PORT, host: "0.0.0.0", maxPayload: 64 * 1024,
  // Snapshots are ~15 KB of repetitive JSON 30 times a second; standard WebSocket compression (every browser speaks
  // it) cuts that about 10x. maxPayload still limits what a client's message inflates to.
  perMessageDeflate: { threshold: 512, zlibDeflateOptions: { level: 3 }, concurrencyLimit: 10 },
  // another website's page may not open sockets here (it could fill rooms from every visitor's browser)
  verifyClient: ({ origin, req }: { origin: string; req: IncomingMessage }) => {
    const ok = originAllowed(origin, req.headers.host, allowedOrigins);
    if (!ok) refuse(`origin ${origin}`);
    return ok;
  },
});
const alive = new WeakMap<WebSocket, number>();
wss.on("connection", (ws, req) => {
  const ip = clientIp(req);
  const why = guard.admit(ip);
  if (why) { refuse(`socket from ${ip}: ${why}`); send(ws, { t: "error", reason: why }); ws.close(1008, "Too many connections"); return; }
  ipOf.set(ws, ip);
  alive.set(ws, Date.now());
  const bucket = new TokenBucket(guard.limits.msgRate, guard.limits.msgBurst, () => performance.now());
  let released = false;
  const gone = () => { leave(ws); if (!released) { released = true; guard.release(ip); ipOf.delete(ws); } };
  ws.on("message", (data) => {
    if (!bucket.take()) { refuse(`flood from ${ip}`); ws.close(1008, "Too many messages"); return; }
    onMessage(ws, data.toString());
  });
  ws.on("pong", () => alive.set(ws, Date.now()));
  ws.on("close", gone);
  ws.on("error", gone);
});
// dead links (a phone that vanished without closing) are pinged, then dropped
setInterval(() => {
  const cutoff = Date.now() - guard.limits.pingTimeoutMs;
  for (const ws of wss.clients) {
    if ((alive.get(ws) ?? 0) < cutoff) { ws.terminate(); continue; }
    if (ws.readyState === ws.OPEN) ws.ping();
  }
}, guard.limits.pingTimeoutMs / 3);
wss.on("listening", () => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === "IPv4" && !n.internal)
    .map((n) => n!.address);
  console.log(`DUEL_SERVER_READY port ${DUEL_PORT}; on this Wi-Fi: ${lan.map((a) => `ws://${a}:${DUEL_PORT}`).join(", ") || "(no network found)"}`);
});
wss.on("error", (err) => {
  console.error(`[duel] server error: ${String(err)}`);
  process.exitCode = 1;
});
