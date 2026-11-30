// ---------------------------------------------------------------------------
// reloadCompare.ts (reload-compare.html, dev server only)
// Purpose : Reload options side by side, per gun, each playing the same reload at the game's reload time:
//             B  the current model cut into moving parts in Blender (tools/blender/split_gun.py)
//             C  an Arsenal 128 (RetroFleshed) gun of the same kind, whose moving parts come separate
//           ?gun=pistol|shotgun|sniper|copter|rocket|reaper|sakura|axe (the gunblades have no Arsenal match: B only).
// Usage   : python tools/dev.py run, open /reload-compare.html?gun=shotgun. Reads assets_src/reload-trial/ (gitignored:
//           the Arsenal license allows its files only inside the game, not as files in the repo; the cuts are
//           prototypes). Debug: window.reload.{setT(s), focus(i), reloadTime}.
// Notes   : Holder space: muzzle toward -x, up +y, the gun's right side (+z) toward the camera. Each gun's reload is a
//           list of part moves keyed on 0..1 through the reload (tilt in, the work, tilt back), the same for B and C so
//           only the art differs. These are blocking passes for timing and part paths, not final animation.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import { buildRange } from "./stage";

type V3 = [number, number, number];
const T = "assets_src/reload-trial/";
const A = (cls: string, id: string) => `${T}models/lod1/${cls}/${id}_LOD1.gltf`;

/** What a reload moves: a named part, and how (holder-space axes; pivots in the B source model's glTF units). */
interface Move {
  part: "b" | "c" | "both";
  /** Node name in the B cut, or the Arsenal node suffix ("Slide" -> <id>_Slide_LOD1); "b|C" names both. */
  name: string;
  /** Translation (m) times the key value; or a turn (deg times the key value) about `axis` through `pivot`. */
  move?: V3;
  turn?: { axis: V3; deg: number; pivotB?: V3 };
  /** key(k): the multiplier at reload fraction k (0..1). */
  key: (k: number) => number;
  /** Hidden while this returns true (a magazine that has left the hand). */
  hide?: (k: number) => boolean;
}
/** A loose prop (shell, cartridge, ammo box, rocket) for one side, at a holder-space path. */
interface Prop {
  for: "b" | "c" | "both";
  make: () => THREE.Object3D;
  /** Holder-space position (m) at reload fraction k; null hides it. */
  at: (k: number, g: Ctx) => THREE.Vector3 | null;
}
interface Ctx { length: number }
interface GunSpec {
  name: string;
  weapon: WeaponId;
  /** Length (m) both are drawn at. */
  length: number;
  b: string;
  c?: { url: string; id: string; name: string; turnY?: number };
  moves: Move[];
  props?: Prop[];
  bNote: string;
  cNote?: string;
}

const ease = (k: number) => k * k * (3 - 2 * k);
const span = (k: number, a: number, b: number) => ease(Math.min(1, Math.max(0, (k - a) / (b - a))));
/** Out between a0..a1, back between b0..b1. */
const outBack = (a0: number, a1: number, b0: number, b1: number) => (k: number) => span(k, a0, a1) * (1 - span(k, b0, b1));
const DOWN_GRIP: V3 = [Math.sin(0.31), -Math.cos(0.31), 0]; // down the grip, raked back 18 degrees

function shell(): THREE.Object3D {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.06, 12), new THREE.MeshStandardMaterial({ color: 0xb02020, roughness: 0.6 }));
  const brass = new THREE.Mesh(new THREE.CylinderGeometry(0.0101, 0.0101, 0.014, 12), new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.9, roughness: 0.3 }));
  brass.position.y = -0.03;
  g.add(hull, brass);
  g.rotation.z = Math.PI / 2; // along the barrel
  return g;
}
function cartridge(): THREE.Object3D {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0055, 0.07, 10), new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.9, roughness: 0.3 }));
  m.rotation.z = Math.PI / 2;
  return m;
}
function box(w: number, h: number, d: number, color = 0x3d4a33): THREE.Object3D {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
}
const magTrip = (a0: number, a1: number, b0: number, b1: number) => (k: number) => (k < (a1 + b0) / 2 ? span(k, a0, a1) : 1 - span(k, b0, b1));

