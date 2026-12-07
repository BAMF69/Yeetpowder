// ---------------------------------------------------------------------------
// warmRules.ts
// Purpose : Whether the landing page warms up behind the title (src/game/warmStart.ts): not for deep links or
//           automation drives (they expect the plain menus), ?nowarm, or Save-Data / 2G connections (no background
//           downloads for a visitor who may only look). No DOM, no three: tests/warmStart.test.ts.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------

/** URL flags that go somewhere specific: the warm start stays out of their way. */
const DEEP_LINKS = ["play", "quick", "online", "room", "couch", "make-room", "drive", "nowarm", "lan", "mapview", "autoplay", "shadercheck", "tv", "pad"];

export interface WarmEnv {
  params: URLSearchParams;
  /** navigator.connection: Save-Data and the effective type, when the browser tells. */
  saveData?: boolean;
  effectiveType?: string;
  /** navigator.webdriver: automation (smoke, browser helpers) opts in with ?warm, so it never reaches the broker by accident. */
  automated?: boolean;
}

/** Whether to warm up behind the title. */
export function warmWanted(env: WarmEnv, explicit = false): boolean {
  if (DEEP_LINKS.some((k) => env.params.has(k) && !(explicit && k === "lan"))) return false;
  if (env.automated && !env.params.has("warm")) return false;
  if (!explicit && env.saveData) return false;
  if (!explicit && env.effectiveType && /(^|-)2g$/.test(env.effectiveType)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// End of warmRules.ts
// ---------------------------------------------------------------------------
