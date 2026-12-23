// ---------------------------------------------------------------------------
// scenery.ts (game)
// Purpose : Draws a level's reviewed scenery models over the colliders in src/core/yeet/scenery.ts: static props
//           as one InstancedMesh per model part (forty crates cost a handful of draw calls), animated props
//           (crabs, turtles, the cement mixer) as their own clones with a mixer, and the explosive trucks and fuel
//           drums, compressors and mixers as clones that follow hazards.ts (a truck becomes the Burned Out Truck,
//           a machine a pile of scrap, a live drum is red and is crushed back to its own colour; BAMF69 2026-11-27). ?noart and failed loads draw each collider as a plain box so play stays readable.
// Usage   : const s = new SceneryViews(level, sim.explosives, props); scene.add(s.group); await s.load(noart);
//           each frame s.update(dt); s.dispose() when the world goes
// Notes   : Per-world ownership: sources are loaded per world and released with it, so materials, animations and
//           late loads never leak into another match. Model files ship from public/assets/models/scenery/ with
//           relative paths (GitHub Pages subfolders). Log channel "scenery": SCENERY_READY reports counts.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5); rewritten for the 2026-11-26 level pass.
// ---------------------------------------------------------------------------
import { inBatches, withRetry } from "./assetFetch";
import * as THREE from "three";
import { modelLoader } from "../modelLoader";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { Box } from "../../core/yeet/arena";
import type { ExplosiveState } from "../../core/yeet/hazards";
import type { IndustrialYard } from "../../core/yeet/industrialYard";
import type { Level } from "../../core/yeet/levels";
import { CRANE_GUIDE, CRANE_SWIVEL, SCENERY_ART, craneSwivel, sceneryBoxes, type SceneryId, type SceneryPlacement } from "../../core/yeet/scenery";
import { TankGas } from "./tankGas";
import { disposeSkyReflection, reflectSky } from "./skyReflection";
import { Log } from "../../core/log";
import { renderBudget } from "../../core/quality";
import { TUNING } from "../../core/yeet/tuning";

/** What props.ts offers so its procedural stand-ins step aside once the real models are in. */
export interface ProceduralProps { hide(boxIndices: number[]): void }
/** What an exploded truck turns into (the same length, so the same scale). */
const WRECK_OF: Partial<Record<SceneryId, { art: SceneryId }>> = { boxTruck: { art: "burnedTruck" } };
/** Machines that leave a heap of scrap (built in code from the wreck box: bent panels, pipes, a split tank). */
const SCRAP: ReadonlySet<SceneryId> = new Set<SceneryId>(["compressor", "mixer"]);
/** Live fuel drums read as danger: tinted red until they blow (then the model's own colour, crushed). */
const LIVE_TINT: Partial<Record<SceneryId, string>> = { fuelDrum: "#ff2b1c" };
/** Ambient clips that may loop: wildlife and the cement mixer's drum (none of them move a collider). */
const AMBIENT: Partial<Record<SceneryId, string>> = { crab: "Idle", turtle: "Swim", cementMixer: "Mix" };
/** Models that only ever stand under a roof: they see little of the sky, so they reflect little of it. */
const INDOORS: ReadonlySet<SceneryId> = new Set<SceneryId>(["locker"]);
const FALLBACK_TINT: Partial<Record<SceneryId, string>> = {
  boulder: "#8e8577", seaStack: "#8e8577", crate: "#976843", pallet: "#a77b4f", container: "#8b3a2f",
  wreckedCar: "#7a4b3a", charredCar: "#3b3330", van: "#9c9a90", carPile: "#7a4b3a", stylizedPalm: "#8a6a46",
};

/** The model files a level's scenery loads (the landing page's warm start fetches them early into the HTTP cache). */
export function sceneryFiles(level: Pick<Level, "scenery">): string[] {
  const wanted = new Set<SceneryId>();
  for (const p of level.scenery ?? []) { wanted.add(p.look ?? p.art); const w = WRECK_OF[p.art]; if (w && p.prop) wanted.add(w.art); }
  return [...wanted].map((art) => `assets/models/scenery/${SCENERY_ART[art].file}.glb`);
}

type Materials = Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
/**
 * `slot` is the explosive's index in the sim's list, read fresh every frame: online and in local rooms the sim's
 * explosives are replaced by each snapshot (importState), so a kept object goes stale and never wrecks (tablet
 * playtest 2026-11-28: blown-up trucks, mixers and compressors kept their whole models).
 */
