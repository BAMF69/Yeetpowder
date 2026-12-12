// ---------------------------------------------------------------------------
// islandShore.ts
// Purpose : Shark Island's water's edge (A-0059): a turquoise shallows ring with foam round every piece of land that
//           stands in the sea, and a wet band (teal algae on the rock, dark damp sand) round the foot of the land at the
//           waterline. High textures only, like the ground maps (BAMF69, 2026-12-12): hidden and undownloaded otherwise.
// Usage   : const shore = buildIslandShore(level); if (shore) group.add(shore.group); each frame shore.show(high); shore.dispose()
// Notes   : The shallows art is one round ring (a hole in the middle). A square island cannot wear a round ring, so each
//           piece of land gets a strip whose UVs walk the ring's radial profile: inner edge on the land's outline, outer
//           edge `width` m out, rounded at the corners; the angle it samples drifts along the edge so the foam rim is not
//           one repeated line. The ring floats 10 cm over the water (the water is see-through and writes depth, so a ring
//           under it would be mostly hidden). Wet bands are quads on the vertical faces between a little under the water
//           and 0.8 m over it (the strips are 4 x 1 m, teal at the bottom). The duel island's four platforms are drawn as
//           sea-stack models (levelArt.ts) that carry their own waterline, so they get a ring but no band. Caustics
//           (island_caustics) are not used here: a tile that size repeats visibly over the open sea.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-12
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { Level } from "../../core/yeet/levels";
import { renderBudget } from "../../core/quality";
import { loadImageSoft } from "./assetFetch";

/** The ring art's radial profile: where its hole ends and where it has faded out (fractions of the image width). */
const RING_UV = { inner: 0.245, outer: 0.495 } as const;
const RING_LIFT = 0.1;
const BAND = { below: 0.2, height: 1, tileWidth: 4, out: 0.02 } as const;
const STEP = 0.5; // m between samples along an edge

interface Land { x0: number; x1: number; z0: number; z1: number; top: number; wet: "rock" | "sand"; band: boolean }

/** The boxes that stand in the water: sand or rock paint, bottom below the surface, top above it. */
export function shoreLand(level: Pick<Level, "id" | "arena" | "water">): Land[] {
  const water = level.water?.y;
  if (water === undefined || !/^island(?:-party)?$/.test(level.id)) return [];
  const land: Land[] = [];
  for (const b of level.arena.boxes) {
    if ((b.paint !== "sand" && b.paint !== "rock") || !(b.min.y < water && b.max.y > water)) continue;
    land.push({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, top: b.max.y, wet: b.paint,
      band: !(level.id === "island" && b.paint === "rock") });
  }
  return land;
}

/** Ring width (m): wide round the island, narrow round a causeway. */
export function ringWidth(l: Land): number {
  return Math.min(7, Math.max(3, 1.2 + 0.4 * Math.min(l.x1 - l.x0, l.z1 - l.z0)));
}

/** One land's ring as positions (x, z) and uvs: a strip whose inner edge is its outline. Exported for the tests. */
export function ringStrip(l: Land): { pos: number[]; uv: number[]; index: number[] } {
  const w = ringWidth(l);
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  let s = 0, count = 0;
  const add = (x: number, z: number, nx: number, nz: number) => {
    const angle = Math.atan2(nz, nx) + 0.5 * Math.sin(0.6 * s); // the drift along the edge
    const c = Math.cos(angle), d = Math.sin(angle);
    pos.push(x, z, x + nx * w, z + nz * w);
    uv.push(0.5 + c * RING_UV.inner, 0.5 + d * RING_UV.inner, 0.5 + c * RING_UV.outer, 0.5 + d * RING_UV.outer);
    // up-facing triangles (checked in islandShore.test.ts)
    if (count > 0) { const a = (count - 1) * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    count++;
  };
  // walk the outline: along each side (outward normal fixed), then round each corner (the normal turns 90 degrees)
  const sides: [number, number, number, number, number, number][] = [
    // from x,z  to x,z  normal x,z  (counter-clockwise seen from above, so the strip faces up)
    [l.x0, l.z0, l.x1, l.z0, 0, -1], [l.x1, l.z0, l.x1, l.z1, 1, 0],
    [l.x1, l.z1, l.x0, l.z1, 0, 1], [l.x0, l.z1, l.x0, l.z0, -1, 0],
  ];
  for (let i = 0; i < 4; i++) {
    const [ax, az, bx, bz, nx, nz] = sides[i];
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / STEP));
    for (let k = 0; k <= n; k++) { add(ax + (bx - ax) * k / n, az + (bz - az) * k / n, nx, nz); s += len / n; }
    const [, , , , mx, mz] = sides[(i + 1) % 4];
    for (let k = 1; k < 8; k++) { // the corner: the normal sweeps from this side's to the next side's
      const t = k / 8, px = nx * (1 - t) + mx * t, pz = nz * (1 - t) + mz * t, m = Math.hypot(px, pz);
      add(bx, bz, px / m, pz / m); s += 0.2;
    }
  }
  const first = 0, last = (count - 1) * 2; // close the loop
  index.push(last, first, last + 1, last + 1, first, first + 1);
  return { pos, uv, index };
}

