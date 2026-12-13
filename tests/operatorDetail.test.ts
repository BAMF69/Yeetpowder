import { describe, expect, it } from "vitest";
import { DetailLod, OPERATOR_DETAIL, cleanDetail, hdAllowed } from "../src/core/operatorDetail";
import { OPERATORS, playerProfile } from "../src/net/profile";
import { OPERATOR_IDS, operatorGroup } from "../src/shell/portrait";

describe("operator detail", () => {
  it("auto loads HD only on the high tier; standard never does", () => {
    expect(hdAllowed("auto", "high")).toBe(true);
    expect(hdAllowed("auto", "ultra")).toBe(true);
    expect(hdAllowed("auto", "low")).toBe(false);
    expect(hdAllowed("auto", "tv")).toBe(false);
    expect(hdAllowed("hd", "low")).toBe(true);
    expect(hdAllowed("standard", "high")).toBe(false);
    expect(cleanDetail("ultra")).toBe("auto");
    expect(cleanDetail(undefined)).toBe("auto");
  });
  it("switches with hysteresis and dwell, never flickering at the edge", () => {
    const lod = new DetailLod();
    expect(lod.pick(5, 0, true)).toBe("hd");
    expect(lod.pick(14, 2, true)).toBe("hd"); // inside the band: keeps HD
    expect(lod.pick(OPERATOR_DETAIL.lowFar + 1, 2, true)).toBe("low");
    expect(lod.pick(OPERATOR_DETAIL.hdNear - 1, 0.1, true)).toBe("low"); // dwell not yet over
    let flips = 0, last = lod.level;
    for (let i = 0; i < 600; i++) { lod.pick(i % 2 ? 11.9 : 16.1, 1 / 60, true); if (lod.level !== last) { flips++; last = lod.level; } }
    expect(flips).toBeLessThanOrEqual(600 / 60 / OPERATOR_DETAIL.dwell + 1);
    expect(lod.pick(1, 5, false)).toBe("low");
  });
});

describe("lineup compatibility", () => {
  it("removed operators load from saved profiles as Vanguard, in the same kit", () => {
    for (const id of ["camo-soldier", "field-survivor-4000"]) {
      expect(playerProfile({ name: "A", operator: id as never }).operator).toBe("navy");
      expect(playerProfile({ name: "A", operator: `${id}~orange` as never }).operator).toBe("navy~orange");
      expect(OPERATOR_IDS).not.toContain(id);
    }
    expect(OPERATOR_IDS).toContain("navy");
    expect(OPERATOR_IDS).toContain("samurai-titan"); // the new Viking, 2026-12-07
    for (const id of Object.keys(OPERATORS) as (keyof typeof OPERATORS)[]) expect(OPERATOR_IDS).toContain(operatorGroup(id));
  });
});
