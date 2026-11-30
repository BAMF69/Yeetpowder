// ---------------------------------------------------------------------------
// reloadCompare.ts (reload-compare.html, dev server only)
// Purpose : The three ways to get moving parts for reloads, side by side on the Glock 17, each playing the same
//           1.0 s reload (the Pea Pistol's TUNING reload): tilt in, magazine out, a fresh one in, slide released.
//             A  the current one-piece Glock, whole, with a separate magazine prop pulled out of the grip
//             B  the current Glock cut into frame / slide / magazine base in Blender (tools/blender/split_gun.py)
//             C  the Arsenal 128 Glock 17 (RetroFleshed), which ships with its slide and magazine as separate parts
// Usage   : python tools/dev.py run, open /reload-compare.html. B and C read assets_src/reload-trial/ (gitignored:
//           the Arsenal license allows its files only inside the game, not as files in the repo).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TUNING } from "../core/yeet/tuning";
import { buildRange } from "./stage";

const RELOAD = TUNING.weapons.pistol.reload; // s
const LENGTH = 0.186; // a Glock 17 is 186 mm long
const GRIP_AXIS = new THREE.Vector3(Math.sin(THREE.MathUtils.degToRad(18)), -Math.cos(THREE.MathUtils.degToRad(18)), 0); // down the grip, toward the back (+x)

const ease = (k: number) => k * k * (3 - 2 * k);
const span = (t: number, a: number, b: number) => ease(Math.min(1, Math.max(0, (t - a) / (b - a))));

/** One gun on the bench: a holder (tilts), and the parts the reload moves. */
interface Bench {
  holder: THREE.Group;
  slide: THREE.Object3D | null;
  mag: THREE.Object3D | null;
  slideRest: THREE.Vector3;
  magRest: THREE.Vector3;
  tris: number;
}

