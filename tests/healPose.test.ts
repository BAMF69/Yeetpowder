// healPose: the first-person health pack's motion (playtest 2026-12-09).
import { describe, expect, it } from "vitest";
import { HEAL_POSE, healPose } from "../src/game/yeet/healPose";

const APPLY = 3, TICK = 0.5;
const at = (seconds: number) => healPose(seconds / APPLY, APPLY, TICK);

describe("healPose", () => {
  it("rests when not healing", () => {
    expect(healPose(0, APPLY, TICK)).toEqual({ y: 0, z: 0, pitch: 0, squash: 0 });
    expect(healPose(1, APPLY, TICK)).toEqual({ y: 0, z: 0, pitch: 0, squash: 0 });
  });

  it("rises into view from below", () => {
    expect(at(0.01).y).toBeCloseTo(-HEAL_POSE.low, 1);
    expect(at(HEAL_POSE.rise).y).toBeCloseTo(0, 5);
  });

  it("is pressed in on each tick after the first, and still between", () => {
    const mid = TICK * HEAL_POSE.pressShare / 2;
    for (const tick of [1, 2, 3, 4]) {
      const p = at(tick * TICK + mid);
      expect(p.z).toBeCloseTo(-HEAL_POSE.press, 5);
      expect(p.squash).toBeCloseTo(HEAL_POSE.squash, 5);
    }
    expect(at(TICK * 0.5).z).toBeCloseTo(0, 9); // first tick: still rising, no press
    expect(at(1.5 * TICK + TICK * 0.4).squash).toBeCloseTo(0, 9); // between presses
  });

  it("lifts away at the end", () => {
    expect(at(APPLY - 0.001).y).toBeCloseTo(HEAL_POSE.high, 2);
    expect(at(APPLY - 0.001).pitch).toBeCloseTo(0, 2);
  });
});
