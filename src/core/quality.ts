// ---------------------------------------------------------------------------
// quality.ts
// Purpose : How hard the renderer works (tablet playtest 2026-11-28: "slow and choppy" on an old tablet). Picks a
//           starting quality from the device, then adapts the render resolution to the frame time while playing.
// Usage   : const q = pickQuality({ dpr, cores, memoryGb, touch, gpu: gpuClass(rendererString) }, params.get("quality"))
//           new WebGLRenderer({ antialias: q.antialias }); renderer.shadowMap.enabled = q.shadows
//           const scaler = new AdaptiveScale(q.pixelRatio); each frame: const r = scaler.frame(dt); if (r) setPixelRatio(r)
// Notes   : No DOM, no three (tests/quality.test.ts). Antialias is fixed when the renderer is made, so it is decided
//           once. Debug: the chosen tier is logged at startup (QUALITY ...), every resolution step too.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------

/** What kind of graphics chip the browser names (gpuClass): a dedicated card starts Auto on Ultra. */
export type GpuClass = "discrete" | "integrated" | "software" | "unknown";
export interface DeviceInfo { dpr: number; cores: number; memoryGb?: number; touch: boolean; gpu?: GpuClass; /** A streaming stick or TV box (Fire TV): starts on the TV tier. */ tv?: boolean; /** Viewport height in CSS pixels (TV tier sizes its render target from it). */ cssHeight?: number }
export const VIDEO_PRESETS = ["auto", "ultra", "high", "medium", "low"] as const;
export type VideoPreset = (typeof VIDEO_PRESETS)[number];
export type QualityTier = Exclude<VideoPreset, "auto"> | "tv";
export interface Quality { tier: QualityTier; pixelRatio: number; antialias: boolean; shadows: boolean }

export const QUALITY = {
  /** High: the sharpest the screen allows, capped (4x the pixels of 1x is already a lot). */
  highMaxRatio: 2,
  /** Low: one render pixel per CSS pixel, no antialiasing, no shadow map. */
  lowRatio: 1,
  /** Devices this small start Low: touch screens, or at most this much memory (GB), or at most this many CPU threads.
   *  Threads alone only count this low: Firefox's fingerprinting protection reports 2 and Brave randomizes them, so a
   *  higher bar dropped strong desktops to Low (2026-12-08). A dedicated graphics card overrides all three. */
  weakCores: 2,
  weakMemoryGb: 4,
  /** Adaptive resolution: average frame time (s) above `slow` steps down, below `fast` steps back up. */
  slow: 1 / 25,
  fast: 1 / 50,
  /** Seconds of frames averaged before a step; the step size; the lowest ratio it goes to. */
  window: 2,
  step: 0.15,
  floor: 0.6,
  /** TV tier (Fire TV and similar sticks): render this many lines tall and let the browser upscale; 30 fps cap;
   *  every lit material shades as Lambert (see cheapShading.ts). The adaptive floor is this fraction of the start. */
  tvLines: 540,
  tvFps: 30,
  tvFloorFraction: 0.7,
} as const;

/** True for Amazon Fire TV devices (model codes start AFT) and other obvious TV user agents. */
export function isTvAgent(ua: string): boolean {
  return /\bAFT[A-Z0-9]+\b/.test(ua) || /FireTV|Fire TV|SMART-TV|SmartTV|GoogleTV|Android TV|AndroidTV|BRAVIA|Tizen|Web0S/i.test(ua);
}

/** The starting quality. `override` is the ?quality= address flag ("high" or "low"); anything else means auto. */
/**
 * The graphics chip from the WebGL renderer string (UNMASKED_RENDERER_WEBGL, or RENDERER where the browser already
 * unmasks it). Software renderers come first (SwiftShader runs on the CPU), then the dedicated-card names. Browsers
 * that hide the chip return a generic string: "unknown", and Auto falls back to the CPU and memory signals.
 */
export function gpuClass(renderer: string): GpuClass {
  const r = renderer.toLowerCase();
  if (!r) return "unknown";
  if (/swiftshader|llvmpipe|softpipe|software|microsoft basic render/.test(r)) return "software";
  if (/nvidia|geforce|quadro|rtx|gtx|radeon (rx|pro|vii)|radeon\(tm\) (rx|pro)|\brx \d{3,4}|arc\(tm\) a\d|apple m\d (pro|max|ultra)/.test(r)) return "discrete";
  if (/intel|uhd|iris|radeon|vega|mali|adreno|powervr|apple|videocore|tegra/.test(r)) return "integrated";
  return "unknown";
}

