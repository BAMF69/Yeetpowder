// ---------------------------------------------------------------------------
// scopeEditor.ts (scope-editor.html, dev server only)
// Purpose : Move and turn a weapon's separate "scope" node with a gizmo or sliders, then save the offset to
//           data/yeet/scope-mounts.json, which the game applies when it loads the art (scopeMount.ts, meshyArt.ts).
// Usage   : python tools/dev.py run, open /scope-editor.html (?weapon=reaper). Debug: window.scopeEditor.{mount, node}.
// Notes   : Works in the glb's own space (see scopeMount.ts): +x toward the stock, +y up, +z the gun's left.
//           Saving goes through the dev server's POST /__scope-mounts (vite.config.ts). The file change can make
//           Vite reload the page, so the camera is kept in sessionStorage across that.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-30
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { applyScopeMount, readMount, SCOPE_MOUNTS, SCOPE_NODE, ZERO_MOUNT, type ScopeMount, type V3 } from "../game/yeet/scopeMount";

/** Weapons whose glb has a scope node (add here when another model gets one split off). */
const MODELS: Record<string, { name: string; url: string }> = {
  reaper: { name: "Reaper's Kick", url: "assets/models/meshy/reaper_scythe.glb" },
};
if (import.meta.env.DEV && new URLSearchParams(location.search).get("weapon") === "reaperpreview") {
  MODELS.reaperpreview = { name: "Reaper's Kick (low-poly preview)", url: "/assets_src/reload-trial/reaper-scope-preview.glb" };
}
const CAM_KEY = "yeetpowder.scope-editor.camera";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $("status");
const say = (text: string, kind: "" | "dirty" | "err" = "") => { status.textContent = text; status.className = kind; };
const copyMount = (m: ScopeMount): ScopeMount => ({ position: [...m.position], rotation: [...m.rotation] });
const same = (a: ScopeMount, b: ScopeMount) => JSON.stringify(a) === JSON.stringify(b);

// --- scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$("view").appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x12141a);
scene.add(new THREE.HemisphereLight(0xdde6ff, 0x30281e, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(1, 2, 1.5);
scene.add(sun);
const grid = new THREE.GridHelper(4, 40, 0x3a4152, 0x252a35);
grid.position.y = -0.7;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
const gizmo = new TransformControls(camera, renderer.domElement);
gizmo.setSize(0.8);
gizmo.setSpace("local");
scene.add(gizmo.getHelper());
gizmo.addEventListener("dragging-changed", (e) => { orbit.enabled = !e.value; });

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// --- state
const asked = new URLSearchParams(location.search).get("weapon") ?? "";
const weapon = MODELS[asked] ? asked : "reaper";
const preview = weapon === "reaperpreview";
if (preview) $("save").textContent = "Save preview mount";
let model: THREE.Object3D | null = null;
let node: THREE.Object3D | null = null;
let ghost: THREE.Object3D | null = null;
let saved = copyMount(SCOPE_MOUNTS[weapon] ?? ZERO_MOUNT);
let mount = copyMount(saved);

// --- sliders
type Row = { range: HTMLInputElement; num: HTMLInputElement };
const rows: { pos: Row[]; rot: Row[] } = { pos: [], rot: [] };
function makeRow(host: HTMLElement, label: string, min: number, max: number, step: number, set: (v: number) => void): Row {
  const row = document.createElement("div");
  row.className = "row";
  const l = document.createElement("label");
  l.textContent = label;
  const range = document.createElement("input");
  range.type = "range";
  const num = document.createElement("input");
  num.type = "number";
  for (const el of [range, num]) { el.min = String(min); el.max = String(max); el.step = String(step); el.setAttribute("aria-label", label); }
  range.addEventListener("input", () => { num.value = range.value; set(Number(range.value)); });
  num.addEventListener("change", () => { const v = Number(num.value); if (Number.isFinite(v)) { range.value = String(v); set(v); } });
  row.append(l, range, num);
  host.appendChild(row);
  return { range, num };
}
["Forward/back", "Up/down", "Left/right"].forEach((a, i) =>
  rows.pos.push(makeRow($("posRows"), a, -0.4, 0.4, 0.001, (v) => { mount.position[i] = v; place(); })));
["Cant (roll)", "Yaw", "Pitch"].forEach((a, i) =>
  rows.rot.push(makeRow($("rotRows"), a, -180, 180, 0.5, (v) => { mount.rotation[i] = v; place(); })));

function syncSliders() {
  mount.position.forEach((v, i) => { rows.pos[i].range.value = rows.pos[i].num.value = String(v); });
  mount.rotation.forEach((v, i) => { rows.rot[i].range.value = rows.rot[i].num.value = String(v); });
}
function refreshStatus() {
  if (same(mount, saved)) say("Saved: matches data/yeet/scope-mounts.json.");
  else say("Unsaved changes.", "dirty");
}
/** Mount -> node (sliders and buttons). */
function place() {
  if (model) applyScopeMount(model, mount);
  refreshStatus();
}
/** Node -> mount (gizmo drags). */
gizmo.addEventListener("objectChange", () => {
  if (!node) return;
  mount = readMount(node);
  syncSliders();
  refreshStatus();
});

// --- camera views around the scope (+z is the gun's left)
function view(kind: string) {
  const t = node ? node.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const d = 0.9;
  const at: Record<string, V3> = { left: [0, 0.05, d], right: [0, 0.05, -d], behind: [d, 0.06, 0], top: [0.001, d, 0], three: [0.55, 0.45, 0.6] };
  const o = at[kind] ?? at.three;
  orbit.target.copy(t);
  camera.position.set(t.x + o[0], t.y + o[1], t.z + o[2]);
  orbit.update();
}
document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view!)));

