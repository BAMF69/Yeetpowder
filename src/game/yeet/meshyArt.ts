// ---------------------------------------------------------------------------
// meshyArt.ts
// Purpose : Approved Meshy weapons and equipment in release and development builds, plus the original Tactical
//           operative. The sniper scythe is Reaper's Kick and the katana
//           gunblade as the Six-Shot Sakura, the Kaboomerax (first person and third person), and the rigged tactical character as the operative (your body in third person, duel
//           opponents and bots; operativeSkin.ts drives its bones from the code figure's poses). Loaded during the world's loading screen; until then, or if a file fails, the code-built
//           models stay (gunModels.ts), so nothing depends on the art being there.
// Usage   : await loadMeshyArt(progress)   in a world's load(); then vm.rebuildGun("reaper") for guns already built
//           and op.useSkin(operativeArt()!) for operatives already made
//           ?noart skips it (the code models, e.g. to compare or on a slow phone).
// Notes   : The .glb files are the Meshy exports with their textures shrunk to 1024 px JPEG by tools/slim_glb.mjs
//           (44 MB -> 0.8 MB for the scythe); everything else in them is as Meshy made it. ASSET_LOG A-0012 to A-0015.
//           Meshy's weapons lie along X with the business end toward -X, +Y up; gun space is barrel toward -Z, so
//           they turn -90 degrees about Y. Hand points were measured from the vertices (WEAPONS below). The shared geometry, materials and
//           textures live as long as the page (each gun is a clone), so the material banks never dispose them.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { modelLoader } from "../modelLoader";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { WeaponId } from "../../core/yeet/tuning";
import { Log } from "../../core/log";
import { registerWeaponArt, type WeaponModel } from "./gunModels";
import { registerHealthPackPreview } from "./healthPack";
import { openShieldViewport, SHIELD_WINDOW } from "./shieldViewport";
import { applyScopeMount, SCOPE_MOUNTS } from "./scopeMount";
import { RocketAnimation, shapeRocketRound } from "./rocketAnimation";
import { MagazineAnimation, type MagazineWeapon } from "./magazineAnimation";
import { SandboxWeaponAnimation, type SandboxWeapon } from "./sandboxWeaponAnimation";

import { enableOperatorArt, operatorArtEnabled, loadOperatorArt } from "./operatorArt";

const GRIP_OPERATORS = [
  { id: "soldier", name: "Tactical T-Pose Soldier", file: "tactical-soldier-rigged.glb" },
  { id: "samurai", name: "Samurai", file: "samurai-rigged.glb" },
  { id: "viking", name: "Viking", file: "viking-rigged.glb" },
] as const;

export async function loadGripOperators() {
  if (!import.meta.env.DEV) return [];
  const loader = modelLoader();
  return Promise.all(GRIP_OPERATORS.map(async ({ id, name, file }) => {
    try {
      const { scene } = await loader.loadAsync(`assets_src/additional-art/${file}`);
      let skinned = false;
      scene.traverse((object) => { if (object instanceof THREE.SkinnedMesh && object.skeleton.bones.length) skinned = true; });
      if (!skinned) throw new Error("The GLB has no skinned mesh.");
      return { id, name, scene };
    } catch (error) {
      Log.warn("art", `${name} did not load: ${String(error)}`);
      return { id, name, scene: null };
    }
  }));
}
/** Metres per model unit when held (gunModels' SCALE for every gun but the Gatling). */
const HELD_SCALE = 0.62;
const LARGE_PREVIEW = 1.4;

type P3 = readonly [number, number, number];
interface WeaponArt {
  url: string;
  scale?: number;
  rocketRig?: boolean;
  magazineRig?: MagazineWeapon;
  sandboxRig?: SandboxWeapon;
  /**
   * Which way it lies in Meshy's space: "x-" (default) has its business end toward -x and +y up (the scythe, the
   * katana); "x-blade-down" also points -x forward but turns its blade (hanging toward -y) onto the top (the Rocket
   * Axe: its knobbed -x end is the handle's butt the rockets leave from).
   */
  orient?: "x-" | "x-blade-down" | "upright";
  /** Model units per Meshy unit (sized against the code-built model it replaces). */
  fit: number;
  /** Optional extra length along the original weapon's X axis. */
  length?: number;
  /** Hand points and the muzzle in Meshy's own space (x along the weapon, its business end toward -x). */
  grip: P3;
  fore: P3 | null;
  muzzle: P3;
}

