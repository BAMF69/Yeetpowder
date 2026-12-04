export const OPERATORS = {
  navy: { name: "Vanguard", color: "#6286d9" },
  ember: { name: "Ember", color: "#f3a36c" },
  mint: { name: "Riptide", color: "#64d6b1" },
  violet: { name: "Spectre", color: "#c18df2" },
  "alien-t-pose": { name: "Alien", color: "#d0dae6" },
  "camo-soldier": { name: "Camo Soldier", color: "#d0dae6" },
  "field-survivor-4000": { name: "Field Survivor", color: "#d0dae6" },
  "ninja": { name: "Ninja", color: "#d0dae6" },
  "samurai-titan": { name: "Viking", color: "#d0dae6" },
  "samurai-warrior": { name: "Samurai", color: "#d0dae6" },
  "shadow-vanguard": { name: "Black Ops", color: "#d0dae6" },
  "soldier": { name: "Soldier", color: "#d0dae6" },
  "t-pose-robot": { name: "Robot", color: "#d0dae6" },
  "tactical-operator": { name: "Tactical Operator", color: "#d0dae6" },
  "tactical-shadow-4000": { name: "Black Widow", color: "#d0dae6" },
} as const;
export type OperatorId = keyof typeof OPERATORS;
export interface PlayerProfile { name: string; operator: OperatorId }
/**
 * Names nobody may take, compared case-blind after NFKC and lookalike folding (SECURITY_AUDIT.md finding 7): staff
 * impersonation. Add words here (lower case, letters and digits only); a match gives the seat's fallback name.
 */
export const RESERVED_NAMES: readonly string[] = ["admin", "administrator", "moderator", "mod", "server", "system",
  "yeetpowder", "official", "staff", "support", "developer", "dev"];
/** Words a name may not contain anywhere (same folding). Empty by default: BAMF69 fills it before public release. */
export const BLOCKED_WORDS: readonly string[] = [];

/** Cyrillic and Greek letters that look like Latin ones, folded so "АDMIN" (Cyrillic A) still matches "admin". */
const LOOKALIKE: Record<string, string> = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x",
  "і": "i", "ј": "j", "ѕ": "s", "к": "k", "м": "m", "т": "t", "в": "b", "н": "h", "α": "a", "ο": "o", "ρ": "p",
  "ε": "e", "ι": "i", "κ": "k", "ν": "v", "τ": "t", "υ": "u", "χ": "x" };
const fold = (name: string) => [...name.toLowerCase()].map((c) => LOOKALIKE[c] ?? c).join("")
  .replace(/0/g, "o").replace(/[1l|]/g, "i").replace(/3/g, "e").replace(/[4@]/g, "a").replace(/5/g, "s").replace(/7/g, "t")
  .replace(/[^a-z0-9]/g, "");
const foldReserved = RESERVED_NAMES.map(fold), foldBlocked = BLOCKED_WORDS.map(fold).filter(Boolean);
/** Latin letters mixed with Cyrillic or Greek in one name: almost always a disguise, never needed for a real name. */
const MIXED_SCRIPT = (n: string) => /[A-Za-z]/.test(n) && /[\u0370-\u03ff\u0400-\u04ff]/.test(n);

/** True when a cleaned name may be shown to others. */
export function nameAllowed(name: string): boolean {
  const f = fold(name);
  return !MIXED_SCRIPT(name) && !foldReserved.includes(f) && !foldBlocked.some((w) => f.includes(w));
}

export function playerProfile(raw?: Partial<PlayerProfile>, fallback = "Player"): PlayerProfile {
  const cleaned = typeof raw?.name === "string" ? raw.name.normalize("NFKC").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 20) : "";
  const name = cleaned && nameAllowed(cleaned) ? cleaned : "";
  return { name: name || fallback, operator: raw?.operator && Object.hasOwn(OPERATORS, raw.operator) ? raw.operator : "navy" };
}

/** Stable model whitelist shared by the picker and renderer; legacy colors use the original Tactical. */
export const OPERATOR_MODELS: Partial<Record<OperatorId, string>> = {
  "alien-t-pose": "alien-t-pose.glb",
  "camo-soldier": "camo-soldier.glb",
  "field-survivor-4000": "field-survivor-4000.glb",
  "ninja": "ninja.glb",
  "samurai-titan": "samurai-titan.glb",
  "samurai-warrior": "samurai-warrior.glb",
  "shadow-vanguard": "shadow-vanguard.glb",
  "soldier": "soldier.glb",
  "t-pose-robot": "t-pose-robot.glb",
  "tactical-operator": "tactical-operator.glb",
  "tactical-shadow-4000": "tactical-shadow-4000.glb",
};
