import { describe, expect, it } from "vitest";
import { AdaptiveScale, isTvAgent, pickQuality, QUALITY } from "../src/core/quality";

describe("render quality", () => {
  it("tablets and small machines start Low: 1x pixels, no antialias, no shadows", () => {
    expect(pickQuality({ dpr: 2, cores: 8, touch: true })).toEqual({ tier: "low", pixelRatio: 1, antialias: false, shadows: false });
    expect(pickQuality({ dpr: 2, cores: 4, touch: false }).tier).toBe("low");
    expect(pickQuality({ dpr: 1, cores: 8, memoryGb: 2, touch: false }).tier).toBe("low");
  });
  it("a desktop starts High, capped at 2x", () => {
    expect(pickQuality({ dpr: 3, cores: 12, memoryGb: 16, touch: false })).toEqual({ tier: "high", pixelRatio: 2, antialias: true, shadows: true });
  });
  it("?quality= overrides either way; junk means auto", () => {
    expect(pickQuality({ dpr: 2, cores: 2, touch: true }, "high").tier).toBe("high");
    expect(pickQuality({ dpr: 2, cores: 16, touch: false }, "low").tier).toBe("low");
    expect(pickQuality({ dpr: 2, cores: 16, touch: false }, "unknown").tier).toBe("high");
    const device = { dpr: 1, cores: 16, touch: false };
    expect(["ultra", "high", "medium", "low"].map((preset) => pickQuality(device, preset).pixelRatio)).toEqual([1.25, 1, 0.85, 0.7]);
  });
  it("slow frames step the resolution down to the floor, fast frames back up to the start", () => {
    const s = new AdaptiveScale(1);
    const feed = (dt: number, seconds: number) => { let last: number | null = null; for (let t = 0; t < seconds; t += dt) last = s.frame(dt) ?? last; return last; };
    feed(1 / 15, QUALITY.window + 0.1);
    expect(s.ratio).toBeCloseTo(1 - QUALITY.step);
    feed(1 / 15, 30);
    expect(s.ratio).toBe(QUALITY.floor);
    feed(1 / 60, 60);
    expect(s.ratio).toBe(1);
  });
  it("Fire TV starts on the TV tier: 540 lines, no antialias, no shadows; ?quality=tv forces it", () => {
    expect(isTvAgent("Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7633) AppleWebKit/537.36 Silk/120")).toBe(true);
    expect(isTvAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130")).toBe(false);
    expect(pickQuality({ dpr: 1, cores: 4, touch: false, tv: true, cssHeight: 1080 })).toEqual({ tier: "tv", pixelRatio: 0.5, antialias: false, shadows: false });
    expect(pickQuality({ dpr: 1, cores: 4, touch: false, tv: true, cssHeight: 720 }).pixelRatio).toBe(0.75);
    expect(pickQuality({ dpr: 2, cores: 16, touch: false, cssHeight: 900 }, "tv").tier).toBe("tv");
  });
  it("a custom floor (TV tier) holds", () => {
    const s = new AdaptiveScale(0.5, 0.35);
    for (let t = 0; t < 60; t += 1 / 10) s.frame(1 / 10);
    expect(s.ratio).toBeCloseTo(0.35);
  });
  it("steady middling frames leave it alone", () => {
    const s = new AdaptiveScale(1);
    for (let t = 0; t < 10; t += 1 / 33) expect(s.frame(1 / 33)).toBeNull();
  });
});
