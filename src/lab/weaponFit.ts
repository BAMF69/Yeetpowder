// ---------------------------------------------------------------------------
// weaponFit.ts
// Purpose : Animation Lab: how each weapon sits in an imported clip's right hand (the clips were not made holding
//           our guns). One fit per weapon, refined with the lab's sliders, kept in this browser and exportable.
// Usage   : const fits = new WeaponFits(); fits.get("shotgun"); fits.set("shotgun", fit); fits.exportJson()
// Notes   : Offsets are in the hand's "T-pose frame" (clipActor.ts): with the arm held straight out to the side,
//           +X is the character's left (back up the arm), +Y up, +Z forward; metres and degrees. A zero fit holds
//           the grip in the fist, barrel along the fingers, the gun's top on the thumb side (clipActor.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { WeaponId } from "../core/yeet/tuning";

export interface WeaponFit {
  position: [number, number, number];
  rotation: [number, number, number];
}

const KEY = "yeetpowder.animation-lab.weapon-fits.v1";
export const ZERO_FIT: WeaponFit = { position: [0, 0, 0], rotation: [0, 0, 0] };

/**
 * The turn of a fit's rotation. Y first (order YXZ): blades start at Y = 90, and in three's default XYZ order that
 * lines the X and Z axes up, so both sliders turned the blade the same way. YXZ only does that at X = +-90.
 */
export function fitTurn(rotation: WeaponFit["rotation"]): THREE.Quaternion {
  const [x, y, z] = rotation.map(THREE.MathUtils.degToRad);
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "YXZ"));
}

/** Starting fits: blades turned a quarter so the edge leaves the fist on the thumb side (a sword grip). */
const DEFAULTS: Partial<Record<WeaponId, WeaponFit>> = {
  sakura: { position: [0, 0, 0], rotation: [0, 90, 0] },
  reaper: { position: [0, 0, 0], rotation: [0, 90, 0] },
  axe: { position: [0, 0, 0], rotation: [0, 90, 0] },
};

function clean(v: unknown): WeaponFit | null {
  const f = v as WeaponFit | undefined;
  const ok = (a: unknown) => Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === "number" && Number.isFinite(n));
  return f && ok(f.position) && ok(f.rotation) ? { position: [...f.position], rotation: [...f.rotation] } : null;
}

export class WeaponFits {
  private fits: Partial<Record<WeaponId, WeaponFit>> = {};

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
      for (const [id, v] of Object.entries(raw)) { const f = clean(v); if (f) this.fits[id as WeaponId] = f; }
    } catch { /* private window or bad data: defaults */ }
  }

  get(id: WeaponId): WeaponFit {
    const f = this.fits[id] ?? DEFAULTS[id] ?? ZERO_FIT;
    return { position: [...f.position], rotation: [...f.rotation] };
  }

  set(id: WeaponId, fit: WeaponFit): void {
    this.fits[id] = { position: [...fit.position], rotation: [...fit.rotation] };
    this.save();
  }

  reset(id: WeaponId): void {
    delete this.fits[id];
    this.save();
  }

  exportJson(): string {
    return JSON.stringify({ version: 1, frame: "hand T-pose frame: +X left, +Y up, +Z forward; metres, degrees, rotation order YXZ", fits: this.fits }, null, 2);
  }

  /** Reads an exported file; returns how many fits it had. */
  importJson(text: string): number {
    const data = JSON.parse(text) as { fits?: Record<string, unknown> };
    let n = 0;
    for (const [id, v] of Object.entries(data.fits ?? {})) { const f = clean(v); if (f) { this.fits[id as WeaponId] = f; n++; } }
    this.save();
    return n;
  }

  private save(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.fits)); } catch { /* export still works */ }
  }
}
