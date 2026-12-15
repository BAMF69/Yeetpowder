// ---------------------------------------------------------------------------
// couchGuard.ts
// Purpose : Who may take a phone-controller seat on a shared screen (TV couch, or an online split screen's
//           controller code). A streamer shows that code on stream; without this, any viewer could take a seat.
// Usage   : const guard = new CouchGuard();
//           guard.decide(token, held)  -> "reclaim" | "admit" | "ask" | "locked" | "kicked"  when a phone sends join
//           guard.ask(id, name) / guard.allow(id) / guard.deny(id) / guard.requests  for the host's Allow / Deny
//           guard.locked = true;  guard.kicked(token)  when the host removes a phone
// Notes   : No DOM, no PeerJS (Vitest runs it). TvHost (src/game/net/tvHost.ts) applies the answers.
//           Rules, pseudocode:
//             token holds a seat and was not kicked -> reclaim (reload, phone lock, Try again: seat tokens still work)
//             token the host allowed before         -> admit, even locked (a reload frees the seat before the phone
//                                                      asks again: it is the same seated phone, not a new one)
//             room locked                           -> refused "This room is locked"
//             token kicked                          -> refused while locked; when unlocked, the host is asked again
//             otherwise                             -> ask the host (pending until Allow, Deny or ASK_TIMEOUT_S)
//           Locking the room refuses every request still waiting.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-14
// ---------------------------------------------------------------------------

/** A request the host has not answered in this long (s) is refused, so a phone never waits forever. */
export const ASK_TIMEOUT_S = 60;
/** At most this many phones wait for an answer at once; more are refused (a stream chat cannot flood the host). */
export const MAX_ASKS = 4;

export const LOCKED_REASON = "This room is locked.";
export const DENIED_REASON = "The host did not let you in.";
export const KICKED_REASON = "The host removed you from the room.";
export const ASK_TIMEOUT_REASON = "The host did not answer. Try again.";
export const BUSY_REASON = "Too many players are waiting to join. Try again soon.";
export const ASKING_TEXT = "Waiting for the host to let you in...";

export type JoinDecision = "reclaim" | "admit" | "ask" | "locked" | "busy";

export interface JoinRequest { id: number; name: string; token: string; at: number }

export class CouchGuard {
  /** No new phones while locked (seated or allowed phones can still come back with their token). */
  private lockedNow = false;
  private readonly allowed = new Set<string>();
  private readonly kickedTokens = new Set<string>();
  private readonly asks: JoinRequest[] = [];

  get locked(): boolean { return this.lockedNow; }
  /** Returns the requests refused by locking (the caller tells those phones). */
  setLocked(locked: boolean): JoinRequest[] {
    this.lockedNow = locked;
    return locked ? this.asks.splice(0) : [];
  }

  /** Waiting requests, oldest first. */
  get requests(): readonly JoinRequest[] { return this.asks; }

  /** What to do with a join. `held`: the token matches a seated phone. An empty token never counts as held or allowed. */
  decide(token: string, held: boolean): JoinDecision {
    if (held && token && !this.kickedTokens.has(token)) return "reclaim";
    // a phone the host let in that dropped (a reload frees its seat before it asks again) is no new phone: locked or not
    if (token && this.allowed.has(token) && !this.kickedTokens.has(token)) return "admit";
    if (this.lockedNow) return "locked";
    if (this.asks.length >= MAX_ASKS) return "busy";
    return "ask";
  }

  /** Queue a request for the host (`now` in seconds). */
  ask(id: number, name: string, token: string, now: number): JoinRequest {
    const request = { id, name: name.slice(0, 20) || "Player", token, at: now };
    this.asks.push(request);
    return request;
  }

  /** The host said yes: the phone's token is remembered, so a dropped phone comes back without asking. */
  allow(id: number): JoinRequest | undefined {
    const request = this.take(id);
    if (request?.token) { this.allowed.add(request.token); this.kickedTokens.delete(request.token); }
    return request;
  }

  deny(id: number): JoinRequest | undefined { return this.take(id); }

  /** The phone left before an answer. */
  cancel(id: number): void { this.take(id); }

  /** Requests older than ASK_TIMEOUT_S, removed. */
  expire(now: number): JoinRequest[] {
    const old = this.asks.filter((r) => now - r.at > ASK_TIMEOUT_S);
    for (const r of old) this.take(r.id);
    return old;
  }

  /** The host removed this phone: its token no longer reclaims a seat or skips the question. */
  kicked(token: string): void {
    if (!token) return;
    this.allowed.delete(token);
    this.kickedTokens.add(token);
  }

  private take(id: number): JoinRequest | undefined {
    const n = this.asks.findIndex((r) => r.id === id);
    return n < 0 ? undefined : this.asks.splice(n, 1)[0];
  }
}

// ---------------------------------------------------------------------------
// End of couchGuard.ts
// ---------------------------------------------------------------------------
