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
import { cloudflareRelay, type Fetch } from "./cloudflareTurn";

export { cloudflareRelay, parseCloudflareIce } from "./cloudflareTurn";

type Env = Record<string, string | undefined>;

export const ttlOf = (env: Env) => Number(env.YEET_TURN_TTL) || 6 * 3600;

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