const img = (path: string) => loadImageSoft(path, "terrain");

export function buildIslandShore(level: Pick<Level, "id" | "arena" | "water">): { group: THREE.Group; show(high: boolean): void; dispose(): void } | null {
  const land = shoreLand(level);
  if (land.length === 0) return null;
  const water = level.water!.y;
  const group = new THREE.Group();
  group.name = "surroundings:island-shore";
  group.visible = false;
  const owned: { dispose(): void }[] = [];

  // ---- the ring ----
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const l of land) {
    const strip = ringStrip(l), base = positions.length / 3;
    for (let i = 0; i < strip.pos.length; i += 2) positions.push(strip.pos[i], water + RING_LIFT, strip.pos[i + 1]);
    uvs.push(...strip.uv);
    for (const i of strip.index) indices.push(base + i);
  }
  const ringGeometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  ringGeometry.setIndex(indices);
  // The ring is 10 cm over the water, which a depth buffer cannot tell apart from the water from high up (the 4 km sea
  // plane forces a far plane that thins the depth steps): it flickered in and out (BAMF69, 2026-12-12). A big unit offset
  // pulls it toward the camera by whole depth steps, so it always wins.
  const ringMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.8,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -60 });
  const ring = new THREE.Mesh(ringGeometry, ringMaterial);
  ring.name = "island-shallows";
  ring.renderOrder = 1;
  group.add(ring);
  owned.push(ringGeometry, ringMaterial);

  // ---- the wet bands ----
  const bandMaterials: Record<"rock" | "sand", THREE.MeshLambertMaterial> = {
    rock: new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    sand: new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  };
  for (const wet of ["rock", "sand"] as const) {
    const p: number[] = [], t: number[] = [], ix: number[] = [];
    for (const l of land) {
      if (l.wet !== wet || !l.band) continue;
      const y0 = water - BAND.below, y1 = Math.min(l.top, y0 + BAND.height), vTop = (y1 - y0) / BAND.height;
      const e = BAND.out;
      const faces: [number, number, number, number][] = [ // from, to (x,z), seen from outside: counter-clockwise
        [l.x0 - e, l.z0 - e, l.x1 + e, l.z0 - e], [l.x1 + e, l.z0 - e, l.x1 + e, l.z1 + e],
        [l.x1 + e, l.z1 + e, l.x0 - e, l.z1 + e], [l.x0 - e, l.z1 + e, l.x0 - e, l.z0 - e],
      ];
      for (const [ax, az, bx, bz] of faces) {
        const u = Math.hypot(bx - ax, bz - az) / BAND.tileWidth, b = p.length / 3;
        p.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
        t.push(0, 0, u, 0, u, vTop, 0, vTop);
        // the winding is chosen so the face points away from the land: tested in islandShore.test.ts
        ix.push(b, b + 2, b + 1, b, b + 3, b + 2);
      }
    }
    if (ix.length === 0) continue;
    const g = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.Float32BufferAttribute(p, 3))
      .setAttribute("uv", new THREE.Float32BufferAttribute(t, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, bandMaterials[wet]);
    mesh.name = `island-wet-${wet}`;
    mesh.receiveShadow = true;
    group.add(mesh);
    owned.push(g);
  }
  owned.push(bandMaterials.rock, bandMaterials.sand);

  // ---- loading and showing ----
  const textures: THREE.Texture[] = [];
  let asked = false, ready = false, disposed = false;
  const texture = (image: unknown, repeat: boolean): THREE.Texture => {
    const t = new THREE.Texture(image as HTMLImageElement);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
    textures.push(t);
    return t;
  };
  const load = async (): Promise<void> => {
    const suffix = renderBudget.lowDetail ? "_512" : "";
    const [ringImage, rockImage, sandImage] = await Promise.all([
      img(`assets/textures/decals/island_shallows${suffix}.webp`),
      img("assets/textures/terrain/island_rock_wet_color.jpg"),
      img("assets/textures/terrain/island_sand_wet_color.jpg"),
    ]);
    if (disposed) return;
    if (ringImage) { ringMaterial.map = texture(ringImage, false); ringMaterial.needsUpdate = true; } else ring.visible = false;
    for (const [wet, image] of [["rock", rockImage], ["sand", sandImage]] as const) {
      if (!image) { group.children.filter((c) => c.name === `island-wet-${wet}`).forEach((c) => { c.visible = false; }); continue; }
      bandMaterials[wet].map = texture(image, true);
      bandMaterials[wet].needsUpdate = true;
    }
    ready = true;
  };
  return {
    group,
    show(high) {
      if (high && !asked) { asked = true; void load(); }
      group.visible = high && ready;
    },
    dispose() { disposed = true; group.removeFromParent(); for (const o of owned) o.dispose(); for (const t of textures) t.dispose(); },
  };
}
