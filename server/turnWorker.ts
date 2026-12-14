// ---------------------------------------------------------------------------
// turnWorker.ts
// Purpose : A Cloudflare Worker that hands the game short-lived Cloudflare TURN credentials, so browser-hosted
//           rooms (private codes, TV couch, phone pads) connect only through Cloudflare's relay and players never
//           see each other's IP addresses. The TURN API token lives only in the Worker's secrets.
// Usage   : deployed from cloudflare/turn-worker/ (docs/DEPLOY_SERVER.md "Privacy relay for code rooms");
//           the game calls GET <route>/api/turn and gets { urls, username, credential } (src/game/net/peerRelay.ts)
// Notes   : Only pages from ALLOWED_ORIGINS get credentials (a browser check; scripts can fake Origin, so also
//           set the rate limit and a usage alert). Credentials expire after TURN_TTL seconds.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { cloudflareRelay } from "./cloudflareTurn";

export interface TurnWorkerEnv {
  TURN_KEY_ID: string;
  TURN_TOKEN: string;
  /** Comma-separated page origins, e.g. "https://yeetpowder.com,https://www.yeetpowder.com". */
  ALLOWED_ORIGINS: string;
  TURN_TTL?: string;
  /** Optional Workers rate-limit binding (wrangler.toml); missing means no per-address limit. */
  TURN_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export function originAllowedFor(origin: string | null, allowed: string): boolean {
  if (!origin) return false;
  return allowed.split(",").map((o) => o.trim()).filter(Boolean).includes(origin);
}

function json(body: unknown, status: number, origin: string | null): Response {
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (origin) Object.assign(headers, { "Access-Control-Allow-Origin": origin, Vary: "Origin" });
  return new Response(JSON.stringify(body), { status, headers });
}

export async function handleTurn(request: Request, env: TurnWorkerEnv, fetchFn: typeof fetch = fetch): Promise<Response> {
  const origin = request.headers.get("Origin");
  if (!originAllowedFor(origin, env.ALLOWED_ORIGINS ?? "")) return json({ error: "origin" }, 403, null);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400", Vary: "Origin" } });
  }
  if (request.method !== "GET") return json({ error: "method" }, 405, origin);
  if (env.TURN_LIMIT) {
    const { success } = await env.TURN_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
    if (!success) return json({ error: "slow down" }, 429, origin);
  }
  try {
    const relay = await cloudflareRelay({ YEET_CF_TURN_KEY_ID: env.TURN_KEY_ID, YEET_CF_TURN_TOKEN: env.TURN_TOKEN, YEET_TURN_TTL: env.TURN_TTL },
      fetchFn as unknown as Parameters<typeof cloudflareRelay>[1]);
    if (!relay) return json({ error: "no relay" }, 502, origin);
    return json({ urls: relay.urls, username: relay.username, credential: relay.credential }, 200, origin);
  } catch (error) {
    console.error("TURN credentials failed:", error instanceof Error ? error.message : error);
    return json({ error: "relay unavailable" }, 502, origin);
  }
}

export default { fetch: (request: Request, env: TurnWorkerEnv) => handleTurn(request, env) };

// ---------------------------------------------------------------------------
// End of turnWorker.ts
// ---------------------------------------------------------------------------
