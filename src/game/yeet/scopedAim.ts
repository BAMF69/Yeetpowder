import type { PerspectiveCamera } from "three";
import { DEFAULT_TRANSFORM, REAPER_LENS, type WeaponSights } from "./reticleSettings";

/** Viewport-percentage correction from the lens center to the selected mark anchor. */
export function reaperAnchorShift(sights?: WeaponSights): { x: number; y: number } {
  if (sights?.scope?.anchor !== "hip") return { x: 0, y: 0 };
  const overlay = sights.overlay ?? DEFAULT_TRANSFORM;
  const hip = sights.hip ?? DEFAULT_TRANSFORM;
  return { x: 50 + hip.x - REAPER_LENS.center - overlay.x, y: 50 + hip.y - REAPER_LENS.center - overlay.y };
}

/** The intersection of Reaper's X, as fractions measured from the viewport's top left. */
export function reaperAimPoint(aspect: number, sights?: WeaponSights): { x: number; y: number } {
  const overlay = sights?.overlay ?? DEFAULT_TRANSFORM;
  const mark = sights?.scope ?? DEFAULT_TRANSFORM;
  const shift = reaperAnchorShift(sights);
  // Use the same circular aperture as the HUD, with viewport height normalized to 1.
  const diameter = Math.min(REAPER_LENS.height, REAPER_LENS.width * aspect) * overlay.size / 10_000;
  const radians = overlay.angle * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  return {
    x: (REAPER_LENS.center + overlay.x + shift.x + diameter * (mark.x * cos - mark.y * sin) / aspect) / 100,
    y: (REAPER_LENS.center + overlay.y + shift.y + diameter * (mark.x * sin + mark.y * cos)) / 100,
  };
}

/** After updateProjectionMatrix, place the straight-ahead hitscan ray on the visible X. */
export function alignReaperScope(camera: PerspectiveCamera, sights?: WeaponSights): void {
  const point = reaperAimPoint(camera.aspect, sights);
  const projection = camera.projectionMatrix;
  projection.elements[8] += 1 - 2 * point.x;
  projection.elements[9] += 2 * point.y - 1;
  camera.projectionMatrixInverse.copy(projection).invert();
}