const WEAPONS: Partial<Record<WeaponId, WeaponArt>> = {
  // pistol grip: the low point at x +0.58; the barrel runs along y 0 out to the blade at x -0.95; grip to muzzle
  // then matches the code-built scythe's (1.15 against 1.11 model units)
  reaper: { url: "assets/models/meshy/reaper_scythe.glb", fit: 0.75, grip: [0.58, -0.17, 0], fore: [-0.3, -0.05, 0], muzzle: [-0.95, -0.03, 0] },
  // handle x +0.6..+0.95, guard and revolver cylinder x +0.3..+0.55, blade from x +0.25 to the tip at -0.95; held
  // one-handed just behind the guard (as the code Sakura), shots leave in front of the cylinder; 1.4 long as before
  sakura: { url: "assets/models/meshy/sakura_katana.glb", fit: 0.74, grip: [0.7, 0, 0], fore: null, muzzle: [0.27, 0, 0] },
  // haft along x (centre y +0.02), the blade hanging under its middle (x -0.5..+0.3), the block with its flared
  // nozzle at the +x end, the knobbed handle butt at -x, where the rockets leave (BAMF69, playtest 2026-11-24): in
  // gun space the butt points forward with the blade on top (the over-the-shoulder hold, aimed); from the hip the
  // view tilts it butt-down at your feet, the blade forward and the block up (viewmodel.ts HOLD.axe, operativePose.ts)
  axe: { url: "assets/models/meshy/rocket_axe.glb", fit: 0.7, orient: "x-blade-down", grip: [0.35, 0.02, 0], fore: [-0.25, 0.02, 0], muzzle: [-0.98, 0.06, 0] },
};

let operative: THREE.Object3D | null = null;
let rocketPreview: THREE.Object3D | null = null;
let reloadRocketRound: THREE.Object3D | null = null;
let axeRocketRound: THREE.Object3D | null = null;
let axeGrenadeRound: THREE.Object3D | null = null;
let grenadePreview: (() => WeaponModel) | null = null;
let shieldPreview: THREE.Object3D | null = null;
let healthPackPreview: THREE.Object3D | null = null;

export function healthPackPreviewArt(): THREE.Object3D | null {
  return healthPackPreview?.clone() ?? null;
}

export function shieldPreviewArt(): THREE.Object3D | null {
  return shieldPreview?.clone() ?? null;
}

export function rocketPreviewArt(): THREE.Object3D | null {
  return rocketPreview?.clone() ?? null;
}

/** The preview round flies at the same on-screen scale as the existing AT-2X. */
export function reloadRocketRoundArt(): THREE.Object3D | null {
  return reloadRocketRound?.clone() ?? null;
}

export function sandboxAxeRoundArt(kind: "rocket" | "grenade"): THREE.Object3D | null {
  return (kind === "rocket" ? axeRocketRound : axeGrenadeRound)?.clone() ?? null;
}

export function grenadePreviewArt(): THREE.Object3D | null {
  const group = grenadePreview?.().group;
  for (const name of ["pin_pivot", "handle_pivot"]) {
    const released = group?.getObjectByName(name);
    if (released) released.visible = false;
  }
  return group ?? null;
}

/** The loaded operative (a glTF scene with the skinned body), or null: keep the code-built figure. */
export function operativeArt(): THREE.Object3D | null {
  return operatorArtEnabled() ? operative : null;
}

/** The turn from Meshy space to gun space (barrel toward -Z, +Y up) for each way a model lies. */
const ORIENT = {
  upright: new THREE.Matrix4(),
  // -x -> -Z (forward), +y stays up: -90 degrees about Y
  "x-": new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)),
  // -x -> -Z (forward), -y (the blade) -> +Y (on top), and z to keep it a rotation
  "x-blade-down": new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0)),
};

/** A Meshy-space point -> gun space (turned as the model lies, then fitted). */
function toGun([x, y, z]: P3, scale: THREE.Vector3, orient: keyof typeof ORIENT): THREE.Vector3 {
  return new THREE.Vector3(x, y, z).multiply(scale).applyMatrix4(ORIENT[orient]);
}

