// ---------------------------------------------------------------------------
// groundDecals.ts
// Purpose : Paints a level's ground marks (src/core/yeet/groundMarks.ts: tire tracks, scratched rings, pink Yeetpowder
//           stains, soft patches) onto one transparent canvas and lays it on the floor as a decal.
// Usage   : const d = buildGroundDecals(level); if (d) scene.add(d.mesh); ... d.dispose()
//           (surroundings.ts does this for every outdoor level, so solo, couch and spectator worlds all get it)
// Notes   : The canvas is drawn in WORLD METRES (a transform maps metres to pixels), so widths read as real tyre
//           and stain sizes. A lit Lambert material, so shadows and sunlight still fall on it; polygonOffset plus a
//           3 cm lift, like the lane paint (props.ts), so weak tablet depth buffers do not make it fight the floor.
//           Resolution drops on weak GPUs (renderBudget.lowDetail). Strokes are broken into worn chunks of random
//           strength, never one clean line. Seeded (stain.seed), so the same pixels every launch.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-12
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { groundMarksFor, type GroundMarks, type Stain, type Track } from "../../core/yeet/groundMarks";
import type { Level } from "../../core/yeet/levels";
import { renderBudget } from "../../core/quality";
import { installedIosApp } from "../modelLoader";

/** Pixels per metre: 10 cm per pixel is plenty for a 30 cm tyre, 5 cm is crisper where the budget allows. */
const PX_PER_M = { full: 20, low: 8 } as const;
/** Longest canvas side (px): the 100 m Party yard would otherwise be a 16 MB texture. */
const MAX_SIDE = 1536;
/** The Yeetpowder pink (the title art's blast colour), as r,g,b. */
const PINK = "255,95,170";
const LIFT = 0.03;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A tyre path in worn chunks: a soft shoulder, the dark track, then a broken tread line, each chunk a bit different. */
function drawTrack(g: CanvasRenderingContext2D, t: Track, rand: () => number): void {
  g.lineCap = "round";
  g.lineJoin = "round";
  for (let i = 0; i + 1 < t.pts.length;) {
    const end = Math.min(t.pts.length - 1, i + 3 + Math.floor(rand() * 5));
    const wear = (0.55 + rand() * 0.45) * t.strength;
    const stroke = (width: number, colour: string, alpha: number, dash?: number[]) => {
      g.setLineDash(dash ?? []);
      g.strokeStyle = `rgba(${colour},${(alpha * wear).toFixed(3)})`;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(t.pts[i].x, t.pts[i].z);
      for (let k = i + 1; k <= end; k++) g.lineTo(t.pts[k].x, t.pts[k].z);
      g.stroke();
    };
    stroke(t.width * 2.4, "232,196,156", 0.16); // loosened dirt either side
    stroke(t.width, "52,30,16", 0.34); // the pressed track
    stroke(t.width * 0.7, "30,16,8", 0.3, [t.width * 0.5, t.width * 0.45]); // tread blocks
    i = end;
  }
  g.setLineDash([]);
}

