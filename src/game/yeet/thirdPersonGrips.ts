import source from "../../../data/yeet/third-person-grips.json";
import { gripFor, readEditorPresets, type EditorPresets, type GripAdjustment, type HandAdjustment } from "./gripEditor";
import type { PoseInput, V3 } from "./operativePose";

export const THIRD_PERSON_GRIPS = readEditorPresets(source.poses);
/** Shipped third-person grip adjustments for art-backed weapons. */
export function calibratedGrip(input: PoseInput): GripAdjustment | null {
  return blendGrip(THIRD_PERSON_GRIPS, input, input.gripState);
}

/** Apply the same stance and move selection to shipped and locally edited grips. */
export function blendGrip(presets: EditorPresets, input: PoseInput, stateOverride?: string): GripAdjustment | null {
  if (!input.weapon || input.dead || input.healing) return null;
  const id = input.weapon, aim = Math.max(0, Math.min(1, input.aim));
  // the saved Sakura slash grip was fitted to the old single sweep: the keyframed cuts pose the blade themselves
  const state = stateOverride ?? (input.flip && id === "reaper" ? "reap" : input.hook ? "hook" : input.slash && !(id === "sakura" && input.cut) ? "slash" : input.stance ? "stance" : "");
  const ready = gripFor(presets, id, "ready", state);
  const aimed = gripFor(presets, id, "aimed", state);
  const out: GripAdjustment = {};
  const keys = new Set([...Object.keys(ready), ...Object.keys(aimed)] as (keyof GripAdjustment)[]);
  for (const key of keys) {
    const a = ready[key], b = aimed[key];
    if (aim === 0) { if (a) out[key] = a; continue; }
    if (aim === 1) { if (b) out[key] = b; continue; }
    const mix = (x: V3, y: V3): V3 => x.map((v,i)=>v+(y[i]-v)*aim) as V3;
    if (!a || !b || a.pinned !== b.pinned || a.rotationSpace !== b.rotationSpace) {
      const value = aim < 0.5 ? a : b;
      if (value) out[key] = value;
    } else out[key] = {...a, position:mix(a.position,b.position), rotation:mix(a.rotation,b.rotation)} satisfies HandAdjustment;
  }
  return Object.keys(out).length ? out : null;
}