const GUNS: Record<string, GunSpec> = {
  pistol: {
    name: "Pea Pistol (Glock 17)", weapon: "pistol", length: 0.186, b: `${T}glock-cut.glb`,
    c: { url: A("firearms_pistols_iconic_modern", "gun_pistol_glock_17"), id: "gun_pistol_glock_17", name: "Arsenal Glock 17", turnY: Math.PI / 2 },
    bNote: "slide and grip base cut out of the one-piece Glock", cNote: "real slide, magazine and rounds",
    moves: [
      { part: "both", name: "slide|Slide", move: [0.022, 0, 0], key: (k) => 1 - span(k, 0.82, 0.88) },
      { part: "both", name: "magazine|Magazine", move: DOWN_GRIP.map((v) => v * 0.14) as V3, key: magTrip(0.1, 0.35, 0.5, 0.75), hide: (k) => k > 0.35 && k < 0.5 },
    ],
  },
  shotgun: {
    name: "Boomstick (double barrel)", weapon: "shotgun", length: 0.75, b: `${T}shotgun-cut.glb`,
    c: { url: A("firearms_shotguns_exotic_sporting", "gun_sg_coach_sawed_off"), id: "gun_sg_coach_sawed_off", name: "Arsenal coach gun (sawed-off)", turnY: Math.PI / 2 },
    bNote: "barrels and fore-end cut off at the hinge", cNote: "hinged barrels, top lever and hammer",
    moves: [
      { part: "b", name: "barrels", turn: { axis: [0, 0, 1], deg: 38, pivotB: [0.15, 0.06, 0] }, key: outBack(0.08, 0.22, 0.78, 0.9) },
      { part: "c", name: "Barrel_Hinge", turn: { axis: [0, 0, 1], deg: 38 }, key: outBack(0.08, 0.22, 0.78, 0.9) },
      { part: "c", name: "Top_Lever", turn: { axis: [0, 1, 0], deg: 30 }, key: outBack(0.04, 0.1, 0.86, 0.92) },
    ],
    // two spent shells kicked out of the breech, two fresh ones pushed in
    props: [0, 1].map((i) => ({
      for: "both" as const, make: shell,
      at: (k: number, g: Ctx) => {
        const breech = new THREE.Vector3(-0.02 * g.length / 0.75, 0.03 + 0.012 * (i - 0.5), 0.011 * (i * 2 - 1));
        if (k < 0.2 || k > 0.8) return null;
        if (k < 0.4) { const f = span(k, 0.22, 0.4); return breech.add(new THREE.Vector3(0.12 * f, 0.18 * f - 0.25 * f * f, 0.05 * f)); }
        if (k < 0.45) return null;
        const f = span(k, 0.45 + i * 0.08, 0.6 + i * 0.08);
        return breech.add(new THREE.Vector3(0.1 * (1 - f), 0.05 * (1 - f), 0));
      },
    })),
  },
  sniper: {
    name: "Spin Doctor (sniper)", weapon: "sniper", length: 1.2, b: `${T}sniper-cut.glb`,
    c: { url: A("firearms_snipers_modern_heavy", "gun_sniper_ai_awm"), id: "gun_sniper_ai_awm", name: "Arsenal AWM", turnY: Math.PI / 2 },
    bNote: "the lever loop cut free (the model is a lever action)", cNote: "bolt and box magazine",
    moves: [
      { part: "b", name: "lever", turn: { axis: [0, 0, 1], deg: -50, pivotB: [0.36, -0.065, 0] }, key: outBack(0.1, 0.22, 0.7, 0.82) },
      { part: "c", name: "Bolt", turn: { axis: [1, 0, 0], deg: 70 }, key: (k) => span(k, 0.08, 0.14) * (1 - span(k, 0.82, 0.88)) },
      { part: "c", name: "Bolt", move: [0.09, 0, 0], key: (k) => span(k, 0.14, 0.24) * (1 - span(k, 0.74, 0.82)) },
      { part: "c", name: "Magazine", move: [0, -0.16, 0], key: magTrip(0.3, 0.45, 0.55, 0.7), hide: (k) => k > 0.45 && k < 0.55 },
    ],
    props: [0, 1, 2].map((i) => ({
      for: "b" as const, make: cartridge,
      at: (k: number) => { const a = 0.28 + i * 0.12; if (k < a || k > a + 0.12) return null; const f = span(k, a, a + 0.1); return new THREE.Vector3(0.12, -0.02 + 0.08 * (1 - f), 0.03 + 0.06 * (1 - f)); },
    })),
  },
  copter: {
    name: "Gatling Copter (minigun)", weapon: "copter", length: 0.8, b: `${T}minigun-cut.glb`,
    c: { url: A("firearms_lmgs_heavy_machineguns", "gun_lmg_m134_minigun"), id: "gun_lmg_m134_minigun", name: "Arsenal M134", turnY: Math.PI / 2 },
    bNote: "barrel cluster cut free to spin; the model has no ammo box, so a box prop", cNote: "barrel cluster and ammo box",
    moves: [
      // spin down from firing, then a test spin-up at the end
      { part: "b", name: "barrels", turn: { axis: [1, 0, 0], deg: 1, pivotB: [0, -0.07, 0.015] }, key: (k) => 900 * (1 - (1 - Math.min(1, k / 0.3)) ** 2) + 600 * span(k, 0.85, 1) ** 2 },
      { part: "c", name: "Barrel_Cluster", turn: { axis: [1, 0, 0], deg: 1 }, key: (k) => 900 * (1 - (1 - Math.min(1, k / 0.3)) ** 2) + 600 * span(k, 0.85, 1) ** 2 },
      { part: "c", name: "Ammo_Box", move: [0, -0.2, 0.08], key: magTrip(0.2, 0.4, 0.55, 0.75), hide: (k) => k > 0.4 && k < 0.55 },
    ],
    props: [{ for: "b", make: () => box(0.12, 0.11, 0.07), at: (k) => { if (k > 0.4 && k < 0.55) return null; const d = magTrip(0.2, 0.4, 0.55, 0.75)(k); return new THREE.Vector3(0.12, -0.13 - 0.2 * d, 0.07 + 0.08 * d); } }],
  },
  rocket: {
    name: "Rocket Launcher", weapon: "rocket", length: 0.95, b: "assets/models/approved/weapons/at-2x-launcher.glb",
    c: { url: A("firearms_launchers_heavy_ordnance", "gun_lnch_rpg7"), id: "gun_lnch_rpg7", name: "Arsenal RPG-7", turnY: Math.PI / 2 },
    bNote: "no cut needed: the game's own rocket model slides into the muzzle", cNote: "the warhead is its own part",
    moves: [
      { part: "c", name: "Warhead", move: [-0.45, 0, 0], key: (k) => (k < 0.2 ? 1 : 1 - span(k, 0.2, 0.65)), hide: (k) => k < 0.2 },
    ],
    props: [{ for: "b", make: () => new THREE.Group(), at: (k, g) => (k < 0.2 || k > 0.7 ? null : new THREE.Vector3(-g.length * 0.5 - 0.35 * (1 - span(k, 0.2, 0.65)) + 0.1, 0.02, 0)) }],
  },
  reaper: {
    name: "Reaper's Kick", weapon: "reaper", length: 1.2, b: `${T}reaper-cut.glb`,
    bNote: "the box magazine cut out of the rifle (no Arsenal gunblade)",
    moves: [{ part: "b", name: "magazine", move: [0.03, -0.18, 0], key: magTrip(0.1, 0.32, 0.5, 0.75), hide: (k) => k > 0.32 && k < 0.5 }],
  },
  sakura: {
    name: "Six-Shot Sakura", weapon: "sakura", length: 1.0, b: `${T}sakura-cut.glb`,
    bNote: "the revolver cylinder at the guard cut free: swing out, spin, back",
    moves: [
      { part: "b", name: "cylinder", turn: { axis: [1, 0, 0], deg: 720, pivotB: [0.29, 0, 0] }, key: (k) => span(k, 0.22, 0.78) },
      { part: "b", name: "cylinder", move: [0, 0, 0.07], key: outBack(0.08, 0.2, 0.8, 0.9) },
    ],
  },
  axe: {
    name: "Kaboomerax", weapon: "axe", length: 1.1, b: `${T}axe-cut.glb`,
    bNote: "rocket nose and grenade drum cut free (no Arsenal match)",
    moves: [
      { part: "b", name: "nose", move: [-0.3, 0, 0], key: magTrip(0.1, 0.3, 0.45, 0.7), hide: (k) => k > 0.3 && k < 0.45 },
      { part: "b", name: "drum", move: [0, 0.14, 0], key: outBack(0.15, 0.3, 0.6, 0.75) },
    ],
  },
};

