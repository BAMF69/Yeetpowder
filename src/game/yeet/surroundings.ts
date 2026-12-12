// ---------------------------------------------------------------------------
// surroundings.ts
// Purpose : Draws the world beyond an outdoor arena, including distant terrain, silhouettes and high clouds.
//           Shark Island keeps its existing sea as the ground layer.
// Usage   : const s = buildSurroundings(level); scene.add(s.group); ... s.dispose()
// Notes   : Visual only, never collides (the level's own hidden bounds still stop you). Sits SINK m below the
//           floor top, so the level's floor always draws over it (no z-fighting). Uses the CC0 Poly Haven maps
//           already loaded for the level (terrainMaterials.ts), with world-space UVs at their usual tile size.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Level } from "../../core/yeet/levels";
import { levelLookFor, type LevelLook } from "../../core/yeet/levelLook";
import { DIRT_TINT, TERRAIN, terrainHighSwap, terrainMaterial, type HighTerrainKind, type TerrainKind } from "./terrainMaterials";
import { highSurfaces } from "./surfaceTextures";
import { buildIslandShore } from "./islandShore";
import { buildGroundDecals } from "./groundDecals";

/** Plane size (m; wide enough that the haze, pushed out with height by hazeFor, hides its edge) and how far under the floor top it lies. */
// sink 0.04 -> 0.15 and a depth offset (playtest 2026-11-29: seen from the copter's height the ground under the
// arena still flickered through its floor: depth precision at 100+ m is coarser than 4 cm)
export const SURROUNDINGS = { size: 4000, sink: 0.15, depthOffset: 4 } as const;
/** Which surface surrounds each level family, and its tint (dusty yard asphalt; junkyard dirt from the sand maps). */
// `high`: the generated map the ground swaps to when Textures is High (A-0058), the same as the floor inside (room.ts),
// so the fence and the stadium stand on one continuous ground. Same tile size as `kind`, so the UVs do not change.
const LOOK: { prefix: string; kind: TerrainKind; tint: string; high?: HighTerrainKind }[] = [
  { prefix: "industrial", kind: "asphalt", tint: "#d6d6d2" },
  { prefix: "junkyard", kind: "sand", tint: DIRT_TINT, high: "junkyard_dirt" }, // the same dirt as the yard floor (room.ts "dirt")
  { prefix: "coliseum", kind: "sand", tint: "#c9b48f", high: "coliseum_sand" },
];

/**
 * Outdoor haze for a camera `height` m above the floor: the usual 70-260 m on the ground, pushed out as you climb
 * so the Gatling Copter looks down on the yard and the land round it instead of a grey wall (camera far follows).
 */
export function hazeFor(height: number, base: { near: number; far: number } = { near: 70, far: 260 }): { near: number; far: number } {
  const h = Math.max(0, height - 10);
  return { near: base.near + h * 1.6, far: base.far + h * 4 };
}

export function surroundingsLook(level: Pick<Level, "id" | "outdoor" | "water">): { kind: TerrainKind; tint: string; high?: HighTerrainKind } | null {
  if (!level.outdoor || level.water) return null;
  return LOOK.find((l) => level.id.startsWith(l.prefix)) ?? { kind: "sand", tint: "#a89474" };
}

/**
 * A gradient sky for levels with a `sky` look (levelLook.ts): top to middle to horizon by height, plus a warm glow round
 * the sun. Vertex colours only, no texture. Radius 240 sits inside the camera's 300 m far plane; it ignores fog and depth
 * and draws first, so everything else paints over it. The horizon colour is the fog colour, so distant haze melts into it.
 */
function buildSkyDome(sky: NonNullable<LevelLook["sky"]>, sun: LevelLook["sun"]): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(240, 48, 24);
  const position = geometry.getAttribute("position");
  const top = new THREE.Color(sky.top), mid = new THREE.Color(sky.mid), horizon = new THREE.Color(sky.horizon), glow = new THREE.Color(sky.glow);
  const toSun = new THREE.Vector3(...sun.position).normalize();
  const colors = new Float32Array(position.count * 3);
  const c = new THREE.Color(), dir = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    dir.fromBufferAttribute(position, i).normalize();
    const h = Math.max(0, dir.y); // 0 at the horizon, 1 straight up
    if (h < 0.35) c.copy(horizon).lerp(mid, h / 0.35); else c.copy(mid).lerp(top, Math.min(1, (h - 0.35) / 0.65));
    const toward = Math.max(0, dir.dot(toSun));
    c.lerp(glow, Math.min(0.85, Math.pow(toward, 14) * 0.5 + Math.pow(toward, 220) * 0.6)); // a wide warm halo and a small bright core
    c.toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false }));
  dome.name = "surroundings:sky";
  dome.renderOrder = -1000;
  dome.frustumCulled = false;
  return dome;
}

