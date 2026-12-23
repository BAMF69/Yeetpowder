// ---------------------------------------------------------------------------
// skyReflection.ts
// Purpose : Gives metal something to reflect: a tiny painted panorama of the level's own sky (levelLook.ts). Without one,
//           a metal surface has only the sun's highlight, so wrecks, containers and steel doors drew nearly black.
// Usage   : reflectSky(material, level.id) for each material that may be metal; disposeSkyReflection() with the world
// Notes   : Set per material, not as scene.environment, so guns, players and painted walls keep their tuned look.
//           three filters the panorama for roughness by itself the first time it draws. Skipped on weak GPUs.
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { renderBudget } from "../../core/quality";
import { levelLookFor } from "../../core/yeet/levelLook";

/** `intensity` scales the reflection; `minMetal` is how metallic a material without a metal map must be to get one. */
const REFLECT = { width: 256, height: 128, intensity: 0.9, minMetal: 0.2 } as const;
let made: { id: string; texture: THREE.DataTexture } | null = null;

function panorama(id: string): THREE.DataTexture {
  if (made?.id === id) return made.texture;
  made?.texture.dispose();
  const look = levelLookFor(id), { width: W, height: H } = REFLECT;
  const top = new THREE.Color(look.sky?.top ?? look.background), mid = new THREE.Color(look.sky?.mid ?? look.background);
  const horizon = new THREE.Color(look.sky?.horizon ?? look.fog.colour), ground = new THREE.Color(look.hemi.ground), sun = new THREE.Color(look.sun.colour);
  const toSun = new THREE.Vector3(...look.sun.position).normalize(), dir = new THREE.Vector3(), c = new THREE.Color();
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // row 0 is the bottom of the panorama (straight down); u = 0.5 looks along +x, as three reads an equirect map
    const lat = ((y + 0.5) / H - 0.5) * Math.PI, lon = ((x + 0.5) / W - 0.5) * Math.PI * 2;
    dir.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
    if (dir.y < 0) c.copy(horizon).lerp(ground, Math.min(1, -dir.y * 5));
    else if (dir.y < 0.35) c.copy(horizon).lerp(mid, dir.y / 0.35);
    else c.copy(mid).lerp(top, (dir.y - 0.35) / 0.65);
    c.lerp(sun, Math.pow(Math.max(0, dir.dot(toSun)), 24) * 0.9).convertLinearToSRGB();
    data.set([c.r * 255, c.g * 255, c.b * 255, 255], (y * W + x) * 4);
  }
  const texture = new THREE.DataTexture(data, W, H);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  made = { id, texture };
  return texture;
}

/** Lets a metal material reflect the level's sky; anything else is left alone. `strength` is lower for things that stand indoors. */
export function reflectSky(material: THREE.Material, id: string, strength = 1): void {
  if (renderBudget.lowDetail || !(material instanceof THREE.MeshStandardMaterial)) return;
  if (!material.metalnessMap && material.metalness < REFLECT.minMetal) return;
  material.envMap = panorama(id);
  material.envMapIntensity = REFLECT.intensity * strength;
}

export function disposeSkyReflection(): void {
  made?.texture.dispose();
  made = null;
}
// ---------------------------------------------------------------------------
// End of skyReflection.ts
// ---------------------------------------------------------------------------
