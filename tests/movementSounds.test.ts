// movementSounds.test.ts: footstep cadence, jump/land/get-up cues and surfaces (src/core/movementSounds.ts)
import { describe, expect, it } from "vitest";
import movesJson from "../data/movement_sounds.json";
import { grounded, moveCues, stepKind, Strider, surfaceAt, type MoveBody, type StepKind, type SurfaceRules } from "../src/core/movementSounds";

const body = (o: Partial<MoveBody> = {}): MoveBody => ({ dead: 0, onGround: true, velY: 0, speed: 7, stun: 0, getUp: 0, tumbling: 0, swimT: 0, ...o });
const strider = () => new Strider(movesJson.stride_m as Record<StepKind, number>, movesJson.speed_bands);
const stepsIn = (s: Strider, b: MoveBody, seconds: number, dt = 1 / 60): number => {
  let n = 0;
  for (let t = 0; t < seconds; t += dt) if (s.step(0, b, dt)) n++;
  return n;
};

describe("footsteps", () => {
  it("steps by distance walked: running takes about 3 steps a second", () => {
    const n = stepsIn(strider(), body({ speed: 7 }), 10);
    expect(n).toBeGreaterThanOrEqual(28); expect(n).toBeLessThanOrEqual(31);
  });
  it("a faster player steps faster, a standing one never", () => {
    const walk = stepsIn(strider(), body({ speed: 3 }), 10), sprint = stepsIn(strider(), body({ speed: 11 }), 10);
    expect(sprint).toBeGreaterThan(walk);
    expect(stepsIn(strider(), body({ speed: 0.5 }), 10)).toBe(0);
  });
  it("makes no steps in the air, tumbling, getting up, stunned, swimming or dead", () => {
    for (const o of [{ onGround: false }, { tumbling: 1 }, { getUp: 1 }, { stun: 1 }, { swimT: 1 }, { dead: 1 }]) {
      expect(grounded(body(o))).toBe(false);
      expect(stepsIn(strider(), body(o), 3)).toBe(0);
    }
  });
  it("classifies walk, run and sprint by speed", () => {
    const bands = movesJson.speed_bands;
    expect([stepKind(1, bands), stepKind(3, bands), stepKind(7, bands), stepKind(11, bands)]).toEqual([null, "walk", "run", "sprint"]);
  });
  it("starts a fresh stride after a stop", () => {
    const s = strider();
    stepsIn(s, body(), 1); s.step(0, body({ speed: 0 }), 0.016);
    expect(stepsIn(s, body(), 0.2)).toBeLessThanOrEqual(1);
  });
});

describe("jump, landing and getting up", () => {
  const rules = movesJson;
  it("a take-off at the jump's speed is a jump; a launch is not", () => {
    expect(moveCues(body(), body({ onGround: false, velY: 7.5 }), 7.5, rules)).toEqual(["jump"]);
    expect(moveCues(body(), body({ onGround: false, velY: 20 }), 7.5, rules)).toEqual([]);
  });
  it("landings are soft or heavy by fall speed, and tiny drops are silent", () => {
    const air = body({ onGround: false });
    expect(moveCues({ ...air, velY: -2 }, body(), 7.5, rules)).toEqual([]);
    expect(moveCues({ ...air, velY: -8 }, body(), 7.5, rules)).toEqual(["land"]);
    expect(moveCues({ ...air, velY: -20 }, body(), 7.5, rules)).toEqual(["land_heavy"]);
  });
  it("a tumble landing gets the heavy sound or none, never the soft one over the get-up", () => {
    expect(moveCues({ ...body({ onGround: false }), velY: -8 }, body({ tumbling: 1 }), 7.5, rules)).toEqual([]);
  });
  it("getting up rustles once, and the dead make nothing", () => {
    expect(moveCues(body(), body({ getUp: 1.2 }), 7.5, rules)).toEqual(["standup"]);
    expect(moveCues(body({ getUp: 1.2 }), body({ getUp: 1.1 }), 7.5, rules)).toEqual([]);
    expect(moveCues(body(), body({ dead: 3, onGround: false }), 7.5, rules)).toEqual([]);
  });
});

describe("surfaces", () => {
  const rules = movesJson.surfaces as unknown as SurfaceRules;
  it("picks sand, concrete and metal by level and height; party maps follow their base", () => {
    expect(surfaceAt(rules, "island", 0)).toBe("sand");
    expect(surfaceAt(rules, "island-party", 3)).toBe("sand");
    expect(surfaceAt(rules, "coliseum", 0)).toBe("sand");
    expect(surfaceAt(rules, "industrial", 0)).toBe("concrete");
    expect(surfaceAt(rules, "industrial-party", 4)).toBe("metal");
    expect(surfaceAt(rules, "junkyard", 0)).toBe("sand");
    expect(surfaceAt(rules, "junkyard", 2)).toBe("scrap"); // junk piles (BAMF69's soundboard picks, 2026-12-12)
    expect(surfaceAt(rules, "sandbox", 0)).toBe("concrete");
    expect(surfaceAt(rules, "unknown", 0)).toBe("concrete");
  });
});
