import { describe, expect, it } from "vitest";
import { withOperatorOffset, type OperatorOffsets } from "../src/game/yeet/operatorGripOffsets";
import type { GripAdjustment } from "../src/game/yeet/gripEditor";

const grip: GripAdjustment = { right: { position: [0.1, 0, 0.05], rotation: [0, 10, 0], pinned: true }, gun: { position: [0, 0.02, 0], rotation: [-22, 0, 0] } };
const table: OperatorOffsets = { "alien-t-pose": { pistol: { hd: { right: { position: [0, 0.03, -0.02], rotation: [5, 0, -5] }, left: { position: [1, 1, 1] } } } } };

describe("withOperatorOffset", () => {
  it("adds the offset to the matching hand and keeps its other fields", () => {
    const out = withOperatorOffset(grip, "alien-t-pose", "pistol", "hd", 0, table)!;
    expect(out.right!.position[0]).toBeCloseTo(0.1); expect(out.right!.position[1]).toBeCloseTo(0.03); expect(out.right!.position[2]).toBeCloseTo(0.03);
    expect(out.right!.rotation).toEqual([5, 10, -5]);
    expect(out.right!.pinned).toBe(true);
    expect(out.gun).toBe(grip.gun);
  });
  it("leaves the shared grip untouched", () => {
    withOperatorOffset(grip, "alien-t-pose", "pistol", "hd", 0, table);
    expect(grip.right!.position).toEqual([0.1, 0, 0.05]);
  });
  it("does nothing for another operator, weapon or detail", () => {
    for (const out of [withOperatorOffset(grip, "navy", "pistol", "hd", 0, table), withOperatorOffset(grip, "alien-t-pose", "shotgun", "hd", 0, table), withOperatorOffset(grip, "alien-t-pose", "pistol", "low", 0, table), withOperatorOffset(grip, "alien-t-pose", "pistol", null, 0, table)]) expect(out).toBe(grip);
  });
  it("never invents a hand the grip does not have", () => {
    expect(withOperatorOffset(grip, "alien-t-pose", "pistol", "hd", 0, table)!.left).toBeUndefined();
  });
  it("gives kits their operator's offsets", () => {
    expect(withOperatorOffset(grip, "alien-t-pose~orange", "pistol", "hd", 0, table)).not.toBe(grip);
  });
  it("blends the ready and aimed nudges by aim", () => {
    const t = { "alien-t-pose": { pistol: { hd: { right: { position: [0, 0, 0], aimed: [0.02, 0.04, 0] } } } } } as never;
    const at = (aim: number) => withOperatorOffset(grip, "alien-t-pose", "pistol", "hd", aim, t)!.right!.position;
    const base = grip!.right!.position;
    expect(at(0)[1]).toBeCloseTo(base[1]);
    expect(at(0.5)[1]).toBeCloseTo(base[1] + 0.02);
    expect(at(1)[0]).toBeCloseTo(base[0] + 0.02);
  });
  it("passes null through", () => {
    expect(withOperatorOffset(null, "alien-t-pose", "pistol", "hd", 0, table)).toBeNull();
  });
});

import data from "../data/yeet/operator-grip-offsets.json";
import { OPERATOR_IDS } from "../src/net/profile";
import { TUNING } from "../src/core/yeet/tuning";

describe("operator-grip-offsets.json", () => {
  it("names real operators and weapons, with finite 3-vectors", () => {
    for (const [operator, weapons] of Object.entries(data.operators as Record<string, Record<string, Record<string, Record<string, { position?: number[]; rotation?: number[] }>>>>)) {
      expect(OPERATOR_IDS as readonly string[]).toContain(operator);
      for (const [weapon, details] of Object.entries(weapons)) {
        expect(TUNING.weaponOrder as readonly string[]).toContain(weapon);
        for (const [detail, targets] of Object.entries(details)) {
          expect(["hd", "low"]).toContain(detail);
          for (const delta of Object.values(targets)) for (const v of [delta.position, delta.rotation]) if (v) {
            expect(v).toHaveLength(3);
            for (const n of v) { expect(Number.isFinite(n)).toBe(true); expect(Math.abs(n)).toBeLessThan(0.35 + 90 * Number(v === delta.rotation)); }
          }
        }
      }
    }
  });
});
