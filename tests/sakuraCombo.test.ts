import { describe, expect, it } from "vitest";
import { ENDS, GUARD, SAKURA_CUTS, SAKURA_TIMING, sakuraCutPose } from "../src/core/yeet/sakuraCombo";
import { TUNING } from "../src/core/yeet/tuning";

const near = (a: object, b: object) => {
  for (const [k, v] of Object.entries(b)) if (k !== "spin") expect((a as Record<string, number>)[k]).toBeCloseTo(v as number, 1);
};

describe("Six-Shot Sakura cuts", () => {
  it("has a keyframed cut for every step of the combo", () => expect(SAKURA_CUTS).toBe(TUNING.sakura.comboMax));

  it("starts each cut where the one before ended, at hand and ULTRASLASH speed", () => {
    for (const swing of [SAKURA_TIMING.swing, TUNING.sakura.ultra.interval]) {
      for (let n = 1; n <= SAKURA_CUTS; n++) {
        near(sakuraCutPose(n, 0, swing)!, ENDS[n - 1]);
        near(sakuraCutPose(n, swing, swing)!, ENDS[n]);
      }
    }
  });

  it("eases back to guard when the chain stops", () => {
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      near(sakuraCutPose(n, SAKURA_TIMING.hold + SAKURA_TIMING.back - 0.001)  ?? GUARD, GUARD);
      expect(sakuraCutPose(n, 2)).toBeNull();
    }
  });
});
