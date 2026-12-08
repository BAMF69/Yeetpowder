// ---------------------------------------------------------------------------
// operatorDetail.ts
// Purpose : Which operator model a figure wears: the classic low-res rig or the HD remesh on the same skeleton
//           (docs/HD_OPERATOR_HANDOFF.md). The player picks Auto / HD / Standard (display.operator_detail, an
//           extra settings key the loader keeps); Auto means HD only on the high and ultra render tiers, so phones, weak
//           laptops and TV sticks never download HD files. With HD on, a figure wears HD only up close, with a
//           hysteresis band and a minimum dwell so it never flickers between the two at the boundary.
// Usage   : hdAllowed(cleanDetail(settings.display.operator_detail), renderBudget.tier)
//           lod.pick(distanceMetres, dt) -> "hd" | "low"
// Notes   : No three, no DOM (tests/operatorDetail.test.ts). Tunables in OPERATOR_DETAIL.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-06
// ---------------------------------------------------------------------------
import type { QualityTier } from "./quality";

export const DETAIL_CHOICES = ["auto", "hd", "standard"] as const;
export type DetailChoice = (typeof DETAIL_CHOICES)[number];
export type Detail = "hd" | "low";

export const OPERATOR_DETAIL = {
  /** Closer than this (m) a low figure steps up to HD. */
  hdNear: 12,
  /** Farther than this (m) an HD figure steps down. The 4 m gap is the hysteresis band. */
  lowFar: 16,
  /** Seconds a figure keeps a level before it may change again (a figure strafing on the edge). */
  dwell: 1.5,
} as const;

/** A saved value made safe: anything unknown is Auto. */
export function cleanDetail(v: unknown): DetailChoice {
  return (DETAIL_CHOICES as readonly unknown[]).includes(v) ? (v as DetailChoice) : "auto";
}

/** True when HD models may load at all. */
export function hdAllowed(choice: DetailChoice, tier: QualityTier): boolean {
  return choice === "hd" || (choice === "auto" && (tier === "high" || tier === "ultra"));
}

/** Per-figure distance switch. Starts on whatever the first distance says, without waiting for dwell. */
export class DetailLod {
  level: Detail | null = null;
  private held = 0;
  pick(distance: number, dt: number, allowed: boolean): Detail {
    if (!allowed) { this.level = "low"; this.held = 0; return "low"; }
    this.held += dt;
    if (this.level === null) { this.level = distance < OPERATOR_DETAIL.lowFar ? "hd" : "low"; this.held = 0; return this.level; }
    if (this.held < OPERATOR_DETAIL.dwell) return this.level;
    const next: Detail = this.level === "low" ? (distance < OPERATOR_DETAIL.hdNear ? "hd" : "low") : (distance > OPERATOR_DETAIL.lowFar ? "low" : "hd");
    if (next !== this.level) { this.level = next; this.held = 0; }
    return this.level;
  }
}
