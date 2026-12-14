// ---------------------------------------------------------------------------
// turnBudget.test.ts
// Purpose : The TURN spending cutoff stops credentials at the monthly limit, fails closed when it cannot see usage,
//           and the usage page needs the admin key.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { budgetVerdict, parseUsage, REFRESH_MS, STALE_MS, usageQuery, type Reading, type ReadingStore } from "../server/turnBudget";
import { handleTurn, type TurnWorkerEnv } from "../server/turnWorker";

const NOW = Date.UTC(2026, 11, 14, 12);
const env = { MONTHLY_LIMIT_GB: "900", ACCOUNT_ID: "acct", ANALYTICS_TOKEN: "atok" };
const answer = (bytes: number) => ({ data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: [{ sum: { egressBytes: bytes, ingressBytes: 0 } }] }] } } });

function memory(start: Reading | null = null): ReadingStore & { value: Reading | null } {
  const store = { value: start, get: async () => store.value, put: async (r: Reading) => { store.value = r; } };
  return store;
}
const analytics = (body: unknown, ok = true) => {
  let calls = 0;
  const fn = async () => { calls++; return { ok, status: ok ? 200 : 500, json: async () => body }; };
  return Object.assign(fn, { calls: () => calls });
};

describe("TURN spending cutoff", () => {
  it("allows under the limit and refuses at it", async () => {
    expect((await budgetVerdict(env, memory(), analytics(answer(100e9)), NOW)).allowed).toBe(true);
    const over = await budgetVerdict(env, memory(), analytics(answer(900e9)), NOW);
    expect(over.allowed).toBe(false);
    expect(over.reason).toMatch(/limit reached/);
  });

  it("is off without a limit, and refuses when it is set but cannot read usage", async () => {
    expect((await budgetVerdict({}, memory(), analytics(answer(5000e9)), NOW)).allowed).toBe(true);
    expect((await budgetVerdict({ MONTHLY_LIMIT_GB: "900" }, memory(), analytics(answer(0)), NOW)).allowed).toBe(false);
  });

  it("reuses a fresh reading, and a stale-but-recent one when the API fails", async () => {
    const api = analytics(answer(1e9));
    const store = memory({ bytes: 10e9, at: NOW - 60_000, month: "2026-12" });
    expect((await budgetVerdict(env, store, api, NOW)).usedGb).toBe(10);
    expect(api.calls()).toBe(0);
    const failing = analytics({ errors: [{ message: "unknown field" }] });
    const recent = await budgetVerdict(env, memory({ bytes: 10e9, at: NOW - REFRESH_MS - 1, month: "2026-12" }), failing, NOW);
    expect(recent.allowed).toBe(true);
    expect(recent.reason).toMatch(/unknown field/);
    const old = await budgetVerdict(env, memory({ bytes: 10e9, at: NOW - STALE_MS - 1, month: "2026-12" }), failing, NOW);
    expect(old.allowed).toBe(false);
  });

  it("starts each month afresh", async () => {
    const v = await budgetVerdict(env, memory({ bytes: 950e9, at: NOW - 60_000, month: "2026-11" }), analytics(answer(1e9)), NOW);
    expect(v.allowed).toBe(true);
    expect(v.usedGb).toBe(1);
  });

  it("builds only safe query names and sums the byte fields", () => {
    expect(() => usageQuery({ USAGE_DATASET: "x { evil }" })).toThrow();
    expect(parseUsage(answer(5), "callsTurnUsageAdaptiveGroups", ["egressBytes", "ingressBytes"])).toBe(5);
    expect(() => parseUsage({ data: { viewer: { accounts: [{}] } } }, "callsTurnUsageAdaptiveGroups", ["egressBytes"])).toThrow();
  });
});

describe("TURN Worker with the cutoff", () => {
  const worker: TurnWorkerEnv = { TURN_KEY_ID: "k", TURN_TOKEN: "t", ALLOWED_ORIGINS: "https://yeetpowder.com", ADMIN_KEY: "adm", ...env };
  const game = new Request("https://yeetpowder.com/api/turn", { headers: { Origin: "https://yeetpowder.com" } });

  it("pauses the relay past the limit without asking Cloudflare for credentials", async () => {
    let askedTurn = false;
    const fetchFn = (async (url: string) => {
      if (String(url).includes("graphql")) return new Response(JSON.stringify(answer(901e9)));
      askedTurn = true;
      return new Response("{}");
    }) as unknown as typeof fetch;
    const res = await handleTurn(game, worker, fetchFn, memory(), NOW);
    expect(res.status).toBe(503);
    expect(askedTurn).toBe(false);
  });

  it("shows usage only with the admin key", async () => {
    const fetchFn = (async () => new Response(JSON.stringify(answer(42e9)))) as unknown as typeof fetch;
    const page = (auth?: string) => new Request("https://yeetpowder.com/api/turn/usage", { headers: auth ? { Authorization: auth } : {} });
    expect((await handleTurn(page(), worker, fetchFn, memory(), NOW)).status).toBe(404);
    expect((await handleTurn(page("Bearer nope"), worker, fetchFn, memory(), NOW)).status).toBe(404);
    const ok = await handleTurn(page("Bearer adm"), worker, fetchFn, memory(), NOW);
    expect(await ok.json()).toMatchObject({ allowed: true, usedGb: 42 });
  });
});
