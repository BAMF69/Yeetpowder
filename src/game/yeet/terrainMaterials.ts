// CC0 Poly Haven terrain maps. World-space UVs in room.ts keep the physical tile size consistent.
// Placeholder Texture objects are filled during world.load(), before the first gameplay frame.
// HIGH_TERRAIN (A-0058): BAMF69's own Junkyard and Coliseum maps. They show only when the Textures setting resolves to
// High (BAMF69, 2026-12-12); the Poly Haven look above stays as Performance. They load on demand, the first time High
// shows, so Performance players never download them. See terrainHighSwap().
import { loadImageSoft } from "./assetFetch";
import * as THREE from "three";
import { renderBudget } from "../../core/quality";
import { disposeDecalArt, loadDecalArt } from "./groundDecals";

export const TERRAIN = {
  sand: { tile: 8, normal: 0.2, metal: 0, tint: "#ffe7b5" },
  rock: { tile: 3, normal: 0.75, metal: 0, tint: "#ffffff" },
  asphalt: { tile: 5, normal: 0.4, metal: 0, tint: "#a4bdd0" },
  corrugated: { tile: 2.8, normal: 0.8, metal: 0.45, tint: "#ffffff" },
  concrete: { tile: 3, normal: 0.5, metal: 0, tint: "#aacbff" },
} as const;
export type TerrainKind = keyof typeof TERRAIN;
/**
 * The generated level maps (assets_src/textures/level/, shipped by tools/art/prepare_level_textures.py as 512 px JPEGs).
 * `tile` is how many metres one repeat covers, kept equal to the look it replaces so UVs never change. The colours are
 * already matched to the brief, so no tint. `normal` is the normalScale: the generator's own strength numbers (2 to 3)
 * were for a different scale, tuned here by eye in the game.
 */
export const HIGH_TERRAIN = {
  junkyard_dirt: { tile: 8, normal: 0.9, metal: 0, tint: "#ffffff" },
  junkyard_fence: { tile: 2.8, normal: 1, metal: 0.45, tint: "#ffffff" },
  coliseum_sand: { tile: 8, normal: 0.8, metal: 0, tint: "#ffffff" },
  coliseum_sandstone: { tile: 4, normal: 1, metal: 0, tint: "#ffffff" },
} as const;
export type HighTerrainKind = keyof typeof HIGH_TERRAIN;
type AnyKind = TerrainKind | HighTerrainKind;
/** The junkyard's dirt: the sand maps in a rusty tan. The floor (room.ts) and the land round the yard (surroundings.ts) share it, so the fence stands in one continuous ground. */
export const DIRT_TINT = "#b8926f";
type Slot = "color" | "normal" | "roughness";
const textures = new Map<string, THREE.Texture>();
let loading: Promise<void> | undefined;

function map(kind: AnyKind, slot: Slot): THREE.Texture {
  const key = `${kind}_${slot}`;
  let texture = textures.get(key);
  if (!texture) {
    texture = new THREE.Texture();
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = slot === "color" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = 4;
    textures.set(key, texture);
  }
  return texture;
}

/** Low detail (renderBudget.lowDetail, weak GPUs): the colour map on a Lambert material, no normal or roughness maps. */
export function terrainMaterial(kind: AnyKind, tint = "#ffffff"): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  const spec: { normal: number; metal: number; tint: string } = kind in TERRAIN ? TERRAIN[kind as TerrainKind] : HIGH_TERRAIN[kind as HighTerrainKind];
  if (renderBudget.lowDetail) return new THREE.MeshLambertMaterial({ map: map(kind, "color"), color: new THREE.Color(spec.tint).multiply(new THREE.Color(tint)) });
  return new THREE.MeshStandardMaterial({ map: map(kind, "color"), normalMap: map(kind, "normal"),
    roughnessMap: map(kind, "roughness"), normalScale: new THREE.Vector2(spec.normal, spec.normal),
    color: new THREE.Color(spec.tint).multiply(new THREE.Color(tint)), roughness: 1, metalness: spec.metal });
}

