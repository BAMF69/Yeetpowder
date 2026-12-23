// Pickup rarity (pickups.ts): every weapon has a tier, and rarer tiers get a bigger show.
import { describe, expect, it } from "vitest";
import { beamStrength, RARITY, TIERS } from "../src/game/yeet/pickups";
import { TUNING } from "../src/core/yeet/tuning";

describe("pickup rarity", () => {
  it("rates every weapon and the health pack", () => {
    for (const id of Object.keys(TUNING.weapons)) expect(RARITY, id).toHaveProperty(id);
    expect(RARITY).toHaveProperty("health");
  });
  it("grows the beam, pulses and sparkles with the tier", () => {
    for (let i = 1; i < TIERS.length; i++) {
      expect(TIERS[i].beam).toBeGreaterThan(TIERS[i - 1].beam);
      expect(TIERS[i].pulses).toBeGreaterThanOrEqual(TIERS[i - 1].pulses);
      expect(TIERS[i].sparkles).toBeGreaterThan(TIERS[i - 1].sparkles);
    }
  });
  it("thins a beam you stand in and one across the map, and is strongest between", () => {
    expect(beamStrength(10)).toBe(1);
    expect(beamStrength(0)).toBeLessThan(0.3);
    expect(beamStrength(60)).toBeCloseTo(0.4, 5);
  });
  it("makes the Gatling the rarest", () => { expect(RARITY.copter).toBe(3); });
});
