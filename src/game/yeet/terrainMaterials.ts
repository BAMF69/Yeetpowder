// CC0 Poly Haven terrain maps. World-space UVs in room.ts keep the physical tile size consistent.
// Placeholder Texture objects are filled during world.load(), before the first gameplay frame.
// HIGH_TERRAIN (A-0058): BAMF69's own Junkyard and Coliseum maps. They show only when the Textures setting resolves to
// High (BAMF69, 2026-12-12); the Poly Haven look above stays as Performance. They load on demand, the first time High
// shows, so Performance players never download them. See terrainHighSwap().
import { loadImageSoft } from "./assetFetch";
import * as THREE from "three";
import { renderBudget } from "../../core/quality";
import { disposeDecalArt } from "./groundDecals";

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
  island_sand: { tile: 8, normal: 0.7, metal: 0, tint: "#ffffff" },
  island_rock: { tile: 3, normal: 1, metal: 0, tint: "#ffffff" },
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

/** The maps loadTerrainTextures fetches (prefetch.ts). */
export function terrainTextureUrls(): string[] {
  const slots: Slot[] = renderBudget.lowDetail ? ["color"] : ["color", "normal", "roughness"];
  return (Object.keys(TERRAIN) as TerrainKind[]).flatMap((kind) => slots.map((slot) => `assets/textures/terrain/${kind}_${slot}.jpg`));
}

export function loadTerrainTextures(): Promise<void> {
  return loading ??= Promise.all([...(Object.keys(TERRAIN) as TerrainKind[]).flatMap((kind) =>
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
/**
 * Sandstone blocks that differ (BAMF69, 2026-12-12: "too uniform"): the texture is 4 courses of 2 blocks per tile, odd
 * courses shifted half a block, so this shader finds each block's cell, hashes it (with the tile it sits in) and tints it
 * darker, redder or browner, a few nearly black-brown. Switched off (uniform 0) whenever the painted Performance look shows.
 */
function blockVariety(material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial): { set(on: boolean): void } {
  const on = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBlockVariety = on;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uBlockVariety;
float blockHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float blotchNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(blockHash(vec3(i, 1.0)), blockHash(vec3(i + vec2(1.0, 0.0), 1.0)), f.x),
             mix(blockHash(vec3(i + vec2(0.0, 1.0), 1.0)), blockHash(vec3(i + 1.0, 1.0)), f.x), f.y);
}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
      if (uBlockVariety > 0.5) {
        vec2 tileId = floor(vMapUv);
        vec2 f = fract(vMapUv);
        float row = floor(f.y * 4.0);
        float col = floor(fract(f.x + 0.25 * mod(row, 2.0)) * 2.0); // odd courses are shifted half a block
        float h = blockHash(vec3(tileId * 4.0 + vec2(col, row), row * 2.0 + col));
        float j = blockHash(vec3(tileId + 7.0, row * 2.0 + col + 3.0));
        vec3 tone = vec3(1.0);
        if (h > 0.30 && h <= 0.50) tone = vec3(0.70, 0.67, 0.64);        // darker
        else if (h > 0.50 && h <= 0.72) tone = vec3(1.0, 0.74, 0.62);    // redder
        else if (h > 0.72 && h <= 0.90) tone = vec3(0.80, 0.66, 0.50);   // browner
        else if (h > 0.90) tone = vec3(0.55, 0.45, 0.36);                // dark brown
        diffuseColor.rgb *= tone * (0.92 + 0.14 * j);
        // old pink powder splatted on the stone: ragged, see-through, dusty blotches, one candidate per 1.3 tile cell
        vec2 g = vMapUv * 0.77;
        vec2 cell = floor(g);
        float spot = blockHash(vec3(cell, 11.0));
        if (spot > 0.9) {
          vec2 c = cell + 0.25 + 0.5 * vec2(blockHash(vec3(cell, 12.0)), blockHash(vec3(cell, 13.0)));
          float d = length(g - c) / (0.18 + 0.2 * blockHash(vec3(cell, 14.0)));
          d += (blotchNoise(g * 9.0) - 0.5) * 0.7;
          float blob = 1.0 - smoothstep(0.55, 1.0, d);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.20, 0.30), blob * 0.36);
        }
      }`);
  };
  material.customProgramCacheKey = () => "blockVariety";
  return { set(v) { const next = v ? 1 : 0; if (on.value !== next) { on.value = next; } } };
}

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
  const variety = kind === "coliseum_sandstone" ? blockVariety(material) : null;
  return (high) => {
    variety?.set(high && ready);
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