function buildHorizon(level: Pick<Level, "id" | "water">): THREE.BufferGeometry {
  const shapes: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, tint: string, x: number, y: number, z: number) => {
    if (geometry.index) {
      const indexed = geometry;
      geometry = indexed.toNonIndexed();
      indexed.dispose();
    }
    geometry.translate(x, y, z);
    geometry.deleteAttribute("normal");
    geometry.deleteAttribute("uv");
    const color = new THREE.Color(tint);
    const values = new Float32Array(geometry.getAttribute("position").count * 3);
    for (let i = 0; i < values.length; i += 3) color.toArray(values, i);
    geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
    shapes.push(geometry);
  };
  const industrial = level.id.startsWith("industrial");
  const junkyard = level.id.startsWith("junkyard");
  const water = level.water?.y ?? 0;
  const hill = (width: number, height: number, depth: number, turn: number) =>
    new THREE.IcosahedronGeometry(1, 1).scale(width, height, depth).rotateY(turn);
  for (let i = 0; i < 10; i++) {
    const angle = i * Math.PI / 5 + 0.18;
    const x = Math.cos(angle), z = Math.sin(angle);
    if (level.water) {
      // Keep open water between islands and between the silhouettes and the playable sea stacks.
      if (i % 3 === 1) continue;
      const distance = 148 + (i % 3) * 27;
      add(hill(27 + (i % 3) * 7, 12 + (i % 4) * 3, 17, -angle),
        i % 2 ? "#688484" : "#718c82", x * distance, water - 1, z * distance);
      continue;
    }
    const distance = 177 + (i % 3) * 14;
    add(hill(41, 14 + (i % 4) * 5, 28, -angle),
      industrial ? "#898d86" : junkyard ? "#8a7663" : "#a99577", x * distance, -2, z * distance);
    if (industrial && i % 2 === 0) {
      const bx = x * 127, bz = z * 127;
      add(new THREE.BoxGeometry(27, 12, 15).rotateY(-angle), "#777e80", bx, 6, bz);
      add(new THREE.BoxGeometry(14, 7, 14).rotateY(-angle), "#92978f", bx - z * 15, 3.5, bz + x * 15);
      add(new THREE.CylinderGeometry(1.5, 2.1, 25, 8), "#82716a", bx + z * 8, 12.5, bz - x * 8);
    } else if (junkyard && i % 2 === 0) {
      add(hill(17, 4, 9, -angle), "#75695e", x * 105, 0, z * 105);
      add(hill(11, 5, 7, -angle), "#817569", x * 112 - z * 14, 0, z * 112 + x * 14);
    } else if (level.id === "coliseum" && i % 2 === 0) {
      for (let pillar = -1; pillar <= 1; pillar++) {
        const offset = pillar * 5;
        add(new THREE.BoxGeometry(2.2, 7, 2.2), "#a6977e", x * 104 - z * offset, 3.5, z * 104 + x * offset);
      }
      add(new THREE.BoxGeometry(2.2, 1.4, 11).rotateY(-angle), "#b0a086", x * 104, 7, z * 104);
    }
  }
  const combined = mergeGeometries(shapes);
  for (const shape of shapes) shape.dispose();
  return combined;
}

/** Soft-edged, sparse cloud wisps with vertex alpha and no texture or per-frame work. */
function buildClouds(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3 + 0.4;
    const x = Math.cos(angle) * 131, z = Math.sin(angle) * 131;
    const y = 80 + (i % 3) * 9;
    for (let edge = 0; edge < 12; edge++) {
      positions.push(x, y, z);
      colors.push(1, 1, 1, 0.19);
      for (const step of [edge, edge + 1]) {
        const phase = step * Math.PI / 6;
        positions.push(x + Math.cos(phase) * (30 + (i % 2) * 11), y, z + Math.sin(phase) * 6);
        colors.push(1, 1, 1, 0);
      }
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
}

export function buildSurroundings(level: Pick<Level, "id" | "arena" | "pickups" | "outdoor" | "water">): { group: THREE.Group; dispose(): void; /** Call every frame with the split-screen view count: swaps the ground to its High map as the Textures setting says. */ textures(views: number): void } {
  const group = new THREE.Group();
  group.name = "surroundings";
  if (!level.outdoor) return { group, dispose: () => {}, textures: () => {} };
  if (/^(?:(?:industrial|junkyard|island)(?:-party)?|coliseum)$/.test(level.id)) {
    const horizon = new THREE.Mesh(buildHorizon(level), new THREE.MeshBasicMaterial({ vertexColors: true }));
    horizon.name = "surroundings:horizon";
    const clouds = new THREE.Mesh(buildClouds(), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    clouds.name = "surroundings:clouds";
    group.add(horizon, clouds);
  }
  const levelLook = levelLookFor(level.id);
  if (level.outdoor && levelLook.sky) group.add(buildSkyDome(levelLook.sky, levelLook.sun));
  const look = surroundingsLook(level);
  let showHigh: ((high: boolean) => void) | null = null;
  if (look) {
    const geometry = new THREE.PlaneGeometry(SURROUNDINGS.size, SURROUNDINGS.size);
    const uv = geometry.getAttribute("uv");
    const repeats = SURROUNDINGS.size / TERRAIN[look.kind].tile;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * repeats, uv.getY(i) * repeats);
    const material = terrainMaterial(look.kind, look.tint);
    if (look.high) showHigh = terrainHighSwap(material, look.high);
    material.polygonOffset = true; // drawn as if a little further away: the arena floor always wins the depth test
    material.polygonOffsetFactor = SURROUNDINGS.depthOffset;
    material.polygonOffsetUnits = SURROUNDINGS.depthOffset;
    const ground = new THREE.Mesh(geometry, material);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -SURROUNDINGS.sink;
    ground.receiveShadow = false;
    ground.name = "surroundings:ground";
    group.add(ground);
  }
  // tire tracks and pink stains on the level's own ground (junkyard and coliseum): hidden until Textures is High
  const decals = buildGroundDecals(level);
  if (decals) group.add(decals.mesh);
  const shore = buildIslandShore(level); // Shark Island's shallows and wet foot (High only)
  if (shore) group.add(shore.group);
  return { group, textures: (views) => { const high = highSurfaces(views); showHigh?.(high); decals?.show(high); shore?.show(high); }, dispose: () => {
    decals?.dispose();
    shore?.dispose();
    group.removeFromParent();
    for (const child of group.children) {
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    group.clear();
  } };
}
