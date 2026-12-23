// ---------------------------------------------------------------------------
// pickups.ts
// Purpose : Draws the guns lying in a level: the gun spinning and bobbing over a glowing pad, with a fading light beam,
//           pulses of light running out from its foot and sparkles rising round it. Rarer guns get a taller beam, more
//           pulses and more sparkles (RARITY), so a Gatling reads from across the map. A burst of light marks a pickup
//           being taken and another marks it coming back.
// Usage   : const p = new PickupViews(scene, sim.pickups); each frame p.update(dt, sim.pickups); p.dispose()
// Notes   : Colour is the gun's own (LOOK); rarity is only intensity and size, so colour stays the "which gun" code.
//           All effects are additive and depth-write free, with vertex alpha for the beam and glow, so they cost a few
//           draw calls per pickup; weak GPUs (renderBudget.lowDetail) get fewer sparkles and no ground glow.
//           Placeholder shapes (first-art floor): each gun keeps its viewmodel colours so you recognise it.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { PickupState } from "../../core/yeet/sim";
import type { WeaponId } from "../../core/yeet/tuning";
import { buildWeapon } from "./gunModels";
import { MaterialBank } from "./materials";
import { buildHealthPack } from "./healthPack";
import { renderBudget } from "../../core/quality";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const LOOK: Record<WeaponId | "health", { color: string; size: [number, number, number] }> = {
  shield: { color: "#48d6fa", size: [0.5, 0.8, 0.1] },
  health: { color: "#5bff91", size: [0.5, 0.4, 0.3] },
  pistol: { color: "#3fbf5a", size: [0.12, 0.16, 0.4] },
  shotgun: { color: "#8b5a2b", size: [0.14, 0.16, 0.9] },
  sniper: { color: "#7a4fd1", size: [0.12, 0.16, 1.2] },
  copter: { color: "#f28c28", size: [0.32, 0.28, 0.8] },
  reaper: { color: "#9c7a54", size: [0.1, 0.5, 1.7] }, // the scythe: a long shaft and blade
  sakura: { color: "#f48fb1", size: [0.06, 0.12, 1.2] }, // the katana
  rocket: { color: "#556b2f", size: [0.2, 0.2, 1.1] }, // the tube
  grenade: { color: "#ff3fa4", size: [0.2, 0.24, 0.2] }, // a pink grenade
  axe: { color: "#b0503a", size: [0.1, 0.45, 1.3] }, // the Kaboomerax
};

/** 0 common, 1 uncommon, 2 rare, 3 legendary: the weapons that win a match get the bigger show. */
export const RARITY: Record<WeaponId | "health", 0 | 1 | 2 | 3> = {
  pistol: 0, shotgun: 1, axe: 1, reaper: 1, sakura: 1, shield: 1, health: 1, grenade: 2, rocket: 2, sniper: 2, copter: 3,
};
/** Per rarity: beam height (m), number of light pulses, sparkles, and how white-hot the beam's core is (0 to 1). */
export const TIERS = [
  { beam: 5, pulses: 1, sparkles: 6, hot: 0.05 },
  { beam: 6.5, pulses: 1, sparkles: 10, hot: 0.08 },
  { beam: 8, pulses: 2, sparkles: 14, hot: 0.11 },
  { beam: 10, pulses: 3, sparkles: 20, hot: 0.15 },
] as const;
/**
 * How strong a beam looks from `d` metres: thin when you stand in it (it used to wash over the whole view), full at
 * mid range, and a faint marker from across the map, so eight of them never outshine the arena.
 */
export const BEAM_FADE = { near: [1.5, 6, 0.25], far: [16, 42, 0.4] } as const;
export function beamStrength(d: number): number {
  const ramp = ([from, to]: readonly [number, number, number]) => Math.min(1, Math.max(0, (d - from) / (to - from)));
  const { near, far } = BEAM_FADE;
  return (near[2] + (1 - near[2]) * ramp(near)) * (1 - (1 - far[2]) * ramp(far));
}
const PULSE_PERIOD = 1.9; // s for a light pulse to run from the pad outward and fade
const BURST = 0.55; // s a taking or returning burst lasts

