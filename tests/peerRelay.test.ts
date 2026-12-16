// ---------------------------------------------------------------------------
// peerRelay.test.ts
// Purpose : Browser-hosted rooms must be relay-only on the public site, and the TURN Worker must hand credentials
//           only to the game's own pages, never leak its token, and fail closed.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { ORIGIN_REFUSED, refusal, relayRequired } from "../src/game/net/peerRelay";
import { HUMAN_FAILED } from "../src/game/net/humanCheck";
import { handleTurn, originAllowedFor, type TurnWorkerEnv } from "../server/turnWorker";

describe("relay policy for browser-hosted rooms", () => {
  it("requires the relay on public hosts only", () => {
    expect(relayRequired(false, "yeetpowder.com", false)).toBe(true);
    expect(relayRequired(false, "bamf69.itch.io", false)).toBe(true);
    expect(relayRequired(false, "192.168.1.20", false)).toBe(false);
    expect(relayRequired(false, "localhost", false)).toBe(false);
    expect(relayRequired(true, "yeetpowder.com", false)).toBe(false);
    expect(relayRequired(true, "localhost", true)).toBe(true);
  });
});

describe("TURN Worker", () => {
  const env: TurnWorkerEnv = { TURN_KEY_ID: "key1", TURN_TOKEN: "secret-token", ALLOWED_ORIGINS: "https://yeetpowder.com" };
  const ice = { iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" }] };
  const cf = (body: unknown, ok = true) => (async () => new Response(JSON.stringify(body), { status: ok ? 201 : 401 })) as unknown as typeof fetch;
  const get = (origin?: string, method = "GET") => new Request("https://yeetpowder.com/api/turn", { method, headers: origin ? { Origin: origin } : {} });

  it("checks the origin exactly", () => {
    expect(originAllowedFor("https://yeetpowder.com", env.ALLOWED_ORIGINS)).toBe(true);
    expect(originAllowedFor("https://yeetpowder.com.evil.example", env.ALLOWED_ORIGINS)).toBe(false);
    expect(originAllowedFor(null, env.ALLOWED_ORIGINS)).toBe(false);
  });

  it("gives the game's page TURN-only credentials and never the token", async () => {
    const res = await handleTurn(get("https://yeetpowder.com"), env, cf(ice));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://yeetpowder.com");
    const text = await res.text();
    expect(text).not.toContain("secret-token");
    expect(JSON.parse(text)).toEqual({ urls: ["turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" });
  });

  it("serves the game's own page, which sends no Origin on a same-origin GET", async () => {
    const own = (headers: Record<string, string>) => new Request("https://yeetpowder.com/api/turn", { headers });
    expect((await handleTurn(own({ "Sec-Fetch-Site": "same-origin" }), env, cf(ice))).status).toBe(200);
    expect((await handleTurn(own({ Referer: "https://yeetpowder.com/?make-room" }), env, cf(ice))).status).toBe(200);
    expect((await handleTurn(own({ "Sec-Fetch-Site": "cross-site", Referer: "https://yeetpowder.com/" }), env, cf(ice))).status).toBe(403);
    expect((await handleTurn(own({ "Sec-Fetch-Site": "none" }), env, cf(ice))).status).toBe(403);
    expect((await handleTurn(own({ Referer: "https://evil.example/" }), env, cf(ice))).status).toBe(403);
  });

  it("refuses other origins, other methods, rate-limited callers, and fails closed", async () => {
    expect((await handleTurn(get("https://evil.example"), env, cf(ice))).status).toBe(403);
    expect((await handleTurn(get(), env, cf(ice))).status).toBe(403);
    expect((await handleTurn(get("https://yeetpowder.com", "POST"), env, cf(ice))).status).toBe(405);
    expect((await handleTurn(get("https://yeetpowder.com", "OPTIONS"), env, cf(ice))).status).toBe(204);
    const limited = { ...env, TURN_LIMIT: { limit: async () => ({ success: false }) } };
    expect((await handleTurn(get("https://yeetpowder.com"), limited, cf(ice))).status).toBe(429);
    expect((await handleTurn(get("https://yeetpowder.com"), env, cf({}, false))).status).toBe(502);
    expect((await handleTurn(get("https://yeetpowder.com"), env, cf({ iceServers: [] }))).status).toBe(502);
  });
});

describe("human check (Turnstile) in the TURN Worker", () => {
  const env: TurnWorkerEnv = { TURN_KEY_ID: "k", TURN_TOKEN: "t", ALLOWED_ORIGINS: "https://yeetpowder.com", TURNSTILE_SECRET: "ts-secret" };
  const ice = { iceServers: [{ urls: ["turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" }] };
  const req = (token?: string) => new Request("https://yeetpowder.com/api/turn",
    { headers: { Origin: "https://yeetpowder.com", ...(token ? { "X-Turnstile-Token": token } : {}) } });
  const cloudflare = (verdict: Record<string, unknown>) => {
    const seen: string[] = [];
    const fn = (async (url: string, init?: RequestInit) => {
      seen.push(String(url));
      if (String(url).includes("siteverify")) {
        const form = init?.body as FormData;
        expect(form.get("secret")).toBe("ts-secret");
        return new Response(JSON.stringify(verdict));
      }
      return new Response(JSON.stringify(ice));
    }) as unknown as typeof fetch;
    return { fn, seen };
  };

  it("hands out credentials only after a passed check from the game's own site", async () => {
    const pass = cloudflare({ success: true, hostname: "yeetpowder.com" });
    expect((await handleTurn(req("tok"), env, pass.fn)).status).toBe(200);
    expect(pass.seen[0]).toContain("siteverify");
  });

  it("refuses a missing token, a failed check and a token solved on another site, without asking for credentials", async () => {
    for (const [token, verdict] of [[undefined, { success: true, hostname: "yeetpowder.com" }],
      ["tok", { success: false, "error-codes": ["invalid-input-response"] }],
      ["tok", { success: true, hostname: "evil.example" }]] as const) {
      const cf = cloudflare(verdict);
      const res = await handleTurn(req(token), env, cf.fn);
      expect(res.status).toBe(403);
      expect(cf.seen.some((u) => u.includes("rtc.live.cloudflare.com"))).toBe(false);
    }
  });
});

describe("refusal (the relay's 403, in words)", () => {
  it("names an address the relay does not list", () => {
    expect(refusal({ error: "origin" })).toBe(ORIGIN_REFUSED);
  });
  it("keeps the human check's reason", () => {
    expect(refusal({ error: "human check", why: "token from another site: x" })).toBe(`${HUMAN_FAILED} (token from another site: x)`);
  });
  it("falls back to the human check message on an unreadable answer", () => {
    expect(refusal(null)).toBe(HUMAN_FAILED);
  });
});
