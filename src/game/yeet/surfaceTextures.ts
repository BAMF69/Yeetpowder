// ---------------------------------------------------------------------------
// surfaceTextures.ts
// Purpose : The High surface textures for the rooms: one 512 px image per surface that has one, fetched only when
//           High is on, over the code-painted texture that is already showing. A failed download keeps the paint.
// Usage   : setSurfaceSource((views) => highTextures(...))     // main.ts, once
//           if (highSurfaces(views)) loadSurface("steel")?.then((t) => t && (material.map = t))
//           disposeSurfaces() when the world closes
// Notes   : Add a surface: put <name>.png in assets_src/textures/, run python tools/art/prepare_surfaces.py, add its
//           paint kind to FILES, log it in docs/ASSET_LOG.md.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-08
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { loadImageSoft } from "./assetFetch";
import type { PaintKind } from "./paint";

const FILES: Partial<Record<PaintKind, string>> = {
  steel: "assets/textures/surfaces/steel.jpg",
  crate: "assets/textures/surfaces/crate.jpg",
  light: "assets/textures/surfaces/light.jpg",
  ceiling: "assets/textures/surfaces/ceiling.jpg",
  band: "assets/textures/surfaces/band.jpg",
  hazard: "assets/textures/surfaces/hazard.jpg",
};

let allowed: (views: number) => boolean = () => false;
const cache = new Map<PaintKind, Promise<THREE.Texture | null>>();

export function setSurfaceSource(source: (views: number) => boolean): void {
  allowed = source;
}

/** Whether High shows right now for this many split-screen views. */
export function highSurfaces(views: number): boolean {
  return allowed(views);
}

/** The High texture for a surface (null if its download failed), or undefined when it has none. */
export function loadSurface(kind: PaintKind): Promise<THREE.Texture | null> | undefined {
  const url = FILES[kind];
  if (!url) return undefined;
  let pending = cache.get(kind);
  if (!pending) {
    pending = loadImageSoft(url, "textures").then((image) => {
      if (!image) return null;
      const t = new THREE.Texture(image);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      t.needsUpdate = true;
      return t;
    });
    cache.set(kind, pending);
  }
  return pending;
}

export function disposeSurfaces(): void {
  for (const pending of cache.values()) void pending.then((t) => t?.dispose());
  cache.clear();
}
