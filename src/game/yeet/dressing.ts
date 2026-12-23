// ---------------------------------------------------------------------------
// dressing.ts (game)
// Purpose : Draws an arena's set dressing (src/core/yeet/dressing.ts): lamps with their halos and pools of light,
//           floor markings, trim, chain-link and satellite dishes.
// Usage   : const d = buildDressing(level.id); if (d) scene.add(d.group); d.dispose()   (surroundings.ts does this)
// Notes   : Visual only. Everything of one kind is one merged mesh, so a whole arena costs about eight draw calls. Light
//           pools are painted: soft additive discs cut off at the lamp's wall, so they never show in the next room.
//           Lamps marked `real` also get a point light without shadows, except on weak GPUs (renderBudget.lowDetail).
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { renderBudget } from "../../core/quality";
import { dressingFor, MAX_REAL_LIGHTS, type FloorMark, type Lamp } from "../../core/yeet/dressing";
import { paintedTexture } from "./paint";

/** Look tunables: heights above the floor (m) and strengths. */
const LOOK = {
  pool: { warm: 0.5, panel: 0.2, wall: 0.55 },
  lift: { mark: 0.02, pool: 0.035 },
  halo: 2.2,
  light: { intensity: 38, distance: 15, decay: 1.7 },
  mark: { stain: 0.42, line: 0.6, grate: 1, hazard: 0.85 },
} as const;

type Corner = [number, number, number];

/** One quad with UVs and a colour on every corner. */
function quad(p: [Corner, Corner, Corner, Corner], uv: [number, number][], colour: THREE.Color, normal: Corner): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p.flat(), 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([normal, normal, normal, normal].flat(), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv.flat(), 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => colour.toArray()).flat(), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
/** A flat quad on the floor, facing up. */
const flat = (x0: number, z0: number, x1: number, z1: number, y: number, uv: [number, number, number, number], colour: THREE.Color) =>
  quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [[uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]], [uv[0], uv[1]]], colour, [0, 1, 0]);

const OUT = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

/** A lamp's painted light: its pool on the floor and, for a wall lamp, the scallop on the wall round it. */
function pools(l: Lamp): THREE.BufferGeometry[] {
  if (!l.reach) return [];
  const c = new THREE.Color(l.colour), y = (l.floor ?? 0) + LOOK.lift.pool, r = l.reach;
  if (l.kind === "panel") return [flat(l.x - r, l.z - r, l.x + r, l.z + r, y, [0, 0, 1, 1], c.multiplyScalar(LOOK.pool.panel))];
  const [ox, oz] = OUT[l.facing];
  // the pool's middle stands off the wall; the quad starts at the wall's face, so the texture is cut there
  const off = r * 0.35, cut = 0.5 - off / (2 * r), far = off + r;
  const warm = c.clone().multiplyScalar(LOOK.pool.warm);
  const at = (along: number, side: number): Corner => [l.x + ox * along + oz * side, y, l.z + oz * along - ox * side];
  const floor = quad([at(0.01, r), at(far, r), at(far, -r), at(0.01, -r)], [[cut, 1], [1, 1], [1, 0], [cut, 0]], warm, [0, 1, 0]);
  const wr = Math.min(2.4, l.y), wall = c.clone().multiplyScalar(LOOK.pool.wall);
  const up = (side: number, h: number): Corner => [l.x + ox * 0.03 + oz * side, l.y + h, l.z + oz * 0.03 - ox * side];
  return [floor, quad([up(-wr, -wr), up(wr, -wr), up(wr, wr * 0.35), up(-wr, wr * 0.35)], [[0, 0], [1, 0], [1, 0.675], [0, 0.675]], wall, [ox, 0, oz])];
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, colour: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return tint(g, colour);
}
function tint(g: THREE.BufferGeometry, colour: THREE.Color): THREE.BufferGeometry {
  const n = g.getAttribute("position").count, values = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colour.toArray(values, i * 3);
  return g.setAttribute("color", new THREE.BufferAttribute(values, 3));
}

