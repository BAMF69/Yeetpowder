// ---------------------------------------------------------------------------
// textureDetail.ts
// Purpose : Which surface textures the rooms wear: the 512 px painted-style images (High) or the 128 px ones painted
//           in code (Performance, game/yeet/paint.ts). The player picks Auto / High / Performance (display.textures,
//           an extra settings key the loader keeps). Auto means High on the ultra tier, and on the high tier with
//           fewer than TEXTURE_DETAIL.crowdedViews split-screen views.
// Usage   : highTextures(cleanTextures(settings.display.textures), renderBudget.tier, views)
// Notes   : No three, no DOM (tests/textureDetail.test.ts).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-08
// ---------------------------------------------------------------------------
import type { QualityTier } from "./quality";

export const TEXTURE_CHOICES = ["auto", "high", "performance"] as const;
export type TextureChoice = (typeof TEXTURE_CHOICES)[number];

export const TEXTURE_DETAIL = {
  /** Auto on the high tier drops to Performance from this many split-screen views (ultra, a dedicated card, keeps High). */
  crowdedViews: 3,
} as const;

/** A saved value made safe: anything unknown is Auto. */
export function cleanTextures(v: unknown): TextureChoice {
  return (TEXTURE_CHOICES as readonly unknown[]).includes(v) ? (v as TextureChoice) : "auto";
}

/** True when the High images may load and show. A player who picked High gets it on any device. */
export function highTextures(choice: TextureChoice, tier: QualityTier, views: number): boolean {
  if (choice !== "auto") return choice === "high";
  return tier === "ultra" || (tier === "high" && views < TEXTURE_DETAIL.crowdedViews);
}
