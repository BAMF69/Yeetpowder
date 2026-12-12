// ---------------------------------------------------------------------------
// groundDecals.ts
// Purpose : Lays a level's ground marks (src/core/yeet/groundMarks.ts) on the floor as one transparent decal: BAMF69's
//           tire-track images, the pink-stain sheet (A-0058) and soft light/dark patches that break up the texture repeat.
// Usage   : const d = buildGroundDecals(level); if (d) scene.add(d.mesh); each frame d.show(highSurfaces(views)); d.dispose()
//           (surroundings.ts does this for every outdoor level, so solo, couch and spectator worlds all get it)
// Notes   : High-only (BAMF69, 2026-12-12), like the generated ground maps: at Performance nothing downloads, draws or
//           shows. The first show(true) fetches the images and draws ONE canvas in WORLD METRES (a transform maps metres
//           to pixels), so every image is placed at its real size. A lit Lambert material, so shadows and sunlight still
//           fall on it; polygonOffset plus a 3 cm lift, like the lane paint (props.ts), so weak tablet depth buffers do
//           not make it fight the floor. Images ship at 1024 px, or 512 px on weak GPUs (renderBudget.lowDetail). If an
//           image will not load, that mark is left out and the bare ground shows: never a placeholder.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-12
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { groundMarksFor, type GroundMarks, type SkidKind } from "../../core/yeet/groundMarks";
import type { Level } from "../../core/yeet/levels";
import { renderBudget } from "../../core/quality";
import { installedIosApp } from "../modelLoader";
import { loadImageSoft } from "./assetFetch";

/** Pixels per metre: 10 cm per pixel is plenty for a 25 cm tyre, 5 cm is crisper where the budget allows. */
const PX_PER_M = { full: 20, low: 8 } as const;
/** Longest canvas side (px): the 100 m Party yard would otherwise be a 16 MB texture. */
const MAX_SIDE = 1536;
const LIFT = 0.03;
/** The stain sheet is a 3 x 2 grid of cells (decal_pink_stain: 2048 x 1024 at source). */
const STAIN_GRID = { cols: 3, rows: 2 } as const;

type ArtName = SkidKind | "stain";
const FILES: Record<ArtName, string> = {
  arc: "decal_tire_tracks_arc", loop: "decal_tire_tracks_loop", straight: "decal_tire_tracks_straight",
  swerve: "decal_tire_tracks_swerve", stain: "decal_pink_stain",
};
const art = new Map<ArtName, CanvasImageSource>();
let loading: Promise<void> | undefined;

/** Fetches the five decal images (once). A failed one is logged by loadImageSoft and left out. */
export function loadDecalArt(): Promise<void> {
  return loading ??= Promise.all((Object.keys(FILES) as ArtName[]).map(async (name) => {
    const suffix = renderBudget.lowDetail ? "_512" : "";
    const image = await loadImageSoft(`assets/textures/decals/${FILES[name]}${suffix}.webp`, "decals");
    if (image) art.set(name, image as CanvasImageSource);
  })).then(() => {});
}

export function disposeDecalArt(): void {
  art.clear();
  loading = undefined;
}

const size = (image: CanvasImageSource): { w: number; h: number } => {
  const i = image as { width: number; height: number };
  return { w: i.width, h: i.height };
};

