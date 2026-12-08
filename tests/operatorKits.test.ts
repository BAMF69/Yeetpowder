// Operator kit colours (BAMF69, 2026-12-08): every operator in every colour, one id for both.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { baseOf, KIT_IDS, kitOf, OPERATOR_IDS, OPERATORS, playerProfile, stepOperator, withKit } from "../src/net/profile";
import { kitChoices } from "../src/shell/portrait";
import { applyKit, kitWorn } from "../src/game/yeet/kitColor";

describe("operator kits", () => {
  it("Vanguard in its own colours is the default", () => {
    expect(playerProfile().operator).toBe("navy");
    expect(kitOf(playerProfile().operator)).toBeNull();
  });

  it("offers navy, orange, green and pink for every operator", () => {
    expect(KIT_IDS).toEqual(["navy", "orange", "green", "pink"]);
    for (const base of OPERATOR_IDS) {
      const choices = kitChoices(base);
      expect(choices[0]).toBe(base);
      expect(choices).toHaveLength(5);
      for (const id of choices) expect(playerProfile({ name: "A", operator: id }).operator).toBe(id);
    }
    expect(OPERATORS["ninja~orange"].name).toBe("Ninja · Orange");
  });

  it("keeps the kit when stepping through operators", () => {
    const next = stepOperator("navy~pink", 1);
    expect(kitOf(next)).toBe("pink");
    expect(baseOf(next)).toBe(OPERATOR_IDS[1]);
    expect(stepOperator(next, -1)).toBe("navy~pink");
    expect(withKit(next, null)).toBe(OPERATOR_IDS[1]);
  });

  it("turns the old colour operators into Vanguard kits, and rejects unknown ids", () => {
    for (const [old, now] of [["ember", "navy~orange"], ["mint", "navy~green"], ["violet", "navy~pink"]])
      expect(playerProfile({ name: "A", operator: old as never }).operator).toBe(now);
    expect(playerProfile({ name: "A", operator: "ninja~gold" as never }).operator).toBe("navy");
  });

  it("dyes a figure's own material and can take the dye off again", () => {
    const m = new THREE.MeshStandardMaterial();
    applyKit(m, "ninja");
    expect(m.customProgramCacheKey()).not.toBe("yeet-kit-v3");
    applyKit(m, "ninja~green");
    expect(kitWorn(m)).toBe(true);
    expect(m.customProgramCacheKey()).toBe("yeet-kit-v3");
    applyKit(m, "ninja");
    expect(kitWorn(m)).toBe(false);
    const copy = m.clone();
    applyKit(copy, "ninja~pink");
    expect(kitWorn(copy)).toBe(true);
    expect(kitWorn(m)).toBe(false);
  });
});
