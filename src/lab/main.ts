// ---------------------------------------------------------------------------
// main.ts (Animation Lab)
// Purpose : Entry point of animation-lab.html: a test bench for viewing and refining every animation on every
//           operator and weapon, in first and third person. Loads the game's art (the approved preview set, as the
//           grip editors use), the imported clips (library.ts) and the game's code moves (procedural.ts), then runs
//           the viewport, timeline, inspector and the animation cards.
// Usage   : python tools/dev.py run (or npm run dev), open /animation-lab.html. Dev server only.
// Notes   : Which actor plays: an imported clip -> ClipActor (first person = a camera in its head); a game move ->
//           the operative (third person) or the viewmodel (first person). A move written for only one view shows
//           in that view with a note. Debug: window.lab holds the live objects; log channel "lab".
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import { Log } from "../core/log";
import { OPERATORS, OPERATOR_MODELS, type OperatorId } from "../net/profile";
import { loadMeshyArt } from "../game/yeet/meshyArt";
import { durationOf, sectionOf, viewsOf, type LabEntry, type LabView } from "./catalog";
import { ClipActor } from "./clipActor";
import { FitPanel } from "./fitPanel";
import { GetUpPanel } from "./getUpPanel";
import { GET_UPS, MOVE_SOURCES } from "../core/yeet/operatorMoves";
import { useOperatorMovesFrom } from "../game/yeet/clipLayer";
import { LibraryPane } from "./libraryPane";
import { loadClipLibrary } from "./library";
import { PreviewRenderer } from "./previews";
import { PROCEDURAL } from "./procedural";
import { ProceduralBody, ProceduralView } from "./proceduralActors";
import { buildRange } from "./stage";
import { WeaponFits } from "./weaponFit";

const STATE_KEY = "yeetpowder.animation-lab.state.v1";
const FRAME_STEP = 1 / 30;
const FP_EYE = new THREE.Vector3(0, 1.62, 0);
const LOOK_RATE = 0.005;
const Y_HALF_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

