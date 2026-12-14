// ---------------------------------------------------------------------------
// turnCredentials.ts
// Purpose : Short-lived TURN credentials for relay-only voice, one set per seat. Two providers:
//           - Cloudflare Realtime TURN (release): the server asks Cloudflare's API with a key only it holds.
//           - coturn (self-hosted): "TURN REST API" form, username "<expiry>:<id>", HMAC-SHA1 with the shared secret.
// Usage   : const relay = await relayFor(process.env, voiceId)  // undefined when none is configured or the API failed
// Notes   : Env (Cloudflare): YEET_CF_TURN_KEY_ID, YEET_CF_TURN_TOKEN. Env (coturn): YEET_TURN_URLS (comma list of
//           turn:/turns: urls), YEET_TURN_SECRET. Both: YEET_TURN_TTL (s, default 6 h). YEET_VOICE_DIRECT=1 is LAN
//           development only (no relay, voice links are direct). Failures leave voice off (fail closed).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { createHmac } from "node:crypto";
import { validVoiceRelay, type VoiceRelay } from "../src/net/voiceRelay";

type Env = Record<string, string | undefined>;
type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const ttlOf = (env: Env) => Number(env.YEET_TURN_TTL) || 6 * 3600;

/** True when some relay (or the LAN direct override) is set up, so voice opt-in may be offered. */
export function relayConfigured(env: Env): boolean {
  return Boolean((env.YEET_CF_TURN_KEY_ID && env.YEET_CF_TURN_TOKEN) || (env.YEET_TURN_URLS && env.YEET_TURN_SECRET) ||
    env.YEET_VOICE_DIRECT === "1");
}

export function turnCredential(secret: string, id: string, nowSec: number, ttlSec: number): { username: string; credential: string } {
  const username = `${Math.floor(nowSec + ttlSec)}:${id}`;
  return { username, credential: createHmac("sha1", secret).update(username).digest("base64") };
}

/** coturn relay from env (synchronous), or the LAN direct override, or undefined. */
export function turnRelayFromEnv(env: Env, id: string, nowSec = Date.now() / 1000): VoiceRelay | undefined {
  const urls = (env.YEET_TURN_URLS ?? "").split(",").map((u) => u.trim()).filter(Boolean);
  const secret = env.YEET_TURN_SECRET ?? "";
  if (urls.length && secret) {
    const relay = { urls, ...turnCredential(secret, id, nowSec, ttlOf(env)) };
    return validVoiceRelay(relay) ? relay : undefined;
  }
  return env.YEET_VOICE_DIRECT === "1" ? { urls: [], username: "", credential: "", direct: true } : undefined;
}

/**
 * Reads Cloudflare's answer. It has come in two shapes: { iceServers: [{ urls, username, credential }, ...] }
 * (generate-ice-servers) and { iceServers: { urls, username, credential } } (generate). STUN urls are dropped:
 * a relay-only client never uses them. (verify the shape against the live API on the first deploy)
 */
export function parseCloudflareIce(body: unknown): VoiceRelay | undefined {
  const raw = (body as { iceServers?: unknown } | null)?.iceServers;
  const list = (Array.isArray(raw) ? raw : raw ? [raw] : []) as Array<{ urls?: unknown; username?: unknown; credential?: unknown }>;
  for (const server of list) {
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter((u): u is string => typeof u === "string" && /^turns?:/.test(u));
    const relay = { urls: urls.slice(0, 4), username: server.username, credential: server.credential };
    if (validVoiceRelay(relay)) return relay;
  }
  return undefined;
}

export async function cloudflareRelay(env: Env, fetchFn: Fetch): Promise<VoiceRelay | undefined> {
  const keyId = env.YEET_CF_TURN_KEY_ID ?? "";
  if (!/^[\w-]{1,128}$/.test(keyId) || !env.YEET_CF_TURN_TOKEN) return undefined;
  const res = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.YEET_CF_TURN_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl: ttlOf(env) }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Cloudflare TURN answered ${res.status}`);
  return parseCloudflareIce(await res.json());
}

/** One seat's relay: Cloudflare if configured, else coturn, else the LAN override. Never throws. */
export async function relayFor(env: Env, id: string, fetchFn: Fetch = fetch as unknown as Fetch): Promise<VoiceRelay | undefined> {
  if (env.YEET_CF_TURN_KEY_ID && env.YEET_CF_TURN_TOKEN) {
    try {
      return await cloudflareRelay(env, fetchFn);
    } catch (error) {
      console.error("[duel] voice relay: could not get Cloudflare TURN credentials", error instanceof Error ? error.message : error);
      return undefined;
    }
  }
  return turnRelayFromEnv(env, id);
}

// ---------------------------------------------------------------------------
// End of turnCredentials.ts
// ---------------------------------------------------------------------------
