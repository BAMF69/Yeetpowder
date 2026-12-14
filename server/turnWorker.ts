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
import { verifyTurnstile } from "./turnstile";
import { budgetVerdict, type BudgetEnv, type Reading, type ReadingStore } from "./turnBudget";

export interface TurnWorkerEnv extends BudgetEnv {
  /** Turnstile secret key (the human check). Set: credentials need a passed check; unset: no check. */
  TURNSTILE_SECRET?: string;
  /** Secret for GET /api/turn/usage (header "Authorization: Bearer <ADMIN_KEY>"); unset: that page is off. */
  ADMIN_KEY?: string;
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

/**
 * The page a request came from. Browsers send no Origin on a same-origin GET, which is what the game on the
 * Worker's own domain makes, so fall back to Sec-Fetch-Site, then (older browsers) the Referer.
 */
export function pageOrigin(request: Request): string | null {
  const sent = request.headers.get("Origin");
  if (sent) return sent;
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin" ? new URL(request.url).origin : null;
  try { return new URL(request.headers.get("Referer") ?? "").origin; } catch { return null; }
}

function json(body: unknown, status: number, origin: string | null): Response {
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (origin) Object.assign(headers, { "Access-Control-Allow-Origin": origin, Vary: "Origin" });
  return new Response(JSON.stringify(body), { status, headers });
}

/** The last usage reading, kept in the Worker's cache between requests (no extra binding needed). */
export function cacheStore(): ReadingStore {
  const key = new Request("https://turn-usage.invalid/reading");
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  return {
    async get() { const hit = await cache?.match(key); return hit ? (await hit.json()) as Reading : null; },
    async put(reading) { await cache?.put(key, new Response(JSON.stringify(reading), { headers: { "Cache-Control": "max-age=172800" } })); },
  };
}

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function handleTurn(request: Request, env: TurnWorkerEnv, fetchFn: typeof fetch = fetch,
  store: ReadingStore = cacheStore(), now = Date.now()): Promise<Response> {
  const budgetFetch = fetchFn as unknown as Parameters<typeof budgetVerdict>[2];
  if (new URL(request.url).pathname.endsWith("/usage")) {
    // For BAMF69's deploy check: what the cutoff reads. Needs the admin key; never reachable from the game.
    const auth = request.headers.get("Authorization") ?? "";
    if (!env.ADMIN_KEY || !sameSecret(auth, `Bearer ${env.ADMIN_KEY}`)) return json({ error: "not found" }, 404, null);
    return json(await budgetVerdict(env, store, budgetFetch, now), 200, null);
  }
  const origin = pageOrigin(request);
  if (!originAllowedFor(origin, env.ALLOWED_ORIGINS ?? "")) return json({ error: "origin" }, 403, null);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "X-Turnstile-Token", "Access-Control-Max-Age": "86400", Vary: "Origin" } });
  }
  if (request.method !== "GET") return json({ error: "method" }, 405, origin);
  if (env.TURN_LIMIT) {
    const { success } = await env.TURN_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
    if (!success) return json({ error: "slow down" }, 429, origin);
  }
  if (env.TURNSTILE_SECRET) {
    const hosts = (env.ALLOWED_ORIGINS ?? "").split(",").map((o) => { try { return new URL(o.trim()).hostname; } catch { return ""; } }).filter(Boolean);
    const human = await verifyTurnstile(env.TURNSTILE_SECRET, request.headers.get("X-Turnstile-Token"),
      request.headers.get("CF-Connecting-IP"), hosts, fetchFn as unknown as Parameters<typeof verifyTurnstile>[4]);
    if (!human.ok) return json({ error: "human check", why: human.why }, 403, origin);
  }
  const budget = await budgetVerdict(env, store, budgetFetch, now);
  if (!budget.allowed) {
    console.warn(`TURN credentials withheld: ${budget.reason}`);
    return json({ error: "relay paused" }, 503, origin);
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
