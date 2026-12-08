import { describe, expect, it } from "vitest";
import { LOADING_BAR, loadingShown } from "../src/shell/loadingBar";

describe("loading bar", () => {
  it("creeps while nothing is reported, short of full", () => {
    const early = loadingShown(0, 0, 1), later = loadingShown(early, 0, 5);
    expect(early).toBeGreaterThan(LOADING_BAR.start);
    expect(later).toBeGreaterThan(early);
    expect(loadingShown(later, 0, 600)).toBeLessThanOrEqual(LOADING_BAR.ceiling);
  });
  it("takes real progress when it is ahead and never goes back", () => {
    expect(loadingShown(0.1, 0.7, 1)).toBe(0.7);
    expect(loadingShown(0.7, 0.2, 1)).toBe(0.7);
  });
  it("fills once ready", () => expect(loadingShown(0.5, 1, LOADING_BAR.minSeconds)).toBe(1));
});