interface Sparkle { angle: number; radius: number; period: number; phase: number; spin: number }
interface View {
  root: THREE.Group;
  /** Everything but the burst: hidden while a pickup is taken. */
  live: THREE.Group;
  gun: THREE.Group;
  weapon: WeaponId | "health";
  tier: 0 | 1 | 2 | 3;
  pulses: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; offset: number }[];
  burstRing: THREE.Mesh;
  burstMat: THREE.MeshBasicMaterial;
  sparkles: Sparkle[];
  points: THREE.Points;
  positions: Float32Array;
  colors: Float32Array;
  beamMats: THREE.MeshBasicMaterial[];
  glow: THREE.Mesh | null;
  color: THREE.Color;
  /** Seconds since the last change of taken/not taken, and which way it went; null before the first change. */
  burstT: number | null;
  burstKind: "taken" | "back";
  wasHere: boolean;
}

export class PickupViews {
  private readonly views: View[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private t = 0;
  private readonly bank = new MaterialBank();

  private dot: THREE.CanvasTexture | null = null;

  constructor(private readonly scene: THREE.Scene, pickups: PickupState[]) {
    const low = renderBudget.lowDetail;
    const ringGeo = this.geo(new THREE.TorusGeometry(0.7, 0.035, 8, 40));
    const padGeo = this.geo(new THREE.TorusGeometry(0.7, 0.07, 8, 40));
    const glowGeo = this.geo(fadeDisc(1.25, 28));
    const dotTexture = this.softDot();
    for (const p of pickups) {
      const look = LOOK[p.weapon];
      const tier = RARITY[p.weapon], spec = TIERS[tier];
      const color = new THREE.Color(look.color);
      const hot = color.clone().lerp(new THREE.Color("#ffffff"), spec.hot);
      const root = new THREE.Group();
      root.position.set(p.pos.x, p.pos.y, p.pos.z);
      const live = new THREE.Group();
      // `blending`: the beams use ordinary alpha, so overlapping light stays the gun's colour and see-through instead of
      // adding up to white (BAMF69, 2026-12-12: too bright, lost its colour); the pad, pulses and sparkles add, but dim
      const additive = (c: THREE.Color, opacity: number, vertexColors = false, blending: THREE.Blending = THREE.AdditiveBlending) => {
        const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity, depthWrite: false, blending, side: THREE.DoubleSide, vertexColors });
        this.mats.push(m);
        return m;
      };
      const pad = new THREE.Mesh(padGeo, additive(color, 0.6));
      pad.rotation.x = Math.PI / 2; pad.position.y = 0.05;
      // the beam: a wide faint column and a thin hot core, both brightest at the foot and fading to nothing at the top
      const beamMats: THREE.MeshBasicMaterial[] = [];
      // each column is several nested shells of low alpha, so the light is densest down the middle and feathers to nothing
      // at the edge instead of ending in a hard line (BAMF69, 2026-12-12)
      const beams = [{ r0: 0.5, r1: 0.34, c: color, a: 0.075, layers: low ? 3 : 6 }, { r0: 0.12, r1: 0.07, c: hot, a: 0.16, layers: low ? 2 : 3 }].map((b) => {
        const mat = additive(b.c, 1, true, THREE.NormalBlending);
        beamMats.push(mat);
        const mesh = new THREE.Mesh(this.geo(featheredColumn(b.r0, b.r1, spec.beam, b.a, b.layers)), mat);
        mesh.position.y = spec.beam / 2;
        return mesh;
      });
      let glow: THREE.Mesh | null = null;
      if (!low) {
        glow = new THREE.Mesh(glowGeo, additive(color, 0.4, true));
        glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03;
        live.add(glow);
      }
      // light pulses running out from the pad: more of them on rarer guns, staggered so they chase each other
      const pulses = Array.from({ length: spec.pulses }, (_, k) => {
        const mat = additive(hot, 0.55);
        const mesh = new THREE.Mesh(ringGeo, mat);
        mesh.rotation.x = Math.PI / 2; mesh.position.y = 0.06;
        live.add(mesh);
        return { mesh, mat, offset: k / spec.pulses };
      });
      const gun = new THREE.Group();
      gun.position.y = 0.9;
      gun.castShadow = true;
      live.add(pad, ...beams, gun);
      // sparkles rising round the gun
      const count = low ? Math.ceil(spec.sparkles / 3) : spec.sparkles;
      const sparkles: Sparkle[] = Array.from({ length: count }, () => ({
        angle: Math.random() * Math.PI * 2, radius: 0.35 + Math.random() * 0.45,
        period: 1.8 + Math.random() * 1.6, phase: Math.random(), spin: (Math.random() - 0.5) * 1.6,
      }));
      const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
      const pointsGeo = this.geo(new THREE.BufferGeometry());
      pointsGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      pointsGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const pointsMat = new THREE.PointsMaterial({ map: dotTexture, size: 0.15, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      this.mats.push(pointsMat);
      const points = new THREE.Points(pointsGeo, pointsMat);
      points.frustumCulled = false;
      // the burst ring, for taking and returning
      const burstMat = additive(hot, 0);
      const burstRing = new THREE.Mesh(ringGeo, burstMat);
      burstRing.rotation.x = Math.PI / 2; burstRing.position.y = 0.1; burstRing.visible = false;
      root.add(live, points, burstRing);
      scene.add(root);
      this.views.push({ root, live, gun, weapon: p.weapon, tier, pulses, burstRing, burstMat, sparkles, points, positions, colors,
        beamMats, glow, color: hot, burstT: null, burstKind: "back", wasHere: !p.taken && !p.disabled });
    }
    this.rebuildModels();
  }

  rebuildModels(): void {
    for (const view of this.views) {
      view.gun.clear();
      if (view.weapon === "health") {
        const kit = buildHealthPack(this.bank); kit.scale.setScalar(2);
        view.gun.add(kit); continue;
      }
      const model = buildWeapon(view.weapon, this.bank.gunKit(view.weapon));
      const bounds = new THREE.Box3().setFromObject(model.group), size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
      const scale = 1.25 / Math.max(size.x, size.y, size.z, 0.01);
      model.group.scale.setScalar(scale); model.group.position.copy(center).multiplyScalar(-scale); view.gun.add(model.group);
    }
  }

  /** `eye`: the camera, for beamStrength; shared screens with several cameras leave it out and get full beams. */
  update(dt: number, pickups: PickupState[], eye?: { x: number; y: number; z: number }): void {
    this.t += dt;
    pickups.forEach((p, i) => {
      const v = this.views[i];
      const here = !p.taken && !p.disabled;
      if (here !== v.wasHere) { // taken just now, or just back: a burst of light
        v.wasHere = here;
        v.burstT = 0;
        v.burstKind = here ? "back" : "taken";
      }
      if (v.burstT !== null) { v.burstT += dt; if (v.burstT > BURST) v.burstT = null; }
      const bursting = v.burstT !== null;
      v.root.visible = here || bursting;
      v.live.visible = here;
      v.points.visible = here || bursting;
      if (!v.root.visible) return;
      const t = this.t;
      if (here) {
        const strength = eye ? beamStrength(Math.hypot(p.pos.x - eye.x, p.pos.z - eye.z)) : 1;
        v.gun.rotation.y = t * 1.8;
        v.gun.position.y = 0.9 + Math.sin(t * 2.4 + i) * 0.12;
        for (const m of v.beamMats) m.opacity = strength * (0.85 + 0.15 * Math.sin(t * 3 + i)); // a slow shimmer
        if (v.glow) { v.glow.scale.setScalar(0.9 + 0.12 * Math.sin(t * 2 + i)); }
        for (const pulse of v.pulses) {
          const k = (t / PULSE_PERIOD + pulse.offset + i * 0.17) % 1;
          pulse.mesh.scale.setScalar(0.55 + k * 1.15);
          pulse.mat.opacity = 0.6 * (1 - k) * (1 - k);
        }
      }
      // sparkles: rise from the pad, drift round, fade in and out; on a burst they fly outward instead
      const burstK = v.burstT === null ? 0 : v.burstT / BURST;
      const rise = 1.9 + v.tier * 0.5;
      for (let k = 0; k < v.sparkles.length; k++) {
        const s = v.sparkles[k];
        const u = (t / s.period + s.phase) % 1;
        const a = s.angle + t * s.spin;
        const out = bursting ? (v.burstKind === "taken" ? 0.4 + burstK * 2.2 : 1.8 - burstK * 1.4) : 1;
        const r = s.radius * out;
        v.positions[k * 3] = Math.cos(a) * r;
        v.positions[k * 3 + 1] = 0.15 + u * rise + (bursting ? burstK * 0.6 : 0);
        v.positions[k * 3 + 2] = Math.sin(a) * r;
        const fade = Math.sin(Math.PI * u) * (bursting ? 1 - burstK * 0.6 : 1) * (here || bursting ? 1 : 0);
        const dim = 0.6; // sparkles add together, so keep each one soft
        v.colors[k * 3] = v.color.r * fade * dim; v.colors[k * 3 + 1] = v.color.g * fade * dim; v.colors[k * 3 + 2] = v.color.b * fade * dim;
      }
      v.points.geometry.attributes.position.needsUpdate = true;
      v.points.geometry.attributes.color.needsUpdate = true;
      // the burst ring: grows fast and fades (white-hot when a pickup is taken, the gun's colour when it returns)
      v.burstRing.visible = bursting;
      if (bursting) {
        const grow = v.burstKind === "taken" ? 0.7 + burstK * 2.6 : 2.6 - burstK * 1.9; // out on taking, in on returning
        v.burstRing.scale.setScalar(grow);
        v.burstMat.opacity = 0.6 * (1 - burstK);
      }
    });
  }

  dispose(): void {
    this.bank.dispose();
    for (const v of this.views) this.scene.remove(v.root);
    for (const g of this.geos) g.dispose();
    this.dot?.dispose();
    for (const m of this.mats) m.dispose();
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  /** A soft round dot for the sparkles (made once, in the browser). */
  private softDot(): THREE.CanvasTexture {
    if (this.dot) return this.dot;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const g = canvas.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    this.dot = new THREE.CanvasTexture(canvas);
    this.dot.colorSpace = THREE.SRGBColorSpace;
    return this.dot;
  }
}

/** An open column whose vertex alpha fades from `alpha` at the foot to nothing at the top (needs vertexColors and transparency). */
function fadeColumn(radiusBottom: number, radiusTop: number, height: number, alpha: number): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 16, 1, true);
  const pos = g.getAttribute("position"), colors = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const k = pos.getY(i) / height + 0.5; // 0 foot, 1 top
    colors.set([1, 1, 1, alpha * Math.pow(1 - k, 1.15)], i * 4);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 4));
  return g;
}

/** A fadeColumn made of `layers` nested shells (radius from a quarter of the full size up to it), so its alpha builds up toward the middle. One mesh. */
function featheredColumn(radiusBottom: number, radiusTop: number, height: number, alpha: number, layers: number): THREE.BufferGeometry {
  const shells: THREE.BufferGeometry[] = [];
  for (let j = 0; j < layers; j++) {
    const s = 0.2 + 0.8 * (j + 1) / layers;
    shells.push(fadeColumn(radiusBottom * s, radiusTop * s, height, alpha));
  }
  const merged = mergeGeometries(shells)!;
  for (const g of shells) g.dispose();
  return merged;
}

/** A flat disc whose vertex alpha fades from the middle to nothing at the rim (lay it with rotation.x = -PI/2). */
function fadeDisc(radius: number, segments: number): THREE.CircleGeometry {
  const g = new THREE.CircleGeometry(radius, segments);
  const pos = g.getAttribute("position"), colors = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i)) / radius;
    colors.set([1, 1, 1, 0.55 * (1 - r) * (1 - r)], i * 4);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 4));
  return g;
}
