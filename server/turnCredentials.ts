// ---------------------------------------------------------------------------
// turnCredentials.ts
// Purpose : Short-lived TURN credentials for relay-only voice, in the "TURN REST API" form coturn checks with
//           use-auth-secret / static-auth-secret: username "<expiry>:<id>", password base64(HMAC-SHA1(secret, user)).
//           The shared secret stays on the server; players only get credentials that expire.
// Usage   : const relay = turnRelayFromEnv(process.env, voiceId)  // undefined when no relay is configured
// Notes   : Env: YEET_TURN_URLS (comma list of turn:/turns: urls), YEET_TURN_SECRET, YEET_TURN_TTL (s, default 6 h),
//           YEET_VOICE_DIRECT=1 (LAN development only: no relay, voice links are direct).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { createHmac } from "node:crypto";
import { validVoiceRelay, type VoiceRelay } from "../src/net/voiceRelay";

export function turnCredential(secret: string, id: string, nowSec: number, ttlSec: number): { username: string; credential: string } {
  const username = `${Math.floor(nowSec + ttlSec)}:${id}`;
  return { username, credential: createHmac("sha1", secret).update(username).digest("base64") };
}

export function turnRelayFromEnv(env: NodeJS.ProcessEnv, id: string, nowSec = Date.now() / 1000): VoiceRelay | undefined {
  const urls = (env.YEET_TURN_URLS ?? "").split(",").map((u) => u.trim()).filter(Boolean);
  const secret = env.YEET_TURN_SECRET ?? "";
  if (urls.length && secret) {
    const relay = { urls, ...turnCredential(secret, id, nowSec, Number(env.YEET_TURN_TTL) || 6 * 3600) };
    return validVoiceRelay(relay) ? relay : undefined;
  }
  return env.YEET_VOICE_DIRECT === "1" ? { urls: [], username: "", credential: "", direct: true } : undefined;
}

// ---------------------------------------------------------------------------
// End of turnCredentials.ts
// ---------------------------------------------------------------------------
