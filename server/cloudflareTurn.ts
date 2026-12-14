// ---------------------------------------------------------------------------
// cloudflareTurn.ts
// Purpose : Asks Cloudflare Realtime TURN for relay credentials. No Node imports, so both the match server
//           (turnCredentials.ts) and the TURN Worker (turnWorker.ts, runs on Cloudflare) use it.
// Usage   : const relay = await cloudflareRelay({ YEET_CF_TURN_KEY_ID, YEET_CF_TURN_TOKEN, YEET_TURN_TTL }, fetch)
// Notes   : Throws when Cloudflare answers with an error; returns undefined when the answer holds no TURN server.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { validVoiceRelay, type VoiceRelay } from "../src/net/voiceRelay";

type Env = Record<string, string | undefined>;
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const ttlOf = (env: Env) => Number(env.YEET_TURN_TTL) || 6 * 3600;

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

// ---------------------------------------------------------------------------
// End of cloudflareTurn.ts
// ---------------------------------------------------------------------------