interface Bench {
  side: "b" | "c";
  holder: THREE.Group;
  model: THREE.Object3D;
  parts: Map<string, { obj: THREE.Object3D; rest: THREE.Matrix4 }>;
  props: { obj: THREE.Object3D; spec: Prop }[];
  tris: number;
}

function triangles(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { const g = (m as THREE.Mesh).geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return Math.round(n);
}

/** Scales a model so it is `length` long along x (muzzle toward -x), centred on its bounds. */
function fit(model: THREE.Object3D, holder: THREE.Group, length: number): void {
  holder.add(model);
  holder.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  model.scale.multiplyScalar(length / Math.max(size.x, 1e-6));
  holder.updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
  model.position.sub(holder.worldToLocal(c.clone()));
  holder.updateMatrixWorld(true);
}

const nodeName = (side: "b" | "c", name: string, spec: GunSpec) => {
  const names = name.split("|");
  return side === "b" ? names[0] : `${spec.c!.id}_${names[names.length - 1]}_LOD1`;
};

async function boot(): Promise<void> {
  const key = new URLSearchParams(location.search).get("gun") ?? "pistol";
  const spec = GUNS[key] ?? GUNS.pistol;
  const reload = TUNING.weapons[spec.weapon].reload;
  document.title = `Reload: ${spec.name}`;
  const sel = document.getElementById("gun") as HTMLSelectElement;
  for (const [k, g] of Object.entries(GUNS)) sel.append(new Option(g.name, k));
  sel.value = key;
  sel.addEventListener("change", () => { location.search = `?gun=${sel.value}`; });

  const loader = new GLTFLoader();
  const view = document.getElementById("view")!;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  view.append(renderer.domElement);
  const scene = new THREE.Scene();
  buildRange(scene, { shadows: true });
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
  const orbit = new OrbitControls(cam, renderer.domElement);
  new ResizeObserver(() => {
    renderer.setSize(view.clientWidth, view.clientHeight, false);
    cam.aspect = view.clientWidth / Math.max(1, view.clientHeight);
    cam.updateProjectionMatrix();
  }).observe(view);

  const gap = spec.length * 1.3;
  const sides: ("b" | "c")[] = spec.c ? ["b", "c"] : ["b"];
  const [bGltf, cGltf, rocketGltf] = await Promise.all([
    loader.loadAsync(spec.b),
    spec.c ? loader.loadAsync(spec.c.url) : Promise.resolve(null),
    key === "rocket" ? loader.loadAsync("assets/models/approved/weapons/at-2x-rocket.glb") : Promise.resolve(null),
  ]);
  const ctx: Ctx = { length: spec.length };
  const benches: Bench[] = sides.map((side, i) => {
    const holder = new THREE.Group();
    holder.position.set((i - (sides.length - 1) / 2) * gap, 1.2, 0);
    scene.add(holder);
    const model = side === "b" ? bGltf.scene : cGltf!.scene;
    if (side === "c" && spec.c?.turnY) model.rotation.y = spec.c.turnY;
    fit(model, holder, spec.length);
    model.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true; });
    const parts = new Map<string, { obj: THREE.Object3D; rest: THREE.Matrix4 }>();
    const holderInv = holder.matrixWorld.clone().invert();
    for (const mv of spec.moves) {
      if (mv.part !== "both" && mv.part !== side) continue;
      const nm = nodeName(side, mv.name, spec);
      const obj = model.getObjectByName(nm);
      if (!obj) { console.warn(`reload-compare: no part ${nm}`); continue; }
      if (!parts.has(nm)) parts.set(nm, { obj, rest: holderInv.clone().multiply(obj.matrixWorld) });
    }
    const props = (spec.props ?? []).filter((p) => p.for === "both" || p.for === side).map((p) => {
      let obj = p.make();
      if (key === "rocket" && rocketGltf) { obj = rocketGltf.scene.clone(); fit(obj, new THREE.Group(), spec.length * 0.55); }
      obj.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true; });
      holder.add(obj);
      return { obj, spec: p };
    });
    return { side, holder, model, parts, props, tris: triangles(model) };
  });

  // labels
  const labelHost = document.getElementById("labels")!;
  const labels = benches.map((b) => {
    const d = document.createElement("div");
    d.className = "label";
    const title = b.side === "b" ? "B · current model, cut in Blender" : `C · ${spec.c!.name}`;
    d.innerHTML = `<b>${title}</b><span>${b.side === "b" ? spec.bNote : spec.cNote}</span><br><span>${b.tris.toLocaleString()} triangles</span>`;
    labelHost.append(d);
    return d;
  });

  const allView = () => { orbit.target.set(0, 1.2, 0); cam.position.set(0, 1.22, gap * sides.length * 1.9 + 0.3); };
  const focus = (i: number) => {
    const p = benches[i]?.holder.position ?? new THREE.Vector3(0, 1.2, 0);
    orbit.target.set(p.x, p.y - spec.length * 0.08, 0);
    cam.position.set(p.x - spec.length * 0.25, p.y + spec.length * 0.08, spec.length * 2.3 + 0.15);
  };
  allView();
  let playing = true, slow = false, t = 0;
  const play = document.getElementById("play")!, slowBtn = document.getElementById("slow")!;
  play.addEventListener("click", () => { playing = !playing; play.textContent = playing ? "Pause" : "Play"; play.classList.toggle("on", playing); });
  slowBtn.addEventListener("click", () => { slow = !slow; slowBtn.classList.toggle("on", slow); });
  document.getElementById("side")!.addEventListener("click", allView);
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-focus]")) b.addEventListener("click", () => focus(Number(b.dataset.focus)));
  (window as unknown as { reload: unknown }).reload = { benches, focus, reloadTime: reload, setT: (v: number) => { t = v; playing = false; } };

  const LOOP = reload + 0.6;
  const timer = new THREE.Timer();
  const tmp = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const pivots = new Map<string, THREE.Vector3>();
  const frame = (now: number) => {
    timer.update(now);
    const dt = Math.min(0.1, timer.getDelta());
    if (playing) t = (t + dt * (slow ? 0.25 : 1)) % LOOP;
    const inReload = t < reload;
    const k = inReload ? t / reload : 1;
    for (const b of benches) {
      const tilt = inReload ? span(k, 0, 0.12) * (1 - span(k, 0.88, 1)) : 0;
      b.holder.rotation.set(THREE.MathUtils.degToRad(30) * tilt, 0, THREE.MathUtils.degToRad(-10) * tilt);
      b.holder.updateMatrixWorld(true);
      // each part: its rest (holder space) with this frame's moves applied, then back into its parent's space
      const deltas = new Map<string, THREE.Matrix4>();
      const hidden = new Set<string>();
      for (const mv of spec.moves) {
        if (mv.part !== "both" && mv.part !== b.side) continue;
        const nm = nodeName(b.side, mv.name, spec);
        const part = b.parts.get(nm);
        if (!part) continue;
        const v = mv.key(k);
        const D = deltas.get(nm) ?? new THREE.Matrix4();
        if (mv.move) D.premultiply(new THREE.Matrix4().makeTranslation(mv.move[0] * v, mv.move[1] * v, mv.move[2] * v));
        if (mv.turn) {
          const pk = b.side + nm + String(mv.turn.pivotB ?? "");
          let pivot = pivots.get(pk);
          if (!pivot) {
            pivot = mv.turn.pivotB && b.side === "b"
              ? b.holder.worldToLocal(b.model.localToWorld(new THREE.Vector3(...mv.turn.pivotB)))
              : new THREE.Vector3().setFromMatrixPosition(part.rest);
            pivots.set(pk, pivot);
          }
          q.setFromAxisAngle(tmp.set(...mv.turn.axis).normalize(), THREE.MathUtils.degToRad(mv.turn.deg * v));
          D.premultiply(new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
            .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
            .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z)));
        }
        deltas.set(nm, D);
        if (inReload && mv.hide?.(k)) hidden.add(nm);
      }
      for (const [nm, D] of deltas) {
        const part = b.parts.get(nm)!;
        m4.copy(b.holder.matrixWorld).multiply(D).multiply(part.rest);
        m4.premultiply(part.obj.parent!.matrixWorld.clone().invert());
        m4.decompose(part.obj.position, part.obj.quaternion, part.obj.scale);
        part.obj.visible = !hidden.has(nm);
      }
      for (const p of b.props) {
        const at = inReload ? p.spec.at(k, ctx) : null;
        p.obj.visible = !!at;
        if (at) p.obj.position.copy(at);
      }
    }
    orbit.update();
    renderer.render(scene, cam);
    benches.forEach((b, i) => {
      const p = b.holder.getWorldPosition(tmp).add(new THREE.Vector3(0, -spec.length * 0.35, 0)).project(cam);
      labels[i].style.left = `${(p.x * 0.5 + 0.5) * view.clientWidth}px`;
      labels[i].style.top = `${(-p.y * 0.5 + 0.5) * view.clientHeight}px`;
    });
    requestAnimationFrame(frame);
  };
  document.getElementById("loading")!.classList.add("done");
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  const el = document.getElementById("loading")!;
  el.textContent = `Failed: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