export function buildDressing(id: string): { group: THREE.Group; dispose(): void } | null {
  const data = dressingFor(id);
  if (!data) return null;
  const group = new THREE.Group();
  group.name = "surroundings:dressing";
  const geometries: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
  const add = (name: string, parts: THREE.BufferGeometry[], material: THREE.Material, order = 0) => {
    materials.push(material);
    if (!parts.length) return;
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    if (!merged) throw new Error(`dressing ${name}: parts do not merge`);
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `dressing:${name}`;
    mesh.renderOrder = order;
    mesh.receiveShadow = !(material instanceof THREE.MeshBasicMaterial);
    group.add(mesh);
  };
  const white = new THREE.Color("#ffffff"), y = LOOK.lift.mark;

  // ---- floor markings: lit like the floor they lie on, pulled toward the eye so they never fight it ----
  const decal = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 } as const;
  const marksOf = (kind: FloorMark["kind"], tile: number, colour = white) => data.marks.filter((m) => m.kind === kind).map((m) =>
    flat(m.x0, m.z0, m.x1, m.z1, y, tile ? [m.x0 / tile, m.z0 / tile, m.x1 / tile, m.z1 / tile] : [0, 0, 1, 1], colour));
  add("stains", marksOf("stain", 0), new THREE.MeshBasicMaterial({ ...decal, color: "#0d0b0c", alphaMap: paintedTexture("glow"), opacity: LOOK.mark.stain }), 1);
  add("lines", marksOf("line", 0), new THREE.MeshLambertMaterial({ ...decal, color: "#d2a43a", opacity: LOOK.mark.line }), 2);
  add("hazard", marksOf("hazard", 1), new THREE.MeshLambertMaterial({ ...decal, map: paintedTexture("hazard"), opacity: LOOK.mark.hazard }), 2);
  add("grates", marksOf("grate", 1), new THREE.MeshLambertMaterial({ ...decal, map: paintedTexture("grate"), opacity: LOOK.mark.grate }), 2);

  // ---- trim and lamp housings ----
  const solid = data.trims.filter((t) => !t.glow).map((t) => box(t.x0, t.y0, t.z0, t.x1, t.y1, t.z1, new THREE.Color(t.colour)));
  const lit = data.trims.filter((t) => t.glow).map((t) => box(t.x0, t.y0, t.z0, t.x1, t.y1, t.z1, new THREE.Color(t.colour)));
  const housing = new THREE.Color("#2b3032"), haloAt: number[] = [], haloColour: number[] = [];
  for (const l of data.lamps) {
    if (l.kind === "panel") continue;
    const [ox, oz] = OUT[l.facing], c = new THREE.Color(l.colour);
    if (l.kind === "wall") {
      const span = (a: number, b: number, half: number, y0: number, y1: number, colour: THREE.Color) => {
        const xs = [l.x + ox * a - Math.abs(oz) * half, l.x + ox * b + Math.abs(oz) * half], zs = [l.z + oz * a - Math.abs(ox) * half, l.z + oz * b + Math.abs(ox) * half];
        return box(Math.min(...xs), l.y + y0, Math.min(...zs), Math.max(...xs), l.y + y1, Math.max(...zs), colour);
      };
      solid.push(span(0, 0.42, 0.34, 0.1, 0.18, housing), span(0, 0.1, 0.16, -0.2, 0.1, housing));
      lit.push(span(0.1, 0.32, 0.22, -0.06, 0.1, c.clone().lerp(white, 0.55)));
      haloAt.push(l.x + ox * 0.36, l.y, l.z + oz * 0.36);
    } else {
      lit.push(box(l.x - 0.16, l.y - 0.16, l.z - 0.16, l.x + 0.16, l.y + 0.16, l.z + 0.16, c.clone().lerp(white, 0.25)));
      haloAt.push(l.x, l.y, l.z);
    }
    haloColour.push(...c.multiplyScalar(0.6).toArray());
  }
  const steel = new THREE.Color("#8f9a9b");
  for (const d of data.dishes) {
    // a shallow bowl on a post, tilted up at the sky
    const bowl = new THREE.SphereGeometry(d.r, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.32).translate(0, -d.r, 0).rotateX(-Math.PI * 0.68).rotateY(d.yaw).translate(d.x, d.y + d.r * 1.5, d.z);
    solid.push(tint(bowl, steel), box(d.x - 0.12 * d.r, d.y, d.z - 0.12 * d.r, d.x + 0.12 * d.r, d.y + d.r * 1.5, d.z + 0.12 * d.r, housing));
  }
  // posts for the chain-link, every 3 m
  for (const f of data.fences) {
    const along = Math.max(f.x1 - f.x0, f.z1 - f.z0), n = Math.round(along / 3), px = f.x1 > f.x0 ? 1 : 0;
    for (let i = 0; i <= n; i++) {
      const x = f.x0 + px * along * i / n, z = f.z0 + (1 - px) * along * i / n;
      solid.push(box(x - 0.05, f.y0, z - 0.05, x + 0.05, f.y1 + 0.1, z + 0.05, steel));
    }
  }
  add("trim", solid, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  add("lit", lit, new THREE.MeshBasicMaterial({ vertexColors: true }));
  add("chain-link", data.fences.map((f) => {
    const along = Math.max(f.x1 - f.x0, f.z1 - f.z0), h = f.y1 - f.y0;
    return quad([[f.x0, f.y0, f.z0], [f.x1, f.y0, f.z1], [f.x1, f.y1, f.z1], [f.x0, f.y1, f.z0]], [[0, 0], [along, 0], [along, h], [0, h]], white, f.x1 > f.x0 ? [0, 0, 1] : [1, 0, 0]);
  }), new THREE.MeshLambertMaterial({ map: paintedTexture("chainlink"), transparent: true, depthWrite: false, side: THREE.DoubleSide }), 3);

  // ---- light: pools and halos add onto what is there ----
  const glow = { map: paintedTexture("glow"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, vertexColors: true } as const;
  add("pools", data.lamps.flatMap(pools), new THREE.MeshBasicMaterial({ ...glow, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), 4);
  if (haloAt.length) {
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(haloAt, 3)).setAttribute("color", new THREE.Float32BufferAttribute(haloColour, 3));
    const m = new THREE.PointsMaterial({ ...glow, size: LOOK.halo, sizeAttenuation: true });
    geometries.push(g); materials.push(m);
    const halos = new THREE.Points(g, m);
    halos.name = "dressing:halos"; halos.renderOrder = 5;
    group.add(halos);
  }
  if (!renderBudget.lowDetail) for (const l of data.lamps.filter((k) => k.real).slice(0, MAX_REAL_LIGHTS)) {
    const [ox, oz] = l.kind === "wall" ? OUT[l.facing] : [0, 0];
    const light = new THREE.PointLight(l.colour, LOOK.light.intensity, LOOK.light.distance, LOOK.light.decay);
    light.position.set(l.x + ox * 0.9, l.y - 0.4, l.z + oz * 0.9);
    group.add(light);
  }
  return { group, dispose: () => {
    group.removeFromParent();
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose(); // the painted textures belong to paint.ts
  } };
}
// ---------------------------------------------------------------------------
// End of dressing.ts
// ---------------------------------------------------------------------------
