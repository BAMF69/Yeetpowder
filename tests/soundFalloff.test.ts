import { describe, expect, it } from "vitest";
import { FALLOFF, falloffDb } from "../src/core/soundFalloff";

describe("falloffDb", () => {
  it("is full volume up close", () => {
    expect(falloffDb(0)).toBe(0);
    expect(falloffDb(FALLOFF.near)).toBe(0);
  });
  it("drops 6 dB per doubling of distance", () => {
    expect(falloffDb(FALLOFF.near * 2)).toBeCloseTo(-6.02, 1);
    expect(falloffDb(FALLOFF.near * 4)).toBeCloseTo(-12.04, 1);
  });
  it("is never quieter than the floor while audible", () => {
    expect(falloffDb(FALLOFF.cull)).toBe(FALLOFF.floorDb);
  });
  it("culls beyond range and bad input", () => {
    expect(falloffDb(FALLOFF.cull + 1)).toBe(-Infinity);
    expect(falloffDb(NaN)).toBe(-Infinity);
  });
});