/** A builder for gunModels: a fresh clone (sharing the loaded geometry and materials) in gun space. */
function weaponBuilder(scene: THREE.Object3D, art: WeaponArt): () => WeaponModel {
  return () => {
    const group = new THREE.Group();
    const model = scene.clone();
    const orient = art.orient ?? "x-";
    model.quaternion.setFromRotationMatrix(ORIENT[orient]);
    model.scale.set(art.fit * (art.length ?? 1), art.fit, art.fit);
    group.add(model);
    return {
      group,
      grip: toGun(art.grip, model.scale, orient),
      fore: art.fore ? toGun(art.fore, model.scale, orient) : null,
      muzzle: toGun(art.muzzle, model.scale, orient),
      scale: art.scale ?? HELD_SCALE,
      animation: art.rocketRig ? new RocketAnimation(model) : art.magazineRig ? new MagazineAnimation(model, art.magazineRig)
        : art.sandboxRig && new SandboxWeaponAnimation(model, art.sandboxRig),
    };
  };
}

/** The weapons that have art (the first-person view rebuilds these after loading). */
export const ART_WEAPONS = new Set(Object.keys(WEAPONS) as WeaponId[]);

// Approved runtime copies are shipped by Vite/Pages in every build.
const RUNTIME_WEAPON_ROOT = "assets/models/approved/weapons/";
const STANDARD_WEAPONS = {
  pistol: { url: RUNTIME_WEAPON_ROOT + "glock-17.glb", fit: 0.18, grip: [0.76, -0.23, 0], fore: null, muzzle: [-1, 0.45, 0] },
  sniper: { url: RUNTIME_WEAPON_ROOT + "sniper.glb", fit: 0.69, grip: [0.43, -0.14, 0], fore: [-0.34, -0.02, 0], muzzle: [-1, 0.09, 0] },
  copter: { url: RUNTIME_WEAPON_ROOT + "minigun.glb", fit: 0.71, scale: 0.88, grip: [0.9, 0.18, 0], fore: [0.15, 0.29, 0], muzzle: [-1, -0.07, 0.01] },
  rocket: { url: RUNTIME_WEAPON_ROOT + "at-2x-launcher.glb", fit: 0.55, grip: [0.19, -0.29, 0], fore: [-0.32, -0.29, 0], muzzle: [-0.99, 0.09, 0] },
  grenade: { url: "assets/models/approved/equipment/grenade.glb", orient: "upright", fit: 0.09, grip: [0, -0.12, 0], fore: null, muzzle: [0, 0.06, -1.2] },
} satisfies Partial<Record<WeaponId, WeaponArt>>;

const SANDBOX_GUNS = {
  shotgun: { fit: 0.59, grip: [0.42, -0.065, 0], fore: [-0.44, 0.01, 0], muzzle: [-1, 0.155, 0] },
  sniper: { fit: 0.69, grip: [0.57, -0.17, 0], fore: [-0.27, -0.035, 0], muzzle: [-1, 0.02, 0] },
  reaper: { fit: 0.75 * 1.3, grip: [0.59, -0.19, 0], fore: [-0.22, -0.025, 0], muzzle: [-0.91, 0.03, 0] },
  sakura: { fit: 0.74, length: 1.25, grip: [0.75, -0.025, 0], fore: null, muzzle: [-0.13, 0.105, 0] },
  axe: { orient: "x-blade-down", fit: 0.68 * LARGE_PREVIEW, grip: [0.06, -0.13, 0.04], fore: [-0.50, -0.105, 0.04], muzzle: [-1, -0.095, 0.047] },
  grenade: { orient: "upright", fit: 0.10, grip: [0, -0.22, 0], fore: null, muzzle: [0, 0.06, -1.2] },
} satisfies Record<SandboxWeapon, Omit<WeaponArt, "url">>;

export function isArtPreview(value: string | null): value is "approved" | "shotgun-existing" | "weathered-shotgun" {
  return import.meta.env.DEV && (value === "approved" || value === "shotgun-existing" || value === "weathered-shotgun");
}

function previewShotgun(candidate: string): WeaponArt {
  if (candidate === "shotgun-existing") {
    // Palm above the stock neck, with the fingers curled down around it.
    return { url: RUNTIME_WEAPON_ROOT + candidate + ".glb", fit: 0.58, grip: [0.46, 0.17, 0], fore: [-0.26, 0.075, 0], muzzle: [-1, 0.16, 0] };
  }
  return { url: "assets_src/runtime-preview/weapons/" + candidate + ".glb", fit: 0.58, grip: [0.38, -0.035, 0], fore: [-0.26, 0.075, 0], muzzle: [-1, 0.16, 0] };
}