interface ExplosiveView { slot: number; box: Box; whole: THREE.Object3D; wreck: THREE.Object3D | null; materials: Materials; live: Materials }

export class SceneryViews {
  readonly group = new THREE.Group();
  private disposed = false;
  private mixers: THREE.AnimationMixer[] = [];
  private originals: THREE.Object3D[] = [];
  private instanced: THREE.InstancedMesh[] = [];
  private explosiveViews: ExplosiveView[] = [];
  private tinted: THREE.Material[] = [];
  private scrapGeometry: THREE.BufferGeometry[] = [];
  private readonly movers: { slot: number; p: SceneryPlacement; group: THREE.Group; cue: number; nozzle?: THREE.Vector3 }[] = [];
  private craneRig?: { slot: number; placement: SceneryPlacement; swivel: THREE.Group };
  private readonly gas = new TankGas();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly backwards = new THREE.Vector3();
  private readonly nozzle = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly cable = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3)),
    new THREE.LineBasicMaterial({ color: 0xb9ac95 }));
  private readonly placements: readonly SceneryPlacement[];
  private gulls: Gull[] = [];
  private gullTime = 0;

  constructor(private readonly level: Pick<Level, "scenery" | "arena"> & Partial<Pick<Level, "id">>, private readonly explosives: readonly ExplosiveState[] = [],
    private readonly procedural: ProceduralProps | null = null, private readonly yard?: IndustrialYard) {
    this.placements = level.scenery ?? [];
    this.group.name = "scenery";
    this.cable.visible = false;
    this.cable.frustumCulled = false;
    this.group.add(this.cable, this.gas.points);
  }

  async load(noart: boolean): Promise<void> {
    const sources = noart ? new Map<SceneryId, THREE.Object3D>() : await this.loadSources();
    if (this.disposed) { this.release(); return; }
    // before anything is cloned, so tinted copies, wrecks and instances all share it
    const id = this.level.id;
    if (id) for (const [art, source] of sources) source.traverse((o) => {
      if (o instanceof THREE.Mesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) reflectSky(m, id, INDOORS.has(art) ? 0.15 : 1);
    });
    let instances = 0, clones = 0, fallbacks = 0;
    const statics = new Map<SceneryId, THREE.Matrix4[]>();
    for (const [slot, p] of this.placements.entries()) {
      const source = sources.get(p.look ?? p.art);
      const interactive = this.yard?.props.find((prop) => prop.slot === slot);
      if (interactive?.kind === "crane" && source) {
        this.drawCrane(slot, p, source);
        clones++;
        continue;
      }
      if (interactive && interactive.kind !== "crane") {
        const first = this.group.children.length;
        if (p.prop && source) clones += this.drawExplosive(p, source, sources);
        else if (source) { this.place(p, source); clones++; }
        else fallbacks += this.drawFallback(p, true);
        const group = new THREE.Group();
        group.add(...this.group.children.slice(first));
        this.group.add(group);
        this.movers.push({ slot, p, group, cue: 0 });
        continue;
      }
      if (!source) { fallbacks += this.drawFallback(p); continue; }
      if (p.prop) { clones += this.drawExplosive(p, source, sources); continue; }
      if (AMBIENT[p.art]) { this.drawAnimated(p, source); clones++; continue; }
      if (p.art === "seagull") { this.drawGull(p, source); clones++; continue; }
      const drawn = p.look ?? p.art;
      for (let layer = 0; layer < (p.count ?? 1); layer++) {
        const list = statics.get(drawn) ?? [];
        list.push(placementMatrix(p, layer));
        statics.set(drawn, list);
      }
    }
    for (const [art, matrices] of statics) instances += this.drawInstanced(sources.get(art)!, matrices, art);
    Log.info("scenery", `SCENERY_READY count=${this.placements.length} instances=${instances} clones=${clones} fallbacks=${fallbacks} noart=${noart}`);
  }

  update(dt: number, cue?: (name: string, x: number, y: number, z: number) => void): void {
    const crane = this.yard?.state.crane;
    this.cable.visible = !!crane && crane.cargo >= 0 && crane.phase !== "align";
    if (this.craneRig) this.craneRig.swivel.rotation.y = this.yard!.state.props[this.craneRig.slot].angle;
    this.gas.update(dt);
    for (const v of this.movers) {
      const { offset, angle, active, speed } = this.yard!.state.props[v.slot];
      const { x, y, z } = v.p.pos;
      const c = Math.cos(angle), s = Math.sin(angle);
      v.group.rotation.set(0, angle, 0);
      v.group.position.set(x + offset.x - x * c - z * s, offset.y, z + offset.z + x * s - z * c);
      if (v.p.art === "pressureTank" && active) {
        const halfHeight = v.p.scale / 2;
        this.backwards.set(-speed.x, -speed.y, -speed.z).normalize();
        if (this.backwards.lengthSq() > 0) {
          // The original model is upright with its valve at +Y. The valve trails the velocity.
          v.group.quaternion.setFromUnitVectors(this.up, this.backwards);
          const center = this.point.set(x, y + halfHeight, z);
          v.group.position.copy(center).add(offset).sub(this.nozzle.copy(center).applyQuaternion(v.group.quaternion));
          this.nozzle.copy(center).add(offset).addScaledVector(this.backwards, halfHeight);
          if (dt > 0) {
            const from = v.nozzle ?? this.nozzle;
            const count = Math.min(5, Math.max(1, Math.ceil(from.distanceTo(this.nozzle) / 0.18)));
            for (let i = 1; i <= count; i++) this.gas.emit(this.point.lerpVectors(from, this.nozzle, i / count), this.backwards);
          }
          (v.nozzle ??= new THREE.Vector3()).copy(this.nozzle);
        }
      } else {
        v.nozzle = undefined;
      }
      const cargo = crane?.cargo === v.slot;
      if (cargo) {
        const rig = this.craneRig;
        const top = SCENERY_ART[v.p.art].size[1] * v.p.scale + y + offset.y;
        const vertices = this.cable.geometry.getAttribute("position");
        if (rig) {
          const pivot = craneSwivel(rig.placement);
          const reach = (CRANE_SWIVEL[0] - CRANE_GUIDE[0]) * rig.placement.scale;
          rig.swivel.scale.x = Math.hypot(x - pivot.x, z - pivot.z) / reach;
          rig.swivel.localToWorld(this.point.set(CRANE_GUIDE[0] - CRANE_SWIVEL[0], CRANE_GUIDE[1] - CRANE_SWIVEL[1], 0));
          vertices.setXYZ(0, this.point.x, this.point.y, this.point.z);
        } else {
          vertices.setXYZ(0, x, y + 12, z);
        }
        vertices.setXYZ(1, x, top, z);
        vertices.needsUpdate = true;
      }
      const sound = cargo && crane.phase !== "hold" ? "crane_beep" :
        active && v.p.art === "forklift" ? "forklift_skid" : active && v.p.art === "pressureTank" ? "tank_whoosh" : undefined;
      v.cue = sound ? v.cue - dt : 0;
      if (sound && v.cue <= 0) {
        cue?.(sound, x + offset.x, y + offset.y, z + offset.z);
        v.cue = sound === "crane_beep" ? 0.47 : 0.58;
      }
    }
    this.mixers.forEach((m) => m.update(dt));
    this.gullTime += dt;
    for (const g of this.gulls) gullPose(g, this.gullTime);
    for (const v of this.explosiveViews) {
      const ex = this.explosives[v.slot];
      if (!ex) continue;
      const wrecked = ex.wreckT > 0;
      if ((v.whole.userData.wrecked ?? false) === wrecked) continue;
      v.whole.userData.wrecked = wrecked;
      if (v.wreck) { v.whole.visible = !wrecked; v.wreck.visible = wrecked; continue; }
      // no wreck model (a fuel drum): crush it to its wreck box; it loses its red "live" tint for its own colour
      v.whole.scale.y = wrecked ? Math.max(0.05, (v.box.max.y - v.box.min.y) / (ex.top - v.box.min.y)) : 1;
      v.whole.traverse((o) => { if (o instanceof THREE.Mesh) o.material = (wrecked ? v.materials : v.live).get(o) ?? o.material; });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    this.cable.geometry.dispose();
    this.cable.material.dispose();
    disposeSkyReflection();
    this.gas.dispose();
    this.mixers.forEach((m) => m.stopAllAction());
    this.mixers = [];
    this.instanced.forEach((m) => m.dispose());
    this.instanced = [];
    this.tinted.forEach((m) => m.dispose());
    this.tinted = [];
    this.scrapGeometry.forEach((g) => g.dispose());
    this.scrapGeometry = [];
    this.release();
  }

  /** The crane is a single mesh. Split the lattice above the chassis so its tracks and cab stay planted. */
  private drawCrane(slot: number, p: SceneryPlacement, source: THREE.Object3D): void {
    const model = this.place(p, source);
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.geometry.index || this.craneRig) return;
      const geometry = o.geometry as THREE.BufferGeometry;
      const index = geometry.index!;
      const points = geometry.getAttribute("position");
      const chassis: number[] = [], arm: number[] = [];
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
        const height = (points.getY(a) + points.getY(b) + points.getY(c)) / 3;
        (height >= CRANE_SWIVEL[1] ? arm : chassis).push(a, b, c);
      }
      if (!arm.length || !chassis.length) return;
      const baseGeometry = geometry.clone().setIndex(chassis);
      const [x, y, z] = CRANE_SWIVEL;
      const armGeometry = geometry.clone().setIndex(arm).translate(-x, -y, -z);
      o.geometry = baseGeometry;
      const swivel = new THREE.Group();
      swivel.position.set(...CRANE_SWIVEL);
      const boom = new THREE.Mesh(armGeometry, o.material);
      boom.castShadow = boom.receiveShadow = true;
      swivel.add(boom);
      o.add(swivel);
      this.scrapGeometry.push(baseGeometry, armGeometry);
      this.craneRig = { slot, placement: p, swivel };
    });
  }

  // ---- loading ----------------------------------------------------------------------
  private async loadSources(): Promise<Map<SceneryId, THREE.Object3D>> {
    const loader = modelLoader();
    const wanted = new Set<SceneryId>();
    for (const p of this.placements) { wanted.add(p.look ?? p.art); const w = WRECK_OF[p.art]; if (w && p.prop) wanted.add(w.art); }
    const sources = new Map<SceneryId, THREE.Object3D>();
    // six at a time, each tried up to three times (playtest 2026-11-29: "Failed to fetch" on a phone over Pages)
    await inBatches([...wanted], 6, async (art) => {
      try {
        const gltf = await withRetry(() => loader.loadAsync(`assets/models/scenery/${SCENERY_ART[art].file}.glb`));
        gltf.scene.animations = gltf.animations;
        gltf.scene.updateMatrixWorld(true);
        this.originals.push(gltf.scene);
        sources.set(art, gltf.scene);
      } catch (error) {
        Log.warn("scenery", `${art}: keeping the visible collision fallback (${String(error)})`);
      }
    });
    return sources;
  }

  // ---- drawing ----------------------------------------------------------------------
  /** One InstancedMesh per mesh of the model, every placement (and stack layer) an instance. */
  private drawInstanced(source: THREE.Object3D, matrices: THREE.Matrix4[], art: SceneryId): number {
    const meshMatrix = new THREE.Matrix4();
    source.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshMatrix.copy(o.matrixWorld); // relative to the glTF scene root (the root itself is identity)
      const im = new THREE.InstancedMesh(o.geometry, o.material, matrices.length);
      matrices.forEach((m, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m, meshMatrix)));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = im.receiveShadow = true;
      im.name = `scenery:${art}`;
      this.group.add(im);
      this.instanced.push(im);
    });
    return matrices.length;
  }

  /** A clone placed like a static prop (used for animated and explosive props). */
  private place(p: SceneryPlacement, source: THREE.Object3D, art: SceneryId = p.art, scale = p.scale): THREE.Object3D {
    const model = clone(source);
    const pivot = new THREE.Group();
    pivot.add(model);
    const m = placementMatrix({ ...p, art, scale, look: art === p.art ? p.look : undefined }, 0);
    m.decompose(pivot.position, pivot.quaternion, pivot.scale);
    pivot.name = `scenery:${art}`;
    pivot.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    this.group.add(pivot);
    return pivot;
  }

  /** A seagull glides a slow, wide circle round its placement with a gentle bob (no clip: the model is a still pose). */
  private drawGull(p: SceneryPlacement, source: THREE.Object3D): void {
    const pivot = this.place(p, source);
    const seed = Math.abs(p.pos.x * 1.7 + p.pos.z * 2.3);
    const gull = { pivot, base: pivot.position.clone(), phase: seed % (Math.PI * 2), radius: SEAGULL.radius * (0.8 + (seed % 0.4)) };
    this.gulls.push(gull);
    gullPose(gull, 0);
  }

  private drawAnimated(p: SceneryPlacement, source: THREE.Object3D): void {
    const pivot = this.place(p, source);
    if (renderBudget.tier === "tv") return; // TV tier: ambient animals and mixers stand still (no mixer on a weak CPU)
    const clip = source.animations.find((a) => a.name === AMBIENT[p.art]);
    if (!clip) return;
    const mixer = new THREE.AnimationMixer(pivot.children[0]);
    const action = mixer.clipAction(clip);
    action.time = (Math.abs(p.pos.x * 7.3 + p.pos.z * 3.1) % 1) * clip.duration; // out of step with its neighbours
    action.play();
    this.mixers.push(mixer);
  }

  /** An explosive's clone, its wreck model (if it has one), and the procedural stand-in hidden. */
  private drawExplosive(p: SceneryPlacement, source: THREE.Object3D, sources: Map<SceneryId, THREE.Object3D>): number {
    const hazard = sceneryBoxes(p)[0];
    const index = this.yard?.boxIndex(this.placements.indexOf(p)) ?? this.level.arena.boxes.findIndex((b) => b.prop === p.prop && Math.abs(b.min.x - hazard.min.x) < 1e-6 && Math.abs(b.min.z - hazard.min.z) < 1e-6);
    const ex = this.explosives.find((e) => e.box === index);
    const whole = this.place(p, source);
    if (index < 0 || !ex) return 1; // drawn, but nothing to follow (a level without hazards)
    const spec = WRECK_OF[p.art], wreckSource = spec ? sources.get(spec.art) : undefined;
    let wreck: THREE.Object3D | null = null;
    if (spec && wreckSource) wreck = this.place(p, wreckSource, spec.art);
    else if (SCRAP.has(p.art)) wreck = this.scrapHeap(this.level.arena.boxes[index], ex.kind);
    if (wreck) wreck.visible = false;
    const materials: Materials = new Map(), live: Materials = new Map();
    const tint = LIVE_TINT[p.art];
    whole.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      materials.set(o, o.material);
      if (!tint) return;
      const red = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
        const c = m.clone();
        if ("color" in c && c.color instanceof THREE.Color) c.color.set(tint);
        this.tinted.push(c);
        return c;
      });
      o.material = Array.isArray(o.material) ? red : red[0];
      live.set(o, o.material);
    });
    this.explosiveViews.push({ slot: this.explosives.indexOf(ex), box: this.level.arena.boxes[index], whole, wreck, materials, live });
    this.procedural?.hide([index]);
    return wreck ? 2 : 1;
  }

  /**
   * A heap of scrap over a machine's footprint, as tall as its wreck box: rusty bent panels, pipes and a split
   * tank, laid out by a seeded shuffle of the box position so every heap differs but stays the same each match.
   */
  private scrapHeap(b: Box, kind: ExplosiveState["kind"]): THREE.Object3D {
    const g = new THREE.Group();
    g.name = "scenery:scrap";
    const sx = b.max.x - b.min.x, sz = b.max.z - b.min.z, top = TUNING.explosive[kind].wreck;
    g.position.set((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2);
    let seed = Math.abs(Math.round(b.min.x * 97 + b.min.z * 31)) + 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const steel = this.scrapMaterial("#6d6a66", 0.55), rust = this.scrapMaterial("#7a4a2c", 0.2), dark = this.scrapMaterial("#3a3633", 0.4);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh); this.scrapGeometry.push(geo);
    };
    const spread = (s: number) => (rnd() - 0.5) * s * 0.85;
    // a low base of crumpled plating, then panels leaning on it, pipes and the split tank on top
    add(new THREE.BoxGeometry(sx * 0.9, top * 0.35, sz * 0.9), dark, 0, top * 0.17, 0, 0, rnd() * 0.3, 0);
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.5 + rnd() * 0.6, 0.04, 0.35 + rnd() * 0.4), i % 2 ? rust : steel,
      spread(sx), top * (0.35 + rnd() * 0.4), spread(sz), (rnd() - 0.5) * 1.4, rnd() * Math.PI, (rnd() - 0.5) * 1.4);
    for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.05, 0.05, 0.6 + rnd() * 0.7, 8), steel,
      spread(sx), top * (0.4 + rnd() * 0.35), spread(sz), Math.PI / 2 + (rnd() - 0.5) * 0.6, rnd() * Math.PI, (rnd() - 0.5) * 0.5);
    add(new THREE.CylinderGeometry(top * 0.42, top * 0.42, Math.min(sx, sz) * 0.7, 12, 1, true, 0, Math.PI * 1.3), rust,
      spread(sx * 0.4), top * 0.5, spread(sz * 0.4), Math.PI / 2, rnd() * Math.PI, 0.2);
    this.group.add(g);
    return g;
  }
  private scrapMaterial(color: string, metalness: number): THREE.Material {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness, side: THREE.DoubleSide });
    this.tinted.push(m);
    return m;
  }

  /** ?noart or a failed load: each collider as a plain tinted box (decoration is simply left out). */
  private drawFallback(p: SceneryPlacement, moving = false): number {
    if (p.prop && moving) {
      const hazard = sceneryBoxes(p)[0];
      const slot = this.placements.indexOf(p);
      const index = this.yard!.boxIndex(slot)!;
      const explosive = this.explosives.findIndex((e) => e.box === index);
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(hazard.max.x - hazard.min.x, hazard.max.y - hazard.min.y, hazard.max.z - hazard.min.z),
        new THREE.MeshStandardMaterial({ color: "#766c51" }));
      mesh.position.y = (hazard.max.y - hazard.min.y) / 2;
      mesh.castShadow = mesh.receiveShadow = true;
      pivot.position.set(p.pos.x, p.pos.y, p.pos.z);
      pivot.add(mesh);
      this.group.add(pivot);
      this.originals.push(pivot);
      this.procedural?.hide([index]);
      this.explosiveViews.push({ slot: explosive, whole: pivot, box: this.level.arena.boxes[index], wreck: null, live: new Map(), materials: new Map() });
      return 1;
    }
    if (p.prop) return 0; // props.ts keeps drawing its procedural truck or drum
    const boxes = sceneryBoxes(p);
    for (const b of boxes) {
      const size = new THREE.Vector3(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z),
        new THREE.MeshStandardMaterial({ color: FALLBACK_TINT[p.art] ?? "#526971", roughness: 0.9 }));
      mesh.position.set((b.min.x + b.max.x) / 2, b.min.y + size.y / 2, (b.min.z + b.max.z) / 2);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = `scenery-fallback:${p.art}`;
      this.group.add(mesh);
      this.originals.push(mesh);
    }
    return boxes.length;
  }

  private release(): void {
    const geometry = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
    this.originals.forEach((root) => root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geometry.add(o.geometry);
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
        materials.add(m);
        Object.values(m).forEach((v) => { if (v instanceof THREE.Texture) textures.add(v); });
      });
    }));
    geometry.forEach((g) => g.dispose()); materials.forEach((m) => m.dispose()); textures.forEach((t) => t.dispose());
    this.originals = [];
  }
}

