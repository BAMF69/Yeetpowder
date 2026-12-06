// ---------------------------------------------------------------------------
// ragdoll.test.ts
// Purpose : The ragdoll-lite springs (src/core/yeet/ragdoll.ts): limbs trail a launch, fling out in a spin, settle
//           back, stay inside their limits, and vanish when the blend is off.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { Ragdoll, RAGDOLL_JOINTS, type RagdollInput } from "../src/core/yeet/ragdoll";
import { TUNING } from "../src/core/yeet/tuning";

const still: RagdollInput = { weight: 1, kick: [0, 0, 0], spin: [0, 0, 0], spinKick: [0, 0, 0] };
const run = (rd: Ragdoll, input: RagdollInput, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) rd.step(1 / 60, input);
};

describe("ragdoll-lite", () => {
  it("a forward launch swings the arms backward (they trail)", () => {
    const rd = new Ragdoll(TUNING.ragdoll);
    // launched toward +Z: felt force points -Z; a limb hanging down swings toward -Z, which is +x rotation
    rd.step(1 / 60, { ...still, kick: [0, 0, -12] }); // one launch kick
    run(rd, still, 0.12);
    expect(rd.offset("shoulderL").x).toBeGreaterThan(0.2);
    expect(rd.offset("shoulderR").x).toBeGreaterThan(0.2);
  });

  it("a spin about the vertical axis flings the arms outward", () => {
    const rd = new Ragdoll(TUNING.ragdoll);
    run(rd, { ...still, spin: [0, 12, 0] }, 0.5);
    // left arm (+x side) swings toward +x (+z rotation), right arm toward -x
    expect(rd.offset("shoulderL").z).toBeGreaterThan(0.1);
    expect(rd.offset("shoulderR").z).toBeLessThan(-0.1);
  });

  it("settles back to the pose once the force is gone", () => {
    const rd = new Ragdoll(TUNING.ragdoll);
    rd.step(1 / 60, { ...still, kick: [0, 0, -12] });
    run(rd, still, 3);
    for (const j of RAGDOLL_JOINTS) expect(Math.abs(rd.offset(j).x)).toBeLessThan(0.01);
  });

  it("never swings past the limit, even under absurd input", () => {
    const rd = new Ragdoll(TUNING.ragdoll);
    run(rd, { weight: 1, kick: [9e5, -9e5, 9e5], spin: [80, 80, 80], spinKick: [1e4, 0, 0] }, 1);
    for (const j of RAGDOLL_JOINTS) {
      const o = rd.offset(j);
      expect(Math.abs(o.x)).toBeLessThanOrEqual(TUNING.ragdoll.limit + 1e-9);
      expect(Math.abs(o.z)).toBeLessThanOrEqual(TUNING.ragdoll.limit + 1e-9);
      expect(Number.isFinite(o.x) && Number.isFinite(o.z)).toBe(true);
    }
  });

  it("hinges (elbows, knees) only bend about x", () => {
    const rd = new Ragdoll(TUNING.ragdoll);
    run(rd, { ...still, kick: [2, 0, -2] }, 0.3);
    expect(rd.offset("elbowL").z).toBe(0);
    expect(rd.offset("kneeR").z).toBe(0);
  });

  it("shows nothing at weight 0 and nothing when disabled", () => {
    const rd = new Ragdoll(TUNING.ragdoll);
    run(rd, { ...still, weight: 0, kick: [0, 0, -2] }, 0.5);
    expect(rd.offset("shoulderL").x).toBe(0);
    const off = new Ragdoll({ ...TUNING.ragdoll, enabled: false });
    run(off, { ...still, kick: [0, 0, -2] }, 0.5);
    expect(off.offset("shoulderL").x).toBe(0);
  });

  it("free fall feels nothing (gravity minus acceleration is zero)", () => {
    const rd = new Ragdoll(TUNING.ragdoll);
    run(rd, still, 1);
    for (const j of RAGDOLL_JOINTS) expect(rd.offset(j).x).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// End of ragdoll.test.ts
// ---------------------------------------------------------------------------