/** One load per page and setting: the landing page's warm start (warmStart.ts) and every world share it. */
let artLoad: { key: string; done: Promise<void> } | null = null;

/** Loads the art and registers it with gunModels (a failure logs a warning: the code models stay). */
export function loadMeshyArt(progress: (v: number) => void = () => {}, skip = false, preview: string | null = null): Promise<void> {
  enableOperatorArt(!skip);
  const key = `${skip}|${preview ?? ""}`;
  if (artLoad?.key === key) { void artLoad.done.then(() => progress(1)); return artLoad.done; }
  const done = loadArtOnce(progress, skip, preview);
  artLoad = { key, done };
  return done;
}

async function loadArtOnce(progress: (v: number) => void, skip: boolean, preview: string | null): Promise<void> {
  if (skip) {
    Log.info("art", "?noart: code-built models");
    progress(1);
    return;
  }
  const loader = modelLoader();
  const weapons: Partial<Record<WeaponId, WeaponArt>> = { ...WEAPONS, ...STANDARD_WEAPONS, shotgun: previewShotgun("shotgun-existing") };
  const sandbox = import.meta.env.DEV && preview === "weapon-animations";
  const jobs = [() => loadOperative()];
  if (isArtPreview(preview)) weapons.shotgun = previewShotgun(preview === "approved" ? "shotgun-existing" : preview);
  if (import.meta.env.DEV && (preview === "rocket-reload" || preview === "weapon-animations")) {
    weapons.rocket = {
      url: "assets_src/reload-trial/rocket-reload-low.glb", rocketRig: true,
      fit: 0.55 * LARGE_PREVIEW, grip: [-0.36, -0.24, 0], fore: [0.30, -0.26, 0], muzzle: [-0.99, 0.09, 0],
    };
  }
  if (sandbox) {
    weapons.pistol = {
      url: "assets_src/reload-trial/pistol-animation-low.glb", magazineRig: "pistol",
      fit: 0.18, grip: [0.65, -0.31, 0], fore: null, muzzle: [-1, 0.49, 0],
    };
    weapons.copter = {
      url: "assets_src/reload-trial/copter-animation-low.glb", magazineRig: "copter", scale: 0.88,
      fit: 0.71, grip: [0.83, 0.19, 0], fore: [-0.32, 0.30, 0], muzzle: [-1, 0.113, 0.013],
    };
    for (const id of Object.keys(SANDBOX_GUNS) as SandboxWeapon[]) {
      weapons[id] = { ...SANDBOX_GUNS[id], url: `assets_src/reload-trial/${id}-animation-low.glb`, sandboxRig: id };
    }
  }
  jobs.push(async () => {
    try { registerHealthPackPreview((await loader.loadAsync("assets/models/approved/equipment/health-pack.glb")).scene); }
    catch (err) { Log.warn("art", `Health pack model unavailable; procedural kit stays (${String(err)})`); }
  });
  jobs.push(async () => {
    try {
      const shieldWindow = sandbox ? { halfWidth: 0.33, bottom: 0.40, top: 0.66 } : SHIELD_WINDOW;
      const shieldUrl = sandbox ? "assets_src/reload-trial/shield-animation-low.glb" : RUNTIME_WEAPON_ROOT + "ballistic-shield.glb";
      const source = (await loader.loadAsync(shieldUrl)).scene;
      let bounds = new THREE.Box3().setFromObject(source), size = bounds.getSize(new THREE.Vector3());
      if (size.x < size.z) source.rotation.y = Math.PI / 2;
      if (sandbox) source.rotateY(Math.PI); // face the armor outward and the straps toward the support hand
      source.updateMatrixWorld(true);
      bounds = new THREE.Box3().setFromObject(source); size = bounds.getSize(new THREE.Vector3());
      source.position.sub(bounds.getCenter(new THREE.Vector3()));
      const normalized = new THREE.Group(); normalized.add(source); normalized.scale.setScalar(1.7 / size.y);
      openShieldViewport(normalized, shieldWindow);
      registerWeaponArt("shield", () => {
        const group = new THREE.Group(); group.add(normalized.clone());
        return { group, grip: new THREE.Vector3(-0.18, -0.1, 0.18),
          fore: new THREE.Vector3(0.18, -0.1, 0.18), muzzle: new THREE.Vector3(0, 0, -0.2),
          scale: HELD_SCALE * (sandbox ? LARGE_PREVIEW : 1), viewportY: (shieldWindow.bottom + shieldWindow.top) / 2 };
      });
      ART_WEAPONS.add("shield");
    } catch (err) { Log.warn("art", `Shield model unavailable; procedural viewport stays (${String(err)})`); }
  });
  axeGrenadeRound = null;
  if (sandbox) jobs.push(async () => {
    try { axeGrenadeRound = (await loader.loadAsync("assets_src/reload-trial/axe-grenade-animation-low.glb")).scene; }
    catch (err) { Log.warn("art", `Kaboomerax grenade preview unavailable (${String(err)})`); }
  });
  jobs.push(async () => {
    try {
      rocketPreview = (await loader.loadAsync(RUNTIME_WEAPON_ROOT + "at-2x-rocket.glb")).scene;
      rocketPreview.rotation.y = -Math.PI / 2;
      rocketPreview.scale.setScalar(0.8); // playtest 2026-11-29: at 0.5 the exhaust hid it (1.1 m long now)
    } catch (err) {
      Log.warn("art", `AT-2X rocket did not load, the code-built one stays (${String(err)})`);
    }
  });
  if (isArtPreview(preview)) {
    jobs.push(async () => {
      try {
        shieldPreview = (await loader.loadAsync(RUNTIME_WEAPON_ROOT + "ballistic-shield.glb")).scene;
      } catch (err) {
        Log.warn("art", `Ballistic shield preview did not load (${String(err)})`);
      }
    });
    jobs.push(async () => {
      try {
        healthPackPreview = (await loader.loadAsync("assets/models/approved/equipment/health-pack.glb")).scene;
      } catch (err) {
        Log.warn("art", `Health pack preview did not load (${String(err)})`);
      }
    });
  }
  for (const [id, art] of Object.entries(weapons)) jobs.push(() => loadWeapon(loader, id as WeaponId, art));
  let done = 0;
  await Promise.all(jobs.map((job) => job().then(() => progress(++done / jobs.length))));
}