export function pickQuality(d: DeviceInfo, override?: string | null): Quality {
  const discrete = d.gpu === "discrete";
  const weak = d.gpu === "software" || (!discrete && (d.touch || d.cores <= QUALITY.weakCores || (d.memoryGb !== undefined && d.memoryGb <= QUALITY.weakMemoryGb)));
  const preset = VIDEO_PRESETS.find((value) => value === override);
  const tier: QualityTier = override === "tv" ? "tv" : preset && preset !== "auto" ? preset : d.tv ? "tv" : weak ? "low" : discrete ? "ultra" : "high";
  if (tier === "tv") return { tier, pixelRatio: Math.min(d.dpr, QUALITY.tvLines / Math.max(1, d.cssHeight ?? 720)), antialias: false, shadows: false };
  const pixelRatio = {
    ultra: Math.min(d.dpr * 1.25, 2.5),
    high: Math.min(d.dpr, QUALITY.highMaxRatio),
    medium: Math.min(d.dpr * 0.85, 1.25),
    low: Math.min(override === "low" ? d.dpr * 0.7 : d.dpr, QUALITY.lowRatio),
  }[tier];
  const shadows = tier === "high" || tier === "ultra";
  return { tier, pixelRatio, antialias: shadows, shadows };
}

/**
 * Split screen draws the scene once per view, so a 2-4 view TV game asks the GPU for 2-4 times the work (TV couch
 * test 2026-11-29: a Fire TV struggled on every map but Shark Island with four views). Each view is also smaller on
 * screen, so it can render at a lower resolution than the screen without looking worse from the couch.
 * The factor the pixel ratio is multiplied by for this many views on this tier.
 */
export const SPLIT_SCALE = { high: [1, 1, 0.9, 0.8, 0.8], low: [1, 1, 0.85, 0.7, 0.7], tv: [1, 1, 0.9, 0.8, 0.8] } as const;
export function splitScale(views: number, tier: QualityTier): number {
  const t = SPLIT_SCALE[tier === "medium" ? "low" : tier === "ultra" ? "high" : tier];
  return t[Math.max(0, Math.min(t.length - 1, Math.round(views)))];
}

/**
 * Shared render settings (no DOM): main.ts sets `tier` and `lowDetail` from pickQuality; a split-screen world sets
 * `split` (splitScale); the frame loop multiplies the adaptive ratio by `split`. lowDetail: terrain draws with its
 * colour map only (no normal or roughness maps, a cheaper lit material): weak GPUs pay per pixel for those.
 */
export const renderBudget: { tier: QualityTier; split: number; lowDetail: boolean; /** What Auto picks on this device (the settings show "Auto (Ultra)"). */ autoTier: QualityTier } =
  { tier: "high", split: 1, lowDetail: false, autoTier: "high" };

/**
 * Adaptive resolution: averages frame times over QUALITY.window seconds, then steps the pixel ratio down when frames
 * are slow (never below QUALITY.floor) or back up toward the starting ratio when there is headroom.
 */
export class AdaptiveScale {
  ratio: number;
  private sum = 0;
  private frames = 0;
  constructor(readonly start: number, readonly floor: number = Math.min(QUALITY.floor, start)) { this.ratio = start; }

  /** Feed one frame's dt (s). Returns the new pixel ratio when it changes, else null. */
  frame(dt: number): number | null {
    this.sum += dt; this.frames++;
    if (this.sum < QUALITY.window) return null;
    const avg = this.sum / this.frames;
    this.sum = 0; this.frames = 0;
    const before = this.ratio;
    if (avg > QUALITY.slow) this.ratio = Math.max(this.floor, this.ratio - QUALITY.step);
    else if (avg < QUALITY.fast) this.ratio = Math.min(this.start, this.ratio + QUALITY.step);
    this.ratio = Math.round(this.ratio * 100) / 100;
    return this.ratio !== before ? this.ratio : null;
  }
}

// ---------------------------------------------------------------------------
// End of quality.ts
// ---------------------------------------------------------------------------
