// ---------------------------------------------------------------------------
// peerRelay.ts
// Purpose : Browser-hosted rooms (private codes, TV couch, phone pads) are WebRTC links between players. Without a
//           relay, every player in a room learns every other player's IP address (a streamer sharing a room code
//           would expose theirs). So on the public site every PeerJS peer is relay-only, through Cloudflare TURN,
//           with credentials from our TURN Worker (server/turnWorker.ts).
// Usage   : peerOptions().then((opts) => new Peer(id, opts), (err) => fail(err.message))
// Notes   : Fails closed on public hosts: no relay, no room (never a quiet fallback to direct links). Dev builds and
//           home-network pages (localhost, 192.168.x ...) connect directly, as before. VITE_YEET_TURN_URL overrides
//           the endpoint (builds hosted elsewhere, e.g. itch.io, need an absolute URL and their origin allowed in the
//           Worker). DEBUG: ?debug logs relay fetches on the "net" channel. docs/SECURITY_AUDIT.md.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { Log } from "../../core/log";
import { HUMAN_FAILED, humanToken } from "./humanCheck";
import { relayPeerOptions, validVoiceRelay, type VoiceRelay } from "../../net/voiceRelay";

export interface PeerSetup { config?: RTCConfiguration }

export const RELAY_FAILED = "Couldn’t reach the privacy relay, so the room wasn’t opened (it keeps your IP address hidden from other players). Check your connection and try again.";

const ENDPOINT = import.meta.env.VITE_YEET_TURN_URL || "/api/turn";
/** Turnstile site key (public): set, the relay asks for a human check first (humanCheck.ts). */
const SITE_KEY = import.meta.env.VITE_YEET_TURNSTILE_SITEKEY || "";
/** Credentials are fetched for 8 h; reuse them for an hour at most so a long session never holds stale ones. */
const REUSE_MS = 60 * 60 * 1000;

const homeNetwork = (host: string): boolean => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/.test(host);

/** True when this page must use the relay (the public site); false in dev and on home-network pages. */
export function relayRequired(dev: boolean, host: string, param: boolean): boolean {
  return param || (!dev && !homeNetwork(host));
}

let cached: { relay: VoiceRelay; at: number } | null = null;
let pending: Promise<VoiceRelay> | null = null;

export const ORIGIN_REFUSED = "The privacy relay doesn’t accept rooms from this page’s address yet, so the room wasn’t opened.";

/** Words for a 403 from the relay (server/turnWorker.ts): its address list or the human check refused. */
export function refusal(body: unknown): string {
  const answer = (body ?? {}) as { error?: unknown; why?: unknown };
  if (answer.error === "origin") return ORIGIN_REFUSED;
  return typeof answer.why === "string" && answer.why ? `${HUMAN_FAILED} (${answer.why})` : HUMAN_FAILED;
}

async function fetchRelay(): Promise<VoiceRelay> {
  if (cached && Date.now() - cached.at < REUSE_MS) return cached.relay;
  pending ??= (async () => {
    try {
      const headers: Record<string, string> = SITE_KEY ? { "X-Turnstile-Token": await humanToken(SITE_KEY) } : {};
      const res = await fetch(ENDPOINT, { cache: "no-store", headers, signal: AbortSignal.timeout(8000) });
      const body: unknown = await res.json().catch(() => null);
      if (res.status === 403) throw new Error(refusal(body));
      if (!validVoiceRelay(body) || body.direct) throw new Error(`relay answer ${res.status}`);
      cached = { relay: body, at: Date.now() };
      Log.debug("net", `relay credentials from ${ENDPOINT}`);
      return body;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

/** PeerJS options for a new peer: relay-only where required, direct otherwise. Rejects with RELAY_FAILED. */
export async function peerOptions(): Promise<PeerSetup> {
  if (typeof location === "undefined") return {}; // not a page (unit tests): nothing to relay
  const forced = new URLSearchParams(location.search).has("relay");
  if (!relayRequired(import.meta.env.DEV, location.hostname, forced)) return {};
  try {
    return relayPeerOptions(await fetchRelay());
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    Log.warn("net", `RELAY_UNAVAILABLE ${why}`);
    // the human check and an address refusal keep their own words; anything else is the general relay message
    throw new Error(why.startsWith(HUMAN_FAILED) || why === ORIGIN_REFUSED ? why : `${RELAY_FAILED} (${why})`);
  }
}

// ---------------------------------------------------------------------------
// End of peerRelay.ts
// ---------------------------------------------------------------------------
