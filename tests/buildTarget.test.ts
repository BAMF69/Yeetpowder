// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
import { describe, expect, it } from "vitest";
import { OPENGAME, pageFullscreen } from "../src/core/buildTarget";

describe("buildTarget", () => {
  it("is not the OpenGame build under test (no VITE_TARGET)", () => {
    expect(OPENGAME).toBe(false);
  });
  it("offers fullscreen only where the browser allows it", () => {
    expect(pageFullscreen(true)).toBe(true);
    expect(pageFullscreen(false)).toBe(false);
  });
});
