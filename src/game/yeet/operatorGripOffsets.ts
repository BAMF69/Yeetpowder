// ---------------------------------------------------------------------------
// operatorGripOffsets.ts
// Purpose : Per-operator corrections on top of the shared third-person grips. The grips (third-person-grips.json) are
//           one set per weapon, tuned on Vanguard's fist; other bodies (flat hands, longer arms, the HD remeshes) sit the
//           gun a little off. An offset nudges a hand (or the gun, an elbow ...) for one operator, one weapon and one
//           model detail, so the shared grips and every other operator stay as they are.
// Usage   : const grip = withOperatorOffset(calibratedGrip(pose), "alien-t-pose", "pistol", "hd")
// Data    : data/yeet/operator-grip-offsets.json: operators[baseOperatorId][weaponId][hd|low][target] = { position: [x, y, z]
//           (metres, added), rotation: [x, y, z] (degrees, added) }. Kits share their operator's offsets. Missing = no change.
//           Written from the Dev Workspace's grip editor: tools/grip_offsets.md says how (edit the shared grip on that
//           operator until it looks right, then store the difference).
// Notes   : Pure (no three), tested in tests/operatorGripOffsets.test.ts. Only targets the grip already has are
//           offset: an offset never invents a hand, so a pinned or unpinned hand keeps its meaning.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-13
// ---------------------------------------------------------------------------
import source from "../../../data/yeet/operator-grip-offsets.json";
import { baseOf, type OperatorId } from "../../net/profile";
import type { GripAdjustment, HandAdjustment } from "./gripEditor";
import type { V3 } from "./operativePose";

export type ModelDetail = "hd" | "low";
/** position is the ready-stance nudge, aimed the aimed-stance one (missing = the same as position). */
type Delta = { position?: V3; aimed?: V3; rotation?: V3 };
export type OffsetDelta = Delta;
export type OperatorOffsets = Partial<Record<string, Partial<Record<string, Partial<Record<ModelDetail, Partial<Record<keyof GripAdjustment, Delta>>>>>>>>;

const OFFSETS = (source as unknown as { operators: OperatorOffsets }).operators;
/** The grip editor's working copy, so its preview shows edits before they are exported (never set in play). */
let override: OperatorOffsets | null = null;
export function setOffsetOverride(table: OperatorOffsets | null): void { override = table; }
/** The shipped table as a copy the editor may change. */
export const shippedOffsets = (): OperatorOffsets => structuredClone(OFFSETS);

/** The nudge at an aim amount (0 ready, 1 aimed): the two stances' values blended as the shared grips are. */
const stanceMix = (d: Delta, aim: number): V3 | undefined => {
  if (!d.position || !d.aimed) return d.position ?? d.aimed;
  const t = Math.max(0, Math.min(1, aim));
  return d.position.map((v, i) => v + (d.aimed![i] - v) * t) as V3;
};
const add = (a: V3, b: V3 | undefined): V3 => b ? [a[0] + b[0], a[1] + b[1], a[2] + b[2]] : a;

/** The grip with this operator's offsets for the weapon and detail added (the same object when there are none). */
export function withOperatorOffset(
  grip: GripAdjustment | null, operator: OperatorId | null, weapon: string | null, detail: ModelDetail | null,
  aim = 0, table: OperatorOffsets = override ?? OFFSETS,
): GripAdjustment | null {
  if (!grip || !operator || !weapon || !detail) return grip;
  const offsets = table[baseOf(operator)]?.[weapon]?.[detail];
  if (!offsets) return grip;
  const out: GripAdjustment = { ...grip };
  for (const [key, delta] of Object.entries(offsets) as [keyof GripAdjustment, Delta][]) {
    const base = grip[key];
    if (!base || !delta) continue;
    out[key] = { ...base, position: add(base.position, stanceMix(delta, aim)), rotation: add(base.rotation, delta.rotation) } satisfies HandAdjustment;
  }
  return out;
}

// ---------------------------------------------------------------------------
// End of operatorGripOffsets.ts
// ---------------------------------------------------------------------------