/** Seagull flight: a wide slow circle and a soft bob, far off and high so it never sits in a sightline. */
export const SEAGULL = { radius: 6, period: 26, bob: 0.4 } as const;
interface Gull { pivot: THREE.Object3D; base: THREE.Vector3; phase: number; radius: number }
function gullPose(g: Gull, t: number): void {
  const a = g.phase + t * Math.PI * 2 / SEAGULL.period;
  g.pivot.position.set(g.base.x + Math.cos(a) * g.radius, g.base.y + Math.sin(t * 0.9 + g.phase) * SEAGULL.bob, g.base.z + Math.sin(a) * g.radius);
  // the model's long axis (wingspan) is x, so its beak points along +z or -z: face along the circle's tangent
  g.pivot.rotation.set(0, -a, Math.sin(t * 0.7 + g.phase) * 0.12);
}

/**
 * World matrix for a placement's model: base-centred by the catalog bounds (the same numbers the colliders use),
 * lifted one model height per stack layer, scaled, quarter-turned and moved to its spot.
 */
export function placementMatrix(p: SceneryPlacement, layer: number): THREE.Matrix4 {
  const base = SCENERY_ART[p.art], a = SCENERY_ART[p.look ?? p.art];
  const centre = new THREE.Matrix4().makeTranslation(-(a.min[0] + a.size[0] / 2), -a.min[1] + layer * a.size[1], -(a.min[2] + a.size[2] / 2));
  const turn = new THREE.Matrix4().makeRotationY(p.quarter * Math.PI / 2 + (p.yaw ?? 0));
  // a look matches the base model's height (uniform scale), standing centred on the same footprint
  const s = p.scale * base.size[1] / a.size[1];
  const scale = new THREE.Matrix4().makeScale(s, s, s);
  return new THREE.Matrix4().makeTranslation(p.pos.x, p.pos.y, p.pos.z).multiply(turn).multiply(scale).multiply(centre);
}