interface LabState {
  entry: string; view: LabView; operator: OperatorId; weapon: WeaponId | null;
  speed: number; loop: boolean; inPlace: boolean; leftIk: boolean; headLock: boolean; skeleton: boolean; live: boolean; savedGrips: boolean;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function loadState(): LabState {
  const base: LabState = { entry: "", view: "tp", operator: "navy", weapon: "pistol", speed: 1, loop: true, inPlace: true, leftIk: false, headLock: false, skeleton: false, live: false, savedGrips: true };
  try {
    const raw = JSON.parse(localStorage.getItem(STATE_KEY) ?? "{}") as Partial<LabState>;
    const s = { ...base, ...raw };
    if (!Object.hasOwn(OPERATORS, s.operator)) s.operator = "navy";
    if (s.weapon !== null && !TUNING.weaponOrder.includes(s.weapon)) s.weapon = "pistol";
    return s;
  } catch { return base; }
}

async function boot(): Promise<void> {
  const loading = $("loading");
  // whole clips for the get-up tuner (the game's baked file holds only the trimmed ranges)
  useOperatorMovesFrom((src) => `/lab-animations/${encodeURIComponent(MOVE_SOURCES[src].file)}`);
  const state = loadState();
  const saveState = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* fine */ } };

  loading.textContent = "Loading weapons and operators…";
  await loadMeshyArt((v) => (loading.textContent = `Loading weapons and operators… ${Math.round(v * 100)}%`), false, "approved");

  // ---- viewport ----
  const viewEl = $("view");
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute("aria-label", "Animation viewport");
  viewEl.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  buildRange(scene, { shadows: true });
  const tpCam = new THREE.PerspectiveCamera(40, 1, 0.05, 120);
  tpCam.position.set(2.4, 1.7, 4.2);
  const orbit = new OrbitControls(tpCam, renderer.domElement);
  orbit.target.set(0, 0.95, 0);
  orbit.enableDamping = true;
  const fpCam = new THREE.PerspectiveCamera(TUNING.aim.hipFov, 1, 0.02, 120);
  scene.add(fpCam);
  new ResizeObserver(() => {
    const w = viewEl.clientWidth, h = viewEl.clientHeight;
    renderer.setSize(w, h, false);
    tpCam.aspect = fpCam.aspect = w / Math.max(h, 1);
    tpCam.updateProjectionMatrix(); fpCam.updateProjectionMatrix();
  }).observe(viewEl);

  // ---- actors ----
  const clip = new ClipActor();
  const body = new ProceduralBody();
  body.useCamera(tpCam);
  const fpView = new ProceduralView();
  fpCam.add(fpView.root);
  scene.add(clip.root, body.root);
  const fits = new WeaponFits();
  const fitPanel = new FitPanel(fits, (fit) => { clip.fit = fit; previewsChanged(); });
  const getUpPanel = new GetUpPanel(() => { body.invalidate(); refreshPanels(); });

  // ---- catalog ----
  loading.textContent = "Loading animations…";
  const lib = await loadClipLibrary((done, total) => (loading.textContent = `Loading animations… ${done} / ${total} files`));
  const entries: LabEntry[] = [...lib.clips, ...PROCEDURAL];
  const previews = new PreviewRenderer();
  let entry: LabEntry = entries.find((e) => e.id === state.entry) ?? entries[0];
  let t = 0;
  let playing = true;
  let lookYaw = 0, lookPitch = 0;
  const procWeapon = (): WeaponId => state.weapon ?? "pistol";

  const pane = new LibraryPane(entries, previews, (e) => select(e));
  let previewJob = 0;
  /** Redraws every card for the current operator, weapon and fit (debounced through a job number). */
  function previewsChanged(): void {
    const job = ++previewJob;
    pane.invalidate(false);
    void previews.configure(state.operator, state.weapon, clip.fit).then(() => { if (job === previewJob) pane.invalidate(true); });
  }

  // ---- selection ----
  function select(e: LabEntry): void {
    entry = e;
    state.entry = e.id;
    saveState();
    t = 0;
    playing = true;
    if (e.kind === "clip") clip.setClip(e);
    body.set(e.kind === "procedural" ? e : null, procWeapon(), state.operator);
    fpView.set(e.kind === "procedural" ? e : null, procWeapon(), state.operator);
    pane.setActive(e.id);
    refreshPanels();
  }

  async function setOperator(id: OperatorId): Promise<void> {
    state.operator = id;
    saveState();
    $("hudSub").textContent = "Loading operator…";
    body.set(entry.kind === "procedural" ? entry : null, procWeapon(), id);
    fpView.set(entry.kind === "procedural" ? entry : null, procWeapon(), id);
    await clip.setOperator(id);
    previewsChanged();
    refreshPanels();
  }

  function setWeapon(id: WeaponId | null): void {
    state.weapon = id;
    saveState();
    clip.fit = id ? fits.get(id) : clip.fit;
    clip.setWeapon(id);
    body.set(entry.kind === "procedural" ? entry : null, procWeapon(), state.operator);
    fpView.set(entry.kind === "procedural" ? entry : null, procWeapon(), state.operator);
    fitPanel.show(id);
    pane.markWeapon(procWeapon());
    previewsChanged();
    refreshPanels();
  }

  function setView(v: LabView): void {
    state.view = v;
    saveState();
    $("viewTp").classList.toggle("on", v === "tp");
    $("viewFp").classList.toggle("on", v === "fp");
    lookYaw = lookPitch = 0;
  }

  /** Which actor and camera draw now, and the note when the entry lacks the chosen view. */
  function resolve(): { actor: "clip" | "body" | "view"; fp: boolean; note: string } {
    if (entry.kind === "clip") return { actor: "clip", fp: state.view === "fp", note: "" };
    const v = viewsOf(entry);
    if (state.view === "fp") return v.fp ? { actor: "view", fp: true, note: "" } : { actor: "body", fp: false, note: "Third-person only: shown from outside" };
    return v.tp ? { actor: "body", fp: false, note: "" } : { actor: "view", fp: true, note: "First-person only: shown from the eye" };
  }

  function refreshPanels(): void {
    const isClip = entry.kind === "clip";
    $("clipOptions").hidden = !isClip;
    $("fitPanel").hidden = !isClip;
    $("procOptions").hidden = isClip;
    getUpPanel.show(entry.id.startsWith("proc:getup:") ? GET_UPS.findIndex((g) => `proc:getup:${g.id}` === entry.id) : -1);
    $("hudName").textContent = entry.name;
    const weaponName = state.weapon ? TUNING.weapons[state.weapon].name : "no weapon";
    $("hudSub").textContent = `${sectionOf(entry)} · ${OPERATORS[state.operator].name} · ${weaponName}`;
    $("gripState").textContent = fpView.hasSavedGrips ? "Saved first-person grips found in this browser." : "No saved first-person grips in this browser: the game's own holds show.";
    const info = $("info");
    info.replaceChildren();
    const line = (label: string, value: string) => { const d = document.createElement("div"); const b = document.createElement("b"); b.textContent = label + ": "; d.append(b, value); info.append(d); };
    if (entry.kind === "clip") {
      line("File", entry.file);
      if (entry.alsoIn.length) line("Also in", entry.alsoIn.join(", "));
      const keys = Math.max(...entry.clip.tracks.map((k) => k.times.length));
      line("Length", `${entry.duration.toFixed(2)} s, ${keys} keys (${(keys / entry.duration).toFixed(0)} fps)`);
      line("Rig", clip.missing.length ? `missing on this operator: ${clip.missing.join(", ")}` : "every bone matched");
      line("Folder", lib.folder);
    } else {
      line("Game move", entry.blurb);
      const v = viewsOf(entry);
      line("Views", [v.tp && "third person", v.fp && "first person"].filter(Boolean).join(", "));
      if (entry.weapons) line("Made for", entry.weapons.map((w) => TUNING.weapons[w].name).join(", "));
      if (!state.weapon) line("Weapon", "game moves need a weapon: showing the Pea Pistol");
    }
  }

  // ---- inspector controls ----
  const opSel = $<HTMLSelectElement>("operator");
  const models = document.createElement("optgroup"); models.label = "Models";
  const tints = document.createElement("optgroup"); tints.label = "Tactical colour variants";
  for (const [id, o] of Object.entries(OPERATORS) as [OperatorId, { name: string }][]) {
    const opt = new Option(o.name, id);
    (OPERATOR_MODELS[id] ? models : tints).append(opt);
  }
  opSel.append(models, tints);
  opSel.value = state.operator;
  opSel.addEventListener("change", () => void setOperator(opSel.value as OperatorId));
  const wSel = $<HTMLSelectElement>("weapon");
  for (const id of TUNING.weaponOrder) wSel.append(new Option(TUNING.weapons[id].name, id));
  wSel.append(new Option("No weapon (clips)", ""));
  wSel.value = state.weapon ?? "";
  wSel.addEventListener("change", () => setWeapon((wSel.value || null) as WeaponId | null));
  $("viewTp").addEventListener("click", () => setView("tp"));
  $("viewFp").addEventListener("click", () => setView("fp"));
  const check = (id: string, key: "inPlace" | "leftIk" | "headLock" | "skeleton" | "live" | "loop" | "savedGrips", after?: () => void) => {
    const el = $<HTMLInputElement>(id);
    el.checked = state[key];
    el.addEventListener("change", () => { state[key] = el.checked; saveState(); after?.(); });
  };
  check("inPlace", "inPlace");
  check("leftIk", "leftIk");
  check("headLock", "headLock");
  check("skeleton", "skeleton");
  check("live", "live");
  check("loop", "loop");
  check("savedGrips", "savedGrips", () => { fpView.useSavedGrips = state.savedGrips; fpView.invalidate(); });
  fpView.useSavedGrips = state.savedGrips;
  $("reloadGrips").addEventListener("click", () => { fpView.reloadGrips(); refreshPanels(); });
  const speed = $<HTMLSelectElement>("speed");
  speed.value = String(state.speed);
  speed.addEventListener("change", () => { state.speed = Number(speed.value); saveState(); });

  // ---- timeline ----
  const playBtn = $("play"), scrub = $<HTMLInputElement>("scrub");
  const setPlaying = (p: boolean) => { playing = p; playBtn.textContent = p ? "Pause" : "Play"; };
  playBtn.addEventListener("click", () => setPlaying(!playing));
  const stepFrame = (dir: number) => { setPlaying(false); t = THREE.MathUtils.clamp(t + dir * FRAME_STEP, 0, durationOf(entry, procWeapon())); };
  $("prev").addEventListener("click", () => stepFrame(-1));
  $("next").addEventListener("click", () => stepFrame(1));
  scrub.addEventListener("input", () => { setPlaying(false); t = (Number(scrub.value) / 1000) * durationOf(entry, procWeapon()); });

  // ---- first-person look (drag) ----
  let dragging = false;
  renderer.domElement.addEventListener("pointerdown", (ev) => { if (resolve().fp) { dragging = true; renderer.domElement.setPointerCapture(ev.pointerId); } });
  renderer.domElement.addEventListener("pointerup", () => (dragging = false));
  renderer.domElement.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    lookYaw -= ev.movementX * LOOK_RATE;
    lookPitch = THREE.MathUtils.clamp(lookPitch - ev.movementY * LOOK_RATE, -1.4, 1.4);
  });
  renderer.domElement.addEventListener("dblclick", () => (lookYaw = lookPitch = 0));

  // ---- keys ----
  window.addEventListener("keydown", (ev) => {
    const tag = (ev.target as HTMLElement).tagName;
    if (tag === "INPUT" && (ev.target as HTMLInputElement).type !== "checkbox" && (ev.target as HTMLInputElement).type !== "range" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (ev.key === " ") { setPlaying(!playing); ev.preventDefault(); }
    else if (ev.key === "ArrowLeft") { stepFrame(-1); ev.preventDefault(); }
    else if (ev.key === "ArrowRight") { stepFrame(1); ev.preventDefault(); }
    else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
      const list = pane.shown();
      const i = list.indexOf(entry);
      const next = list[THREE.MathUtils.clamp(i + (ev.key === "ArrowUp" ? -1 : 1), 0, list.length - 1)];
      if (next && next !== entry) select(next);
      ev.preventDefault();
    } else if (ev.key.toLowerCase() === "v") setView(state.view === "tp" ? "fp" : "tp");
  });

  // ---- start ----
  setView(state.view);
  fitPanel.show(state.weapon);
  clip.fit = state.weapon ? fits.get(state.weapon) : clip.fit;
  clip.setWeapon(state.weapon);
  pane.markWeapon(procWeapon());
  await clip.setOperator(state.operator);
  select(entry);
  previewsChanged();
  loading.classList.add("done");
  (window as unknown as { lab: unknown }).lab = { clip, body, fpView, previews, pane, entries, scene, state };

  const timer = new THREE.Timer();
  const note = $("note");
  const frame = (now: number) => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.1);
    const dur = durationOf(entry, procWeapon());
    if (playing) {
      t += dt * state.speed;
      if (t >= dur) {
        if (state.loop) t %= dur;
        else { t = dur; setPlaying(false); }
      }
    }
    const r = resolve();
    note.textContent = r.note;
    note.style.display = r.note ? "block" : "none";
    $("crosshair").style.display = r.fp ? "block" : "none";
    clip.root.visible = r.actor === "clip";
    body.root.visible = r.actor === "body";
    fpView.root.visible = r.actor === "view";
    orbit.enabled = !r.fp;
    if (r.actor === "clip") {
      clip.inPlace = state.inPlace;
      clip.leftHandIk = state.leftIk;
      clip.showSkeleton = state.skeleton;
      clip.firstPerson = r.fp;
      clip.setTime(t);
      if (r.fp) {
        fpCam.position.copy(clip.eye);
        const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(lookPitch, lookYaw, 0, "YXZ"));
        if (state.headLock) fpCam.quaternion.copy(clip.headTurn).multiply(Y_HALF_TURN).multiply(look);
        else {
          const f = new THREE.Vector3(0, 0, 1).applyQuaternion(clip.headTurn);
          fpCam.rotation.set(lookPitch, Math.atan2(f.x, f.z) + Math.PI + lookYaw, 0, "YXZ");
        }
      } else if (!state.inPlace) {
        const hips = clip.hipsWorld(new THREE.Vector3());
        const shift = new THREE.Vector3(hips.x - orbit.target.x, 0, hips.z - orbit.target.z).multiplyScalar(Math.min(1, dt * 6));
        orbit.target.add(shift);
        tpCam.position.add(shift);
      }
    } else if (r.actor === "body") {
      if (playing) body.seek(t);
      else { body.seek(t); body.idle(dt); }
    } else {
      fpView.seek(t);
      fpCam.position.copy(FP_EYE);
      fpCam.rotation.set(lookPitch, Math.PI + lookYaw, 0, "YXZ");
    }
    if (!r.fp) orbit.update();
    renderer.render(scene, r.fp ? fpCam : tpCam);
    pane.tick(now, procWeapon());
    if (document.activeElement !== scrub) scrub.value = String(Math.round((t / dur) * 1000));
    $("time").textContent = `${t.toFixed(2)} / ${dur.toFixed(2)} s`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  Log.info("lab", `Animation Lab ready: ${entries.length} animations`);
}

boot().catch((err) => {
  Log.error("lab", String(err));
  const el = $("loading");
  el.classList.remove("done");
  el.textContent = `The lab failed to start: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