function triangles(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { const g = (m as THREE.Mesh).geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return Math.round(n);
}

/** Scales a model so it is LENGTH long, muzzle toward -x, centred on its bounds. */
function fit(model: THREE.Object3D, holder: THREE.Group): void {
  holder.add(model);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const s = LENGTH / Math.max(size.x, size.z);
  model.scale.multiplyScalar(s);
  holder.updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
  model.position.sub(holder.worldToLocal(c.clone()).sub(new THREE.Vector3()));
}

async function boot(): Promise<void> {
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
  orbit.target.set(0, 1.2, 0);
  const sideView = () => { cam.position.set(0, 1.22, 1.45); orbit.target.set(0, 1.2, 0); };
  sideView();
  new ResizeObserver(() => {
    renderer.setSize(view.clientWidth, view.clientHeight, false);
    cam.aspect = view.clientWidth / Math.max(1, view.clientHeight);
    cam.updateProjectionMatrix();
  }).observe(view);

  const [current, cut, arsenal] = await Promise.all([
    loader.loadAsync("assets/models/approved/weapons/glock-17.glb"),
    loader.loadAsync("assets_src/reload-trial/glock-cut.glb"),
    loader.loadAsync("assets_src/reload-trial/models/lod1/firearms_pistols_iconic_modern/gun_pistol_glock_17_LOD1.gltf"),
  ]);

  const benches: Bench[] = [];
  const place = (x: number) => { const h = new THREE.Group(); h.position.set(x, 1.2, 0); scene.add(h); return h; };

  // A: whole gun + a magazine prop (a box in the gun's own material) that starts hidden inside the grip
  {
    const holder = place(-0.3);
    const model = current.scene;
    fit(model, holder);
    let mat: THREE.Material | null = null;
    model.traverse((m) => { if ((m as THREE.Mesh).isMesh && !mat) mat = (m as THREE.Mesh).material as THREE.Material; });
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.1, 0.02), mat ?? new THREE.MeshStandardMaterial({ color: 0x222222 }));
    mag.castShadow = true;
    const magRest = new THREE.Vector3(0.047, -0.022, 0); // inside the grip, its base flush with the grip's bottom
    mag.position.copy(magRest);
    mag.rotation.z = THREE.MathUtils.degToRad(18);
    holder.add(mag);
    benches.push({ holder, slide: null, mag, slideRest: new THREE.Vector3(), magRest, tris: triangles(model) + 12 });
  }
  // B: the Blender cut
  {
    const holder = place(0);
    fit(cut.scene, holder);
    const slide = cut.scene.getObjectByName("slide") ?? null;
    const mag = cut.scene.getObjectByName("magazine") ?? null;
    benches.push({ holder, slide, mag, slideRest: slide?.position.clone() ?? new THREE.Vector3(), magRest: mag?.position.clone() ?? new THREE.Vector3(), tris: triangles(cut.scene) });
  }
  // C: the Arsenal 128 Glock: its slide and magazine nodes (the rounds ride in the magazine)
  {
    const holder = place(0.3);
    const model = arsenal.scene;
    model.rotation.y = Math.PI / 2; // its barrel runs along -z: turn it to -x like the others
    fit(model, holder);
    const slide = model.getObjectByName("gun_pistol_glock_17_Slide_LOD1") ?? null;
    const mag = model.getObjectByName("gun_pistol_glock_17_Magazine_LOD1") ?? null;
    benches.push({ holder, slide, mag, slideRest: slide?.position.clone() ?? new THREE.Vector3(), magRest: mag?.position.clone() ?? new THREE.Vector3(), tris: triangles(model) });
  }
  for (const b of benches) b.holder.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; } });

  // labels
  const LABELS = [
    ["A · Current gun + magazine prop", "no new art; the gun never opens, a box slides out of the grip"],
    ["B · Current gun cut in Blender", "frame / slide / mag base by flat cuts, caps filled"],
    ["C · Arsenal 128 Glock 17", "real slide, magazine and rounds as separate parts"],
  ];
  const labelHost = document.getElementById("labels")!;
  const labels = LABELS.map(([t, s], i) => {
    const d = document.createElement("div");
    d.className = "label";
    d.innerHTML = `<b>${t}</b><span>${s}</span><br><span>${benches[i].tris.toLocaleString()} triangles</span>`;
    labelHost.append(d);
    return d;
  });

  let playing = true, slow = false, t = 0;
  const play = document.getElementById("play")!, slowBtn = document.getElementById("slow")!, side = document.getElementById("side")!;
  play.addEventListener("click", () => { playing = !playing; play.textContent = playing ? "Pause" : "Play"; play.classList.toggle("on", playing); });
  slowBtn.addEventListener("click", () => { slow = !slow; slowBtn.classList.toggle("on", slow); });
  side.addEventListener("click", () => { sideView(); });
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-focus]")) b.addEventListener("click", () => focus(Number(b.dataset.focus)));
  const phase = document.getElementById("phase")!;
  /** A close look at bench i (0-2), from its right side and a little in front. */
  const focus = (i: number) => {
    const p = benches[i].holder.position;
    orbit.target.set(p.x + 0.01, p.y - 0.045, 0);
    cam.position.set(p.x - 0.07, p.y + 0.02, 0.62);
  };
  (window as unknown as { reload: unknown }).reload = { benches, focus, setT: (v: number) => { t = v; playing = false; } };

  const LOOP = RELOAD + 0.8; // the reload, then a beat of rest
  const timer = new THREE.Timer();
  const tmp = new THREE.Vector3();
  const frame = (now: number) => {
    timer.update(now);
    const dt = Math.min(0.1, timer.getDelta());
    if (playing) t = (t + dt * (slow ? 0.25 : 1)) % LOOP;
    const k = Math.min(1, t / RELOAD); // 0..1 through the reload
    const inReload = t < RELOAD;
    for (const b of benches) {
      // tilt in, hold, tilt back
      const tilt = inReload ? span(k, 0, 0.15) * (1 - span(k, 0.85, 1)) : 0;
      b.holder.rotation.set(THREE.MathUtils.degToRad(35) * tilt, 0, THREE.MathUtils.degToRad(-12) * tilt);
      b.holder.position.y = 1.2 - 0.01 * tilt;
      // magazine: out along the grip (0.10-0.35), gone, a fresh one up and seated (0.50-0.75)
      if (b.mag) {
        const out = inReload ? span(k, 0.1, 0.35) : 0;
        const back = inReload ? span(k, 0.5, 0.75) : 1;
        const d = k < 0.5 ? out * 0.14 : (1 - back) * 0.14;
        const parentScale = b.mag.parent ? b.mag.parent.getWorldScale(tmp).x : 1;
        const toParent = b.mag.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(b.holder.getWorldQuaternion(new THREE.Quaternion()));
        b.mag.position.copy(b.magRest).addScaledVector(GRIP_AXIS.clone().applyQuaternion(toParent), d / parentScale);
        b.mag.visible = !(inReload && k > 0.35 && k < 0.5);
      }
      // slide: locked back on the empty magazine until 0.82, then snaps forward
      if (b.slide) {
        const locked = inReload ? 1 - span(k, 0.82, 0.88) : 0;
        const parentScale = b.slide.parent ? b.slide.parent.getWorldScale(tmp).x : 1;
        b.slide.position.copy(b.slideRest).add(new THREE.Vector3(0.022 * locked / parentScale, 0, 0).applyQuaternion(b.slide.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(b.holder.getWorldQuaternion(new THREE.Quaternion()))));
      }
    }
    phase.textContent = !inReload ? "rest" : k < 0.1 ? "tilt in" : k < 0.35 ? "magazine out" : k < 0.5 ? "reach for a fresh one" : k < 0.75 ? "magazine in" : k < 0.88 ? "slide release" : "tilt back";
    orbit.update();
    renderer.render(scene, cam);
    // labels under each gun
    benches.forEach((b, i) => {
      const p = b.holder.getWorldPosition(tmp).add(new THREE.Vector3(0, -0.09, 0)).project(cam);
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
