import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { expect, it } from "vitest";
import { TERRAIN, terrainMaterial, disposeTerrainTextures } from "../src/game/yeet/terrainMaterials";
import { renderBudget, splitScale } from "../src/core/quality";

it("uses repeat wrapping, sRGB colour and linear OpenGL normal/roughness maps", () => {
  for (const kind of Object.keys(TERRAIN) as (keyof typeof TERRAIN)[]) {
    const mat = terrainMaterial(kind) as THREE.MeshStandardMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(mat.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
    expect(mat.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);
    for (const map of [mat.map!, mat.normalMap!, mat.roughnessMap!]) {
      expect([map.wrapS, map.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
    }
    mat.dispose();
  }
  disposeTerrainTextures();
});

it("low detail (weak GPUs) keeps only the colour map, on a cheaper lit material", () => {
  renderBudget.lowDetail = true;
  try {
    const mat = terrainMaterial("sand");
    expect(mat).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect((mat as THREE.MeshLambertMaterial).normalMap).toBeNull();
    mat.dispose();
  } finally { renderBudget.lowDetail = false; disposeTerrainTextures(); }
});

it("renders split views at a lower resolution, more so on weak devices and with more views", () => {
  expect([1, 2, 3, 4].map((n) => splitScale(n, "low"))).toEqual([1, 0.85, 0.7, 0.7]);
  expect([1, 2, 3, 4].map((n) => splitScale(n, "high"))).toEqual([1, 0.9, 0.8, 0.8]);
  expect(splitScale(0, "low")).toBe(1);
});

it("ships all fifteen optimised maps with source provenance and intact checksums", () => {
  const assets = JSON.parse(readFileSync("docs/licenses/terrain-sources.json", "utf8")) as {
    license: string; maps: Record<string, { file: string; shipped_sha256: string; size: number }>;
  }[];
  expect(assets).toHaveLength(5);
  for (const asset of assets) {
    expect(asset.license).toBe("CC0-1.0");
    expect(Object.keys(asset.maps).sort()).toEqual(["color", "normal", "roughness"]);
    for (const map of Object.values(asset.maps)) {
      const bytes = readFileSync(`public/assets/textures/terrain/${map.file}`);
      expect(map.size).toBe(512);
      expect(bytes.subarray(0, 2)).toEqual(Buffer.from([255, 216]));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(map.shipped_sha256);
    }
  }
});
