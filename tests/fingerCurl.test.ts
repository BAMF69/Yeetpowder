// ---------------------------------------------------------------------------
// fingerCurl.test.ts
// Purpose : The flat-hand curl (fingerCurl.ts): the palm stays put, fingers turn toward it and keep their length.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-07
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { curlPoint } from "../src/game/yeet/fingerCurl";
import { FLAT_HANDS } from "../src/game/yeet/operatorArt";
import { OPERATOR_MODELS } from "../src/net/profile";

describe("finger curl", () => {
  it("leaves the wrist and palm where they are", () => {
    expect(curlPoint(0.05, 0.01, 0.09, 0.06, 1.75)).toEqual({ along: 0.05, up: 0.01, angle: 0 });
  });
  it("turns the fingertips toward the palm without stretching them", () => {
    const tip = curlPoint(0.2, 0, 0.09, 0.06, 1.75);
    expect(tip.up).toBeLessThan(-0.05);
    expect(tip.along).toBeLessThan(0.15);
    expect(tip.angle).toBeCloseTo(1.75);
    let length = 0, last = { along: 0, up: 0 };
    for (let i = 0; i <= 400; i++) {
      const p = curlPoint(i * 0.0005, 0, 0.09, 0.06, 1.75);
      length += Math.hypot(p.along - last.along, p.up - last.up);
      last = p;
    }
    expect(length).toBeCloseTo(0.2, 4);
  });
  it("lists only operators that have their own model", () => {
    for (const id of FLAT_HANDS) expect(OPERATOR_MODELS[id]).toBeTruthy();
  });
});
