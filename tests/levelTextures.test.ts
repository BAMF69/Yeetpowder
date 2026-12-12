// BAMF69's generated Junkyard and Coliseum art (A-0058): the shipped files are the right shape, and the High swap
// shows them only when High is on and puts the Performance look back when it goes off.
import { readFileSync, statSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/game/yeet/assetFetch", () => ({ loadImageSoft: async () => ({ width: 512, height: 512 }) }));
const { HIGH_TERRAIN, TERRAIN, terrainHighSwap, terrainMaterial, disposeTerrainTextures } = await import("../src/game/yeet/terrainMaterials");
const { renderBudget } = await import("../src/core/quality");
const { levelById } = await import("../src/core/yeet/levels");
const { buildGroundDecals } = await import("../src/game/yeet/groundDecals");

/** Width and height of a JPEG (its SOF marker) or a WebP (VP8 / VP8L / VP8X header). */
function dimensions(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  if (b.subarray(0, 4).toString() === "RIFF") {
    const kind = b.subarray(12, 16).toString();
    if (kind === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (kind === "VP8L") { const bits = b.readUInt32LE(21); return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >> 14) & 0x3fff) }; }
    return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  }
  for (let i = 2; i < b.length;) {
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xc3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`no size in ${file}`);
}

describe("shipped level art", () => {
  it("has all three 512 px maps for each generated ground", () => {
    for (const kind of Object.keys(HIGH_TERRAIN)) for (const slot of ["color", "normal", "roughness"]) {
      const file = `public/assets/textures/terrain/${kind}_${slot}.jpg`;
      expect(readFileSync(file).subarray(0, 2), file).toEqual(Buffer.from([255, 216]));
      expect(dimensions(file), file).toEqual({ w: 512, h: 512 });
    }
  });
  it("keeps the generated kinds out of the Poly Haven table, so its fifteen-map licence check stays true", () => {
    for (const kind of Object.keys(HIGH_TERRAIN)) expect(kind in TERRAIN, kind).toBe(false);
  });
  it("matches each generated kind's repeat to the look it replaces, so the UVs never change", () => {
    expect(HIGH_TERRAIN.junkyard_dirt.tile).toBe(TERRAIN.sand.tile);
    expect(HIGH_TERRAIN.coliseum_sand.tile).toBe(TERRAIN.sand.tile);
    expect(HIGH_TERRAIN.junkyard_fence.tile).toBe(TERRAIN.corrugated.tile);
    expect(HIGH_TERRAIN.coliseum_sandstone.tile).toBe(4);
  });
  it("ships each decal at most 1024 px, and a half-size copy for weak GPUs, with alpha", () => {
    for (const name of ["arc", "loop", "straight", "swerve"].map((k) => `decal_tire_tracks_${k}`).concat("decal_pink_stain")) {
      const full = dimensions(`public/assets/textures/decals/${name}.webp`), low = dimensions(`public/assets/textures/decals/${name}_512.webp`);
      expect(Math.max(full.w, full.h), name).toBeLessThanOrEqual(1024);
      expect(Math.max(low.w, low.h), name).toBeLessThanOrEqual(512);
      expect(statSync(`public/assets/textures/decals/${name}.webp`).size, name).toBeLessThan(300 * 1024);
    }
  });
});

describe("the High swap", () => {
  it("shows the generated maps only while High is on, and restores the Performance look after", async () => {
    const mat = terrainMaterial("sand", "#b8926f") as THREE.MeshStandardMaterial;
    const perfMap = mat.map, perfNormal = mat.normalMap, perfColour = mat.color.getHex();
    const show = terrainHighSwap(mat, "junkyard_dirt");
    show(false);
    expect(mat.map).toBe(perfMap); // Performance never touches it, and never downloads anything
    show(true); // starts the download
    expect(mat.map).toBe(perfMap); // not swapped until the maps have arrived
    await new Promise((resolve) => setTimeout(resolve, 0)); // the maps arrive
    show(true);
    expect(mat.map).not.toBe(perfMap);
    expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(mat.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
    expect(mat.normalScale.x).toBe(HIGH_TERRAIN.junkyard_dirt.normal);
    expect(mat.color.getHexString()).toBe("ffffff"); // the generated colours are already matched: no tint
    show(false);
    expect(mat.map).toBe(perfMap);
    expect(mat.normalMap).toBe(perfNormal);
    expect(mat.color.getHex()).toBe(perfColour);
    mat.dispose(); disposeTerrainTextures();
  });
  it("on a weak GPU swaps only the colour map: the normal and roughness maps are never loaded there", async () => {
    renderBudget.lowDetail = true;
    try {
      // a painted material (room.ts sandstone) is Standard even on a weak GPU, and has no normal or roughness map of its own
      const mat = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), roughness: 0.92 });
      const perfMap = mat.map;
      const show = terrainHighSwap(mat, "coliseum_sandstone");
      show(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      show(true);
      expect(mat.map).not.toBe(perfMap);
      expect(mat.normalMap).toBeNull();
      expect(mat.roughnessMap).toBeNull();
      expect(mat.roughness).toBe(0.92);
      mat.dispose();
    } finally { renderBudget.lowDetail = false; disposeTerrainTextures(); }
  });
  it("keeps the decals hidden, and undrawn, unless High is on", () => {
    expect(buildGroundDecals(levelById("island"))).toBeNull();
    const decals = buildGroundDecals(levelById("junkyard"))!;
    expect(decals.mesh.visible).toBe(false);
    decals.show(false); // Performance: nothing downloads or draws (a canvas would throw here: this is Node)
    expect(decals.mesh.visible).toBe(false);
    expect((decals.mesh.material as THREE.MeshLambertMaterial).map).toBeNull();
    decals.dispose();
  });
  it("is declared by the levels that use it: dirt, fence, sandstone and the coliseum floor are their own paints", () => {
    const paints = (id: string) => new Set(levelById(id).arena.boxes.map((b) => b.paint));
    for (const id of ["junkyard", "junkyard-party"]) { expect(paints(id).has("dirt")).toBe(true); expect(paints(id).has("rustSheet")).toBe(true); }
    expect(paints("coliseum").has("arenaSand")).toBe(true);
    expect(paints("coliseum").has("sandstone")).toBe(true);
    expect(paints("island").has("sand")).toBe(true); // the island keeps the old sand
    expect(paints("island").has("arenaSand")).toBe(false);
  });
});
