/** The operators. "navy" is Vanguard's id, from when it was always dyed blue; its own colours are the default now. */
const BASES = {
  navy: { name: "Vanguard", color: "#6286d9" },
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
export type BaseOperatorId = keyof typeof BASES;

/**
 * The kit colours every operator can wear (team modes can assign them), tinted over the model's texture
 * (game/yeet/kitColor.ts). Navy, orange and green are the old Vanguard colourways' own values, which BAMF69 liked.
 * No kit means the model's own colours.
 */
export const KITS = {
  navy: { name: "Navy", color: "#6286d9" },
  orange: { name: "Orange", color: "#f3a36c" },
  green: { name: "Green", color: "#64d6b1" },
  pink: { name: "Pink", color: "#f28dc4" },
} as const;
export type KitId = keyof typeof KITS;
export const KIT_IDS = Object.keys(KITS) as KitId[];

/** An operator, alone or in a kit: "ninja", "ninja~orange". One string, so saves, the network and replays carry both. */
export type OperatorId = BaseOperatorId | `${BaseOperatorId}~${KitId}`;
export const baseOf = (id: OperatorId): BaseOperatorId => id.split("~")[0] as BaseOperatorId;
export const kitOf = (id: OperatorId): KitId | null => (id.split("~")[1] as KitId | undefined) ?? null;
export const withKit = (id: OperatorId, kit: KitId | null): OperatorId => kit ? `${baseOf(id)}~${kit}` : baseOf(id);

/** Every operator in every kit: its name, and the colour of the code-built figure when there is no art. */
export const OPERATORS = Object.fromEntries((Object.keys(BASES) as BaseOperatorId[]).flatMap((base) => [
  [base, BASES[base]],
  ...KIT_IDS.map((kit) => [`${base}~${kit}`, { name: `${BASES[base].name} · ${KITS[kit].name}`, color: KITS[kit].color }]),
])) as Record<OperatorId, { name: string; color: string }>;

/** The picker's lineup, in order (Camo Soldier and Field Survivor were retired but still load from old saves). */
export const OPERATOR_IDS: BaseOperatorId[] = (Object.keys(BASES) as BaseOperatorId[]).filter(
  (id) => id !== "camo-soldier" && id !== "field-survivor-4000",
);
/** The next or previous operator in the lineup, still wearing the same kit. */
export function stepOperator(id: OperatorId, d: number): OperatorId {
  const k = Math.max(0, OPERATOR_IDS.indexOf(baseOf(id)));
  return withKit(OPERATOR_IDS[(k + d + OPERATOR_IDS.length) % OPERATOR_IDS.length], kitOf(id));
}
/**
 * A bot's look (playtest 2026-12-08): an operator nobody else in the match is using, in a random kit or the
 * model's own colours (null). When every operator is taken it may repeat one. `rand` is 0..1 (Math.random).
 */
export function pickBotOperator(taken: readonly OperatorId[], rand: () => number = Math.random): OperatorId {
  const used = new Set(taken.map(baseOf));
  const free = OPERATOR_IDS.filter((id) => !used.has(id));
  const pool = free.length ? free : OPERATOR_IDS;
  const base = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  const kits: (KitId | null)[] = [null, ...KIT_IDS];
  return withKit(base, kits[Math.min(kits.length - 1, Math.floor(rand() * kits.length))]);
}
/** Vanguard's old colour operators, which are kits now. */
const LEGACY: Record<string, OperatorId> = { ember: "navy~orange", mint: "navy~green", violet: "navy~pink" };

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
  const wanted = typeof raw?.operator === "string" ? (Object.hasOwn(LEGACY, raw.operator) ? LEGACY[raw.operator] : raw.operator) : "navy";
  return { name: name || fallback, operator: Object.hasOwn(OPERATORS, wanted) ? wanted : "navy" };
}

/** Stable model whitelist shared by the picker and renderer, by base operator; Vanguard uses the original Tactical. */
export const OPERATOR_MODELS: Partial<Record<BaseOperatorId, string>> = {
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