export function loadTerrainTextures(): Promise<void> {
  // the level decals (tire tracks, stains) ride along: every world already awaits this before its first frame
  return loading ??= Promise.all([loadDecalArt(), ...(Object.keys(TERRAIN) as TerrainKind[]).flatMap((kind) =>
    (renderBudget.lowDetail ? ["color"] as Slot[] : ["color", "normal", "roughness"] as Slot[]).map(async (slot) => {
      const texture = map(kind, slot);
      const image = await loadImageSoft(`assets/textures/terrain/${kind}_${slot}.jpg`, "terrain");
      if (!image) return; // the plain colour stays
      texture.image = image;
      texture.needsUpdate = true;
    }),
  )]).then(() => {});
}

const highLoading = new Map<HighTerrainKind, Promise<boolean>>();

/** Fetches one generated map set (colour only on weak GPUs). Resolves true when every slot arrived: a failed download keeps the Performance look. */
export function loadHighTerrain(kind: HighTerrainKind): Promise<boolean> {
  let pending = highLoading.get(kind);
  if (!pending) {
    const slots: Slot[] = renderBudget.lowDetail ? ["color"] : ["color", "normal", "roughness"];
    pending = Promise.all(slots.map(async (slot) => {
      const image = await loadImageSoft(`assets/textures/terrain/${kind}_${slot}.jpg`, "terrain");
      if (!image) return false;
      const texture = map(kind, slot);
      texture.image = image;
      texture.needsUpdate = true;
      return true;
    })).then((done) => done.every(Boolean));
    highLoading.set(kind, pending);
  }
  return pending;
}

/**
 * Lets `material` (made by terrainMaterial or room.ts) switch between the look it has now (Performance) and the
 * generated `kind` maps (High). Returns `show(high)`: call it every frame with whether High is on. The first
 * `show(true)` starts the download; the swap happens once it arrives, and back when High goes off. It only touches the
 * material when the answer changes (each change recompiles the shader once: a normal map appears or goes).
 */
export function terrainHighSwap(material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial, kind: HighTerrainKind): (high: boolean) => void {
  const spec = HIGH_TERRAIN[kind];
  // Weak GPUs (lowDetail) load only the colour map (loadHighTerrain), so only the colour may swap: a normal or roughness
  // map that never loaded samples as black and wrecks the lighting (found 2026-12-12 on the software-rendered smoke run).
  // A painted material is Standard even on a weak GPU, which is how it got here.
  const standard = material instanceof THREE.MeshStandardMaterial && !renderBudget.lowDetail ? material : null;
  const perf = {
    map: material.map, color: material.color.clone(),
    normalMap: standard?.normalMap ?? null, roughnessMap: standard?.roughnessMap ?? null,
    normalScale: standard ? standard.normalScale.clone() : null,
    roughness: standard?.roughness ?? 1, metalness: standard?.metalness ?? 0,
  };
  let asked = false, ready = false, showing = false;
  return (high) => {
    if (high && !asked) {
      asked = true;
      void loadHighTerrain(kind).then((ok) => { ready = ok; });
    }
    const want = high && ready;
    if (want === showing) return;
    showing = want;
    material.map = want ? map(kind, "color") : perf.map;
    material.color.set(want ? spec.tint : perf.color);
    if (standard) {
      standard.normalMap = want ? map(kind, "normal") : perf.normalMap;
      standard.roughnessMap = want ? map(kind, "roughness") : perf.roughnessMap;
      standard.normalScale.copy(want ? new THREE.Vector2(spec.normal, spec.normal) : perf.normalScale!);
      standard.roughness = want ? 1 : perf.roughness;
      standard.metalness = want ? spec.metal : perf.metalness;
    }
    material.needsUpdate = true;
  };
}

export function disposeTerrainTextures(): void {
  for (const texture of textures.values()) texture.dispose();
  textures.clear();
  loading = undefined;
  highLoading.clear();
  disposeDecalArt();
}