/** Paints marks onto `g`, whose transform already maps metres to pixels. Exported for the tests and a preview page. */
export function paintMarks(g: CanvasRenderingContext2D, marks: GroundMarks): void {
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high"; // a 1024 px image drawn about 90 px wide: the plain filter would alias the thin tracks
  for (const p of marks.patches) { // soft light and dark blotches first, under everything
    const grad = g.createRadialGradient(p.x, p.z, 0, p.x, p.z, p.r);
    const colour = p.tone > 0 ? "255,232,196" : "40,22,10";
    grad.addColorStop(0, `rgba(${colour},${p.strength.toFixed(3)})`);
    grad.addColorStop(1, `rgba(${colour},0)`);
    g.fillStyle = grad;
    g.beginPath(); g.arc(p.x, p.z, p.r, 0, Math.PI * 2); g.fill();
  }
  for (const s of marks.skids) {
    const image = art.get(s.kind);
    if (!image) continue;
    g.save();
    g.globalAlpha = s.strength;
    g.translate(s.x, s.z);
    g.rotate(s.rot);
    g.scale(s.flip ? -1 : 1, 1);
    g.drawImage(image, -s.across / 2, -s.along / 2, s.across, s.along);
    g.restore();
  }
  const sheet = art.get("stain");
  if (sheet) {
    const { w, h } = size(sheet);
    const cw = w / STAIN_GRID.cols, ch = h / STAIN_GRID.rows;
    // the dusty copy of the sheet: sand-coloured dust laid over the pink, same shapes (built once, only if a stain wants it)
    let dustySheet: CanvasImageSource | null = null;
    const dusty = (): CanvasImageSource => {
      if (dustySheet) return dustySheet;
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const cg = c.getContext("2d");
      if (!cg) return (dustySheet = sheet);
      cg.drawImage(sheet, 0, 0, w, h);
      cg.globalCompositeOperation = "source-atop";
      cg.fillStyle = "rgba(196,160,112,0.62)";
      cg.fillRect(0, 0, w, h);
      return (dustySheet = c);
    };
    for (const s of marks.stains) {
      const sx = (s.cell % STAIN_GRID.cols) * cw, sy = Math.floor(s.cell / STAIN_GRID.cols) * ch;
      const across = s.r * 2, down = across * ch / cw; // keep the cell's own shape
      g.save();
      g.translate(s.x, s.z);
      g.rotate(s.turn);
      g.globalAlpha = s.alpha;
      // a pixel in from each cell edge, so a neighbour's splat never bleeds in
      g.drawImage(s.dusty ? dusty() : sheet, sx + 1, sy + 1, cw - 2, ch - 2, -across / 2, -down / 2, across, down);
      g.restore();
    }
  }
}

/**
 * The decal mesh for a level, or null if it has none. It is hidden, and costs nothing, until `show(true)`: the images
 * download and the canvas is drawn the first time High is on (BAMF69, 2026-12-12: decals are High-only, like the ground
 * maps). `show(false)` hides it again. Call `show` every frame with whether High is on.
 */
export function buildGroundDecals(level: Pick<Level, "id" | "arena" | "pickups" | "outdoor" | "water">): { mesh: THREE.Mesh; show(high: boolean): void; dispose(): void } | null {
  const marks = groundMarksFor(level);
  if (!marks) return null;
  const w = marks.x1 - marks.x0, h = marks.z1 - marks.z0;
  const geometry = new THREE.PlaneGeometry(w, h);
  const material = new THREE.MeshLambertMaterial({
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2; // canvas row 0 is the plane's +y edge, which lands on world z = z0 (the north edge)
  mesh.position.set((marks.x0 + marks.x1) / 2, LIFT, (marks.z0 + marks.z1) / 2);
  mesh.receiveShadow = true;
  mesh.name = "surroundings:ground-decals";
  mesh.renderOrder = 1;
  mesh.visible = false;
  let texture: THREE.Texture | null = null;
  let asked = false, ready = false, disposed = false;

  /** Draws the canvas (art is loaded by now) and hands it to the material. */
  const build = (): void => {
    const ppm = Math.min(renderBudget.lowDetail ? PX_PER_M.low : PX_PER_M.full, MAX_SIDE / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w * ppm);
    canvas.height = Math.ceil(h * ppm);
    // Same upload rule as paint.ts: the installed iOS app cannot take a canvas straight into WebGL.
    const readBack = installedIosApp();
    const g = canvas.getContext("2d", { willReadFrequently: readBack });
    if (!g) return; // no canvas: the bare ground is fine
    g.setTransform(canvas.width / w, 0, 0, canvas.height / h, -marks.x0 * canvas.width / w, -marks.z0 * canvas.height / h);
    paintMarks(g, marks);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const t = readBack
      ? new THREE.DataTexture(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
      : new THREE.CanvasTexture(canvas);
    if (t instanceof THREE.DataTexture) {
      t.flipY = true;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
    }
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    texture = t;
    material.map = t;
    material.needsUpdate = true; // the material had no map when its shader first compiled
    ready = true;
  };

  return {
    mesh,
    show(high) {
      if (high && !asked) {
        asked = true;
        void loadDecalArt().then(() => { if (!disposed) build(); });
      }
      mesh.visible = high && ready;
    },
    dispose() { disposed = true; mesh.removeFromParent(); geometry.dispose(); material.dispose(); texture?.dispose(); },
  };
}
