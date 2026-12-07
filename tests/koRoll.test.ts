import { describe, expect, it } from "vitest";
import { KO_DEFAULT_ROLL, koRoll, settleRoll } from "../src/core/yeet/koRoll";

describe("koRoll: figures spin when knocked out, in every world", () => {
  it("a knocked out figure keeps spinning, at the default rate without a tumble roll", () => {
    expect(koRoll(0, { tumbling: 0, dead: 3 }, 0.5)).toBeCloseTo(KO_DEFAULT_ROLL * 0.5);
    expect(koRoll(1, { tumbling: 0, dead: 3, tumbleRoll: -4 }, 0.5)).toBeCloseTo(-1);
  });
  it("a tumble spins at the sim's rate", () => {
    expect(koRoll(0, { tumbling: 1, dead: 0, tumbleRoll: 6 }, 0.1)).toBeCloseTo(0.6);
  });
  it("a get-up settles to the nearest upright turn; standing is upright", () => {
    expect(Math.abs(koRoll(2 * Math.PI + 0.3, { tumbling: 0, dead: 0, getUp: 1 }, 0.05))).toBeLessThan(0.3);
    expect(koRoll(5, { tumbling: 0, dead: 0 }, 0.1)).toBe(0);
    expect(settleRoll(0, 0.1)).toBe(0);
  });
});
