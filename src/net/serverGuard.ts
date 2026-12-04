// ---------------------------------------------------------------------------
// serverGuard.ts
// Purpose : The duel server's abuse limits (docs/SECURITY_AUDIT.md findings 1, 3, 4), with no sockets in it so
//           Vitest runs it: sockets and rooms per address, a global room cap, a message rate per socket, a throttle
//           on failed room-code joins, and the WebSocket Origin check.
// Usage   : const guard = new ServerGuard(LIMITS, Date.now)
//           guard.admit(ip) / guard.release(ip)            on connect / close
//           guard.canCreateRoom(ip, liveRooms) -> reason|"" then guard.roomMade(ip, code) / guard.roomGone(code)
//           bucket = new TokenBucket(rate, burst, now); bucket.take() per message
//           guard.joinFailed(ip); guard.joinBlocked(ip)    around "join" by code
//           originAllowed(origin, host, allowList)
// Notes   : Limits are in SERVER_LIMITS (the one place to tune them); a few can be overridden by environment in
//           server/main.ts. Measured 2026-12-04: one Node process held 40 rooms of 7 bots at full rate and stopped
//           answering at 150, hence maxRooms 48. DEBUG: YEET_DEBUG=1 makes the server log every refusal.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

export const SERVER_LIMITS = {
  /** Open sockets from one address (a household behind one router can still fill a Quick Play room). */
  socketsPerIp: 10,
  /** Rooms one address may hold open at once (made with "create" or opened by Quick Play). */
  roomsPerIp: 2,
  /** Rooms on the whole server: each steps a full sim at 120 Hz on one thread (see Notes). */
  maxRooms: 48,
  /** Messages per second per socket (120 inputs a second plus pings and menu messages) and the burst allowed. */
  msgRate: 200,
  msgBurst: 400,
  /** Failed joins by code from one address in `joinWindowMs` before further joins are refused (anti-enumeration). */
  joinFailures: 8,
  joinWindowMs: 60_000,
  /** A socket that has not answered a ping in this long is dropped (dead links held seats and rooms). */
  pingTimeoutMs: 30_000,
} as const;
export type ServerLimits = { -readonly [K in keyof typeof SERVER_LIMITS]: number };

/** Classic token bucket: `rate` tokens a second, at most `burst` saved up. */
export class TokenBucket {
  private tokens: number;
  private at: number;
  constructor(private readonly rate: number, private readonly burst: number, private readonly now: () => number) {
    this.tokens = burst; this.at = now();
  }
  /** Spends one token; false when the bucket is empty (the caller drops or disconnects). */
  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.at) / 1000) * this.rate);
    this.at = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1; return true;
  }
}

export class ServerGuard {
  private readonly sockets = new Map<string, number>();
  private readonly roomsBy = new Map<string, Set<string>>();
  private readonly ownerOf = new Map<string, string>();
  private readonly failures = new Map<string, number[]>();

  constructor(readonly limits: ServerLimits = { ...SERVER_LIMITS }, private readonly now: () => number = Date.now) {}

  /** A new socket from `ip`: "" to accept, else the reason it is refused. */
  admit(ip: string): string {
    const n = this.sockets.get(ip) ?? 0;
    if (n >= this.limits.socketsPerIp) return "Too many connections from this network.";
    this.sockets.set(ip, n + 1); return "";
  }

  release(ip: string): void {
    const n = (this.sockets.get(ip) ?? 1) - 1;
    if (n <= 0) this.sockets.delete(ip); else this.sockets.set(ip, n);
  }

  /** "" when `ip` may open another room on a server with `liveRooms` rooms, else the reason in words. */
  canCreateRoom(ip: string, liveRooms: number): string {
    if (liveRooms >= this.limits.maxRooms) return "The server is full right now. Try again in a minute.";
    if ((this.roomsBy.get(ip)?.size ?? 0) >= this.limits.roomsPerIp) return "You already have rooms open. Leave one first.";
    return "";
  }

  roomMade(ip: string, code: string): void {
    const set = this.roomsBy.get(ip) ?? new Set<string>();
    set.add(code); this.roomsBy.set(ip, set); this.ownerOf.set(code, ip);
  }

  roomGone(code: string): void {
    const ip = this.ownerOf.get(code);
    if (ip === undefined) return;
    this.ownerOf.delete(code);
    const set = this.roomsBy.get(ip);
    set?.delete(code);
    if (set && !set.size) this.roomsBy.delete(ip);
  }

  private recent(ip: string): number[] {
    const cutoff = this.now() - this.limits.joinWindowMs;
    const list = (this.failures.get(ip) ?? []).filter((t) => t > cutoff);
    if (list.length) this.failures.set(ip, list); else this.failures.delete(ip);
    return list;
  }

  /** True while `ip` has failed too many code joins recently (a guesser scanning for private rooms). */
  joinBlocked(ip: string): boolean { return this.recent(ip).length >= this.limits.joinFailures; }

  joinFailed(ip: string): void { this.failures.set(ip, [...this.recent(ip), this.now()]); }
}

const LOOPBACK_OR_LAN = /^(localhost|127(?:\.\d+){3}|\[::1\]|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2})$/i;

/**
 * May a browser page from `origin` open a socket here, pseudocode:
 *   no Origin header (not a browser: tools, tests) -> yes (the per-address limits still apply)
 *   origin listed in allowList (YEET_ALLOWED_ORIGINS)  -> yes
 *   allowList given and origin not in it               -> no
 *   no allowList: same host name as this server, or localhost / a private LAN address -> yes (development, LAN)
 *   anything else (some other website)                 -> no
 */
export function originAllowed(origin: string | undefined, host: string | undefined, allowList: readonly string[]): boolean {
  if (!origin) return true;
  let url: URL;
  try { url = new URL(origin); } catch { return false; }
  const clean = `${url.protocol}//${url.host}`.toLowerCase();
  if (allowList.length) return allowList.some((a) => a.toLowerCase().replace(/\/+$/, "") === clean);
  const hostName = (host ?? "").replace(/:\d+$/, "").toLowerCase();
  return url.hostname.toLowerCase() === hostName || LOOPBACK_OR_LAN.test(url.hostname);
}

// ---------------------------------------------------------------------------
// end of serverGuard.ts
// ---------------------------------------------------------------------------