/** One splash of Yeetpowder: a soft pink pool, a lumpy core, throw-off streaks and droplets. */
function drawStain(g: CanvasRenderingContext2D, s: Stain): void {
  const rand = rng(s.seed);
  const pool = g.createRadialGradient(s.x, s.z, 0, s.x, s.z, s.r * 1.25);
  pool.addColorStop(0, `rgba(${PINK},0.5)`);
  pool.addColorStop(0.55, `rgba(${PINK},0.26)`);
  pool.addColorStop(1, `rgba(${PINK},0)`);
  g.fillStyle = pool;
  g.beginPath(); g.arc(s.x, s.z, s.r * 1.25, 0, Math.PI * 2); g.fill();
  for (let i = 0, n = 7 + Math.floor(rand() * 5); i < n; i++) { // the lumpy core
    const a = rand() * Math.PI * 2, d = rand() * s.r * 0.5;
    g.fillStyle = `rgba(${PINK},${(0.18 + rand() * 0.22).toFixed(2)})`;
    g.beginPath(); g.arc(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, s.r * (0.18 + rand() * 0.3), 0, Math.PI * 2); g.fill();
  }
  g.lineCap = "round";
  for (let i = 0, n = 9 + Math.floor(rand() * 8); i < n; i++) { // streaks thrown outward
    const a = rand() * Math.PI * 2, from = s.r * (0.3 + rand() * 0.4), len = s.r * (0.5 + rand() * 1.1);
    g.strokeStyle = `rgba(255,130,195,${(0.2 + rand() * 0.3).toFixed(2)})`;
    g.lineWidth = 0.03 + rand() * 0.07;
    g.beginPath();
    g.moveTo(s.x + Math.cos(a) * from, s.z + Math.sin(a) * from);
    g.lineTo(s.x + Math.cos(a) * (from + len), s.z + Math.sin(a) * (from + len));
    g.stroke();
  }
  for (let i = 0, n = 16 + Math.floor(rand() * 14); i < n; i++) { // droplets
    const a = rand() * Math.PI * 2, d = s.r * (0.5 + rand() * 1.3);
    g.fillStyle = `rgba(255,115,185,${(0.3 + rand() * 0.4).toFixed(2)})`;
    g.beginPath(); g.arc(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, 0.03 + rand() * 0.1, 0, Math.PI * 2); g.fill();
  }
}

/** Paints marks onto `g`, whose transform already maps metres to pixels. Exported for the tests and a preview page. */
export function paintMarks(g: CanvasRenderingContext2D, marks: GroundMarks): void {
  const rand = rng(0xd1a7);
  for (const p of marks.patches) { // soft light and dark blotches first, under everything
    const grad = g.createRadialGradient(p.x, p.z, 0, p.x, p.z, p.r);
    const colour = p.tone > 0 ? "255,232,196" : "40,22,10";
    grad.addColorStop(0, `rgba(${colour},${p.strength.toFixed(3)})`);
    grad.addColorStop(1, `rgba(${colour},0)`);
    g.fillStyle = grad;
    g.beginPath(); g.arc(p.x, p.z, p.r, 0, Math.PI * 2); g.fill();
  }
  for (const t of marks.tracks) drawTrack(g, t, rand);
  for (const s of marks.stains) drawStain(g, s);
}

export function buildGroundDecals(level: Pick<Level, "id" | "arena" | "pickups" | "outdoor" | "water">): { mesh: THREE.Mesh; dispose(): void } | null {
  const marks = groundMarksFor(level);
  if (!marks) return null;
  const w = marks.x1 - marks.x0, h = marks.z1 - marks.z0;
  const ppm = Math.min(renderBudget.lowDetail ? PX_PER_M.low : PX_PER_M.full, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * ppm);
  canvas.height = Math.ceil(h * ppm);
  const g = canvas.getContext("2d");
  if (!g) return null; // no canvas: the bare ground is fine
  g.setTransform(canvas.width / w, 0, 0, canvas.height / h, -marks.x0 * canvas.width / w, -marks.z0 * canvas.height / h);
  paintMarks(g, marks);
  g.setTransform(1, 0, 0, 1, 0, 0);
  // Same upload rule as paint.ts: the installed iOS app cannot take a canvas straight into WebGL.
  const texture = installedIosApp()
    ? new THREE.DataTexture(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
    : new THREE.CanvasTexture(canvas);
  if (texture instanceof THREE.DataTexture) {
    texture.flipY = true;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
  }
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(w, h);
  const material = new THREE.MeshLambertMaterial({
    map: texture, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2; // canvas row 0 is the plane's +y edge, which lands on world z = z0 (the north edge)
  mesh.position.set((marks.x0 + marks.x1) / 2, LIFT, (marks.z0 + marks.z1) / 2);
  mesh.receiveShadow = true;
  mesh.name = "surroundings:ground-decals";
  mesh.renderOrder = 1;
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); texture.dispose(); } };
}
