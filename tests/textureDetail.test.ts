import { describe, expect, it } from "vitest";
import { cleanTextures, highTextures } from "../src/core/textureDetail";

describe("texture detail", () => {
  it("reads an unknown saved value as Auto", () => {
    expect(cleanTextures(undefined)).toBe("auto");
    expect(cleanTextures("4k")).toBe("auto");
    expect(cleanTextures("performance")).toBe("performance");
  });

  it("Auto is High on strong devices only", () => {
    expect(highTextures("auto", "high", 1)).toBe(true);
    expect(highTextures("auto", "ultra", 2)).toBe(true);
    for (const tier of ["medium", "low", "tv"] as const) expect(highTextures("auto", tier, 1)).toBe(false);
  });

  it("Auto drops to Performance in crowded split screen", () => {
    expect(highTextures("auto", "high", 3)).toBe(false);
    expect(highTextures("auto", "high", 4)).toBe(false);
  });

  it("Ultra (a dedicated card) keeps High in 4-way split screen", () => {
    expect(highTextures("auto", "ultra", 4)).toBe(true);
  });

  it("the player's own pick wins on any device", () => {
    expect(highTextures("high", "low", 4)).toBe(true);
    expect(highTextures("performance", "ultra", 1)).toBe(false);
  });
});
