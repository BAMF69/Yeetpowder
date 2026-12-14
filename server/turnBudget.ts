// ---------------------------------------------------------------------------
// turnBudget.ts
// Purpose : A monthly spending cutoff for the TURN relay. Cloudflare bills relay traffic past 1,000 GB a month and has
//           no hard cap, so the TURN Worker checks this month's relay traffic in Cloudflare's analytics and stops
//           handing out credentials once it passes MONTHLY_LIMIT_GB. Online rooms then fail closed (offline play
//           still works, nobody's address is exposed) until the month turns over.
// Usage   : const verdict = await budgetVerdict(env, store, fetch, now)   // { allowed, usedGb, reason }
// Notes   : The analytics dataset and byte fields are settings
//           (USAGE_DATASET, USAGE_SUM_FIELDS). Defaults follow Cloudflare's TURN analytics page (2026-11-09 edition,
//           pasted by BAMF69): callsTurnUsageAdaptiveGroups, sum { egressBytes ingressBytes }, filtered by date_geq /
//           date_leq. Check on deploy with GET /api/turn/usage (docs/DEPLOY_SERVER.md). The reading is cached 10 minutes;
//           if it cannot be refreshed, the last good one is used for up to 24 h, then credentials stop (fail closed).
//           Credentials already handed out keep working until they expire (TURN_TTL), so the cutoff is a little late.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

export interface BudgetEnv {
  /** Unset: no cutoff. */
  MONTHLY_LIMIT_GB?: string;
  ACCOUNT_ID?: string;
  /** API token with Account Analytics: Read only. */
  ANALYTICS_TOKEN?: string;
  USAGE_DATASET?: string;
  USAGE_SUM_FIELDS?: string;
}

/** Where the last reading is kept between requests (the Worker uses its Cache API). */
export interface ReadingStore {
  get(): Promise<Reading | null>;
  put(reading: Reading): Promise<void>;
}
export interface Reading { bytes: number; at: number; month: string }
export interface Verdict { allowed: boolean; usedGb: number | null; reason: string }

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const REFRESH_MS = 10 * 60 * 1000;
export const STALE_MS = 24 * 60 * 60 * 1000;
const GB = 1e9;
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,80}$/;

export const monthOf = (now: number): string => new Date(now).toISOString().slice(0, 7);
const monthStart = (now: number): string => `${monthOf(now)}-01`;
const today = (now: number): string => new Date(now).toISOString().slice(0, 10);

export function usageQuery(env: BudgetEnv): { query: string; fields: string[]; dataset: string } {
  const dataset = env.USAGE_DATASET || "callsTurnUsageAdaptiveGroups";
  const fields = (env.USAGE_SUM_FIELDS || "egressBytes,ingressBytes").split(",").map((f) => f.trim()).filter(Boolean);
  for (const name of [dataset, ...fields]) if (!NAME.test(name)) throw new Error(`bad analytics name: ${name}`);
  // No dimensions: one row summed over the whole range (this month, both directions counted: the safe side).
  const query = `query($account: String!, $start: Date!, $end: Date!) { viewer { accounts(filter: { accountTag: $account }) {
    ${dataset}(limit: 1, filter: { date_geq: $start, date_leq: $end }) { sum { ${fields.join(" ")} } } } } }`;
  return { query, fields, dataset };
}

/** Sums the configured byte fields; throws with Cloudflare's own error text when the query was refused. */
export function parseUsage(body: unknown, dataset: string, fields: string[]): number {
  const b = body as { errors?: Array<{ message?: string }> | null; data?: { viewer?: { accounts?: Array<Record<string, unknown>> } } };
  if (b?.errors?.length) throw new Error(`analytics: ${b.errors.map((e) => e.message).join("; ")}`);
  const rows = b?.data?.viewer?.accounts?.[0]?.[dataset];
  if (!Array.isArray(rows)) throw new Error(`analytics: no ${dataset} in the answer`);
  let total = 0;
  for (const row of rows as Array<{ sum?: Record<string, unknown> }>) {
    for (const field of fields) {
      const value = Number(row.sum?.[field] ?? 0);
      if (!Number.isFinite(value)) throw new Error(`analytics: ${field} is not a number`);
      total += value;
    }
  }
  return total;
}

export async function readUsage(env: BudgetEnv, fetchFn: Fetch, now: number): Promise<number> {
  const { query, fields, dataset } = usageQuery(env);
  const res = await fetchFn("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { account: env.ACCOUNT_ID, start: monthStart(now), end: today(now) } }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok && !(body as { errors?: unknown } | null)?.errors) throw new Error(`analytics answered ${res.status}`);
  return parseUsage(body, dataset, fields);
}

/**
 * Pseudocode:
 *   no limit set -> allowed
 *   limit set but no account or token -> refused (a cutoff that cannot see usage must not pretend)
 *   reading from this month and under 10 min old -> use it; else ask the analytics API and keep the answer
 *   asking failed -> use the last reading if under 24 h old and from this month; else refused
 *   used >= limit -> refused
 */
export async function budgetVerdict(env: BudgetEnv, store: ReadingStore, fetchFn: Fetch, now: number): Promise<Verdict> {
  const limit = Number(env.MONTHLY_LIMIT_GB);
  if (!env.MONTHLY_LIMIT_GB || !(limit > 0)) return { allowed: true, usedGb: null, reason: "no limit set" };
  if (!env.ACCOUNT_ID || !env.ANALYTICS_TOKEN) return { allowed: false, usedGb: null, reason: "limit set but ACCOUNT_ID or ANALYTICS_TOKEN missing" };
  const month = monthOf(now);
  let reading = await store.get().catch(() => null);
  if (reading && reading.month !== month) reading = null;
  let note = "";
  if (!reading || now - reading.at > REFRESH_MS) {
    try {
      const fresh: Reading = { bytes: await readUsage(env, fetchFn, now), at: now, month };
      await store.put(fresh).catch(() => {});
      reading = fresh;
    } catch (error) {
      note = ` (refresh failed: ${error instanceof Error ? error.message : String(error)})`;
      if (!reading || now - reading.at > STALE_MS) return { allowed: false, usedGb: null, reason: `usage unknown${note}` };
    }
  }
  const usedGb = reading.bytes / GB;
  return usedGb >= limit
    ? { allowed: false, usedGb, reason: `monthly limit reached: ${usedGb.toFixed(1)} of ${limit} GB${note}` }
    : { allowed: true, usedGb, reason: `${usedGb.toFixed(1)} of ${limit} GB used this month${note}` };
}

// ---------------------------------------------------------------------------
// End of turnBudget.ts
// ---------------------------------------------------------------------------