// --- tools
function setMode(m: "translate" | "rotate") {
  gizmo.setMode(m);
  $("modeMove").classList.toggle("on", m === "translate");
  $("modeRotate").classList.toggle("on", m === "rotate");
}
function toggleSpace() {
  gizmo.setSpace(gizmo.space === "local" ? "world" : "local");
  $("space").textContent = gizmo.space === "local" ? "Local" : "World";
}
$("modeMove").addEventListener("click", () => setMode("translate"));
$("modeRotate").addEventListener("click", () => setMode("rotate"));
$("space").addEventListener("click", toggleSpace);
addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT") return;
  const k = e.key.toLowerCase();
  if (k === "w") setMode("translate");
  if (k === "e") setMode("rotate");
  if (k === "q") toggleSpace();
  if (e.key === "Shift") { gizmo.setTranslationSnap(0.005); gizmo.setRotationSnap(THREE.MathUtils.degToRad(5)); }
});
addEventListener("keyup", (e) => { if (e.key === "Shift") { gizmo.setTranslationSnap(null); gizmo.setRotationSnap(null); } });
document.querySelectorAll<HTMLButtonElement>("[data-cant]").forEach((b) => b.addEventListener("click", () => {
  mount.rotation[0] = Number(b.dataset.cant);
  syncSliders();
  place();
}));
$<HTMLInputElement>("ghost").addEventListener("change", (e) => { if (ghost) ghost.visible = (e.target as HTMLInputElement).checked; });
$("reset").addEventListener("click", () => { mount = copyMount(ZERO_MOUNT); syncSliders(); place(); });
$("revert").addEventListener("click", () => { mount = copyMount(saved); syncSliders(); place(); });
$("copy").addEventListener("click", async () => {
  const text = JSON.stringify({ [weapon]: mount }, null, 2);
  try { await navigator.clipboard.writeText(text); say("Copied to the clipboard."); } catch { say(text); }
});
$("save").addEventListener("click", async () => {
  say("Saving…");
  try {
    keepCamera();
    const body = JSON.stringify({ ...SCOPE_MOUNTS, [weapon]: mount });
    const r = await fetch("/__scope-mounts", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (!r.ok) throw new Error(await r.text());
    saved = copyMount(mount);
    say(preview ? "Preview mount saved to data/yeet/scope-mounts.json." : "Saved to data/yeet/scope-mounts.json. Reload the game to see it.");
  } catch (err) {
    say(`Save failed: ${String(err)} (this needs the dev server)`, "err");
  }
});
addEventListener("beforeunload", (e) => { keepCamera(); if (!same(mount, saved)) e.preventDefault(); });

function keepCamera() {
  try {
    sessionStorage.setItem(CAM_KEY, JSON.stringify({ weapon, p: camera.position.toArray(), t: orbit.target.toArray(), mode: gizmo.mode }));
  } catch { /* the camera just starts at the default view */ }
}
function restoreCamera(): boolean {
  try {
    const c = JSON.parse(sessionStorage.getItem(CAM_KEY) ?? "null");
    if (!c || c.weapon !== weapon) return false;
    camera.position.fromArray(c.p);
    orbit.target.fromArray(c.t);
    orbit.update();
    if (c.mode === "rotate") setMode("rotate");
    return true;
  } catch { return false; }
}

// --- weapon picker and load
const pick = $<HTMLSelectElement>("weapon");
for (const [id, m] of Object.entries(MODELS)) pick.add(new Option(m.name, id, id === weapon, id === weapon));
pick.addEventListener("change", () => { location.search = `?weapon=${pick.value}`; });

async function load() {
  const gltf = await new GLTFLoader().loadAsync(`${MODELS[weapon].url}?v=${Date.now()}`);
  model = gltf.scene;
  scene.add(model);
  node = model.getObjectByName(SCOPE_NODE) ?? null;
  $("loading").classList.add("done");
  if (!node) { say(`${MODELS[weapon].name} has no "${SCOPE_NODE}" node in its glb.`, "err"); return; }
  // ghost: the scope where the model has it, as a faint wireframe (cloned before the mount moves it)
  ghost = node.clone();
  ghost.traverse((o) => {
    if (o instanceof THREE.Mesh) o.material = new THREE.MeshBasicMaterial({ color: 0x7fd4ff, wireframe: true, transparent: true, opacity: 0.25 });
  });
  node.parent!.add(ghost);
  applyScopeMount(model, mount);
  gizmo.attach(node);
  syncSliders();
  refreshStatus();
  if (!restoreCamera()) view("three");
}
load().catch((err) => { $("loading").textContent = `Could not load the model: ${String(err)}`; });

renderer.setAnimationLoop(() => { orbit.update(); renderer.render(scene, camera); });
(window as unknown as { scopeEditor: object }).scopeEditor = { get mount() { return mount; }, get node() { return node; } };