async function loadOperative(): Promise<void> {
  try {
    operative = await loadOperatorArt("navy");
    Log.info("art", "Meshy operative in (bones driven by the code figure's poses)");
  } catch (err) {
    Log.warn("art", `Meshy operative did not load, the code-built figure stays (${String(err)})`);
  }
}

async function loadWeapon(loader: GLTFLoader, id: WeaponId, art: WeaponArt): Promise<void> {
  try {
    const scene = (await loader.loadAsync(art.url)).scene;
    if (art.rocketRig && !RocketAnimation.canBind(scene)) throw new Error("Rocket preview is missing a panel or attachment point");
    if (art.magazineRig && !MagazineAnimation.canBind(scene, art.magazineRig)) throw new Error("Weapon preview is missing a moving part or grip");
    if (art.sandboxRig && !SandboxWeaponAnimation.canBind(scene, art.sandboxRig)) throw new Error("Sandbox weapon is missing a moving part or grip");
    if (id === "rocket") {
      reloadRocketRound = null;
      const mesh = art.rocketRig ? shapeRocketRound(scene) : undefined;
      if (mesh) {
        const round = new THREE.Group();
        round.add(mesh.clone());
        round.quaternion.setFromRotationMatrix(ORIENT["x-"]);
        round.scale.setScalar(1.1 / 0.48);
        reloadRocketRound = round;
      }
    }
    if (id === "axe") {
      axeRocketRound = null;
      const ammo = art.sandboxRig && scene.getObjectByName("axe_rocket_ammo");
      if (ammo) {
        const round = new THREE.Group();
        round.add(ammo.clone());
        round.quaternion.setFromRotationMatrix(ORIENT["x-"]);
        round.scale.setScalar(1.1 / 0.49);
        axeRocketRound = round;
      }
    }
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    // a separate "scope" node (the scythe's) goes where data/yeet/scope-mounts.json puts it; every clone inherits it
    if (applyScopeMount(scene, SCOPE_MOUNTS[id])) Log.info("art", `Scope mount applied for ${id}`);
    const build = weaponBuilder(scene, art);
    registerWeaponArt(id, build);
    if (id === "grenade") grenadePreview = build;
    ART_WEAPONS.add(id);
    Log.info("art", `Meshy model in for ${id}`);
  } catch (err) {
    Log.warn("art", `Meshy ${id} did not load, the code-built one stays (${String(err)})`);
  }
}
