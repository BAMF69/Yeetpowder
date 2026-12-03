import { TUNING, type WeaponId } from "../../core/yeet/tuning";
import presets from "../../../data/yeet/reticles.json";

export const RETICLE_SHAPES = {
  classic: "Game default", cross: "Solid cross", dot: "Dot", ring: "Ring", chevron: "Chevron", diamond: "Diamond",
} as const;
export type ReticleShape = keyof typeof RETICLE_SHAPES;
export type ScopeKind = "round" | "digital" | "reaper";
export type ReticleLayer = "hip" | "scope" | "overlay";

export interface SightTransform {
  /** Offset in percent of the viewport, or of the lens for a scoped mark. */
  x: number;
  y: number;
  /** Clockwise degrees. */
  angle: number;
  /** Percent of the native dimensions. */
  size: number;
}

export interface Reticle extends SightTransform {
  shape: ReticleShape;
  color: string;
  /** Reaper scope only. Measure the mark's lens-space offsets from the hip-fire aim point. */
  anchor?: "hip";
}

export interface WeaponSights {
  hip?: Reticle;
  scope?: Reticle;
  overlay?: SightTransform;
}

export interface ReticleSettings {
  version: 1;
  weapons: Partial<Record<WeaponId, WeaponSights>>;
}

export const RETICLE_STORAGE = "yeetpowder.reticles.v1";
export const DEFAULT_TRANSFORM: Readonly<SightTransform> = { x: 0, y: 0, angle: 0, size: 100 };
/** Native lens position and diameter, in percent of the viewport or split view. */
export const REAPER_LENS = { center: 38, width: 72, height: 66 } as const;
export const TRANSFORM_LIMITS = {
  x: [-50, 50], y: [-50, 50], angle: [-180, 180], size: [25, 250],
} as const;

export function scopeKindFor(weapon: WeaponId): ScopeKind | undefined {
  if (weapon === "sniper") return "round";
  if (weapon === "rocket") return "digital";
  if (weapon === "reaper") return "reaper";
}

export function defaultReticle(weapon: WeaponId, layer: "hip" | "scope"): Reticle {
  return { ...DEFAULT_TRANSFORM, shape: "classic",
    color: layer === "hip" ? "#e8dcc4" : weapon === "rocket" ? "#8dffb0" : "#000000" };
}

export function emptyReticleSettings(): ReticleSettings {
  return { version: 1, weapons: {} };
}

const gameDefaults = parseReticleSettings(JSON.stringify(presets));
if (!gameDefaults) throw new Error("Invalid game reticles in data/yeet/reticles.json");

export function resolveWeaponSights(weapon: WeaponId, layers?: WeaponSights): WeaponSights | undefined {
  const defaults = gameDefaults!.weapons[weapon];
  return layers ? { hip: layers.hip ?? defaults?.hip, scope: layers.scope ?? defaults?.scope,
    overlay: layers.overlay ?? defaults?.overlay } : defaults;
}

export function gameReticleSettings(overrides?: ReticleSettings): ReticleSettings {
  const settings = emptyReticleSettings();
  for (const weapon of TUNING.weaponOrder) {
    const layers = resolveWeaponSights(weapon, overrides?.weapons[weapon]);
    if (layers) settings.weapons[weapon] = layers;
  }
  return settings;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validTransform(value: unknown): value is SightTransform {
  if (!record(value)) return false;
  return (Object.keys(TRANSFORM_LIMITS) as (keyof SightTransform)[]).every((key) => {
    const n = value[key];
    const [min, max] = TRANSFORM_LIMITS[key];
    return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
  });
}

function validReticle(value: unknown, allowHipAnchor = false): value is Reticle {
  return record(value) && typeof value.shape === "string" && Object.hasOwn(RETICLE_SHAPES, value.shape)
    && (value.anchor === undefined || (allowHipAnchor && value.anchor === "hip"))
    && typeof value.color === "string" && /^#[0-9a-f]{6}$/i.test(value.color) && validTransform(value);
}

export function parseReticleSettings(raw: string): ReticleSettings | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!record(value) || value.version !== 1 || !record(value.weapons)) return null;
    const settings = emptyReticleSettings();
    for (const [id, entry] of Object.entries(value.weapons)) {
      const weapon = TUNING.weaponOrder.find((w) => w === id);
      if (!weapon || !record(entry)) return null;
      const { hip, scope, overlay } = entry;
      if (hip !== undefined && !validReticle(hip)) return null;
      if ((scope !== undefined || overlay !== undefined) && !scopeKindFor(weapon)) return null;
      if (scope !== undefined && !validReticle(scope, weapon === "reaper")) return null;
      if (overlay !== undefined && !validTransform(overlay)) return null;
      settings.weapons[weapon] = { hip, scope, overlay };
    }
    return settings;
  } catch {
    return null;
  }
}

export function readReticleSettings(): ReticleSettings {
  try {
    const raw = localStorage.getItem(RETICLE_STORAGE);
    return (raw && parseReticleSettings(raw)) || emptyReticleSettings();
  } catch {
    return emptyReticleSettings();
  }
}
