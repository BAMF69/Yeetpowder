// ---------------------------------------------------------------------------
// channelart_page.ts
// Purpose : Browser side of the channel art: renders operators and the Boomstick as transparent cutouts from the
//           game's own models, and the title card's pink fire and gunshot as transparent layers.
// Usage   : imported by tools/film/channelart.mjs through its Vite dev server; not part of the build.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { OperatorId } from "../../src/net/profile";
import { loadMeshyArt } from "../../src/game/yeet/meshyArt";
import { loadOperatorArt, setOperatorHdSource } from "../../src/game/yeet/operatorArt";
import { makeOperative } from "../../src/game/yeet/operative";
import { buildWeapon } from "../../src/game/yeet/gunModels";
import { MaterialBank } from "../../src/game/yeet/materials";
import type { PoseInput } from "../../src/game/yeet/operativePose";
import { createFire } from "../../src/shell/titleIntro/fire";
import { CARD, T } from "../../src/shell/titleIntro/timeline";

export interface Shot {
  /** Operator id; omit for the Boomstick. */
  operator?: OperatorId;
  size: [number, number];
  /** Figure (or gun) turn, radians: x tips it, y spins it, z rolls it. */
  rot: [number, number, number];
  pose?: Partial<PoseInput>;
  /** "head" frames head and shoulders; "all" fits the whole thing. */
  frame?: "head" | "all";
  /** Head framing: metres of height in view, and how far above the head bone the middle sits. */
  span?: [number, number];
  /** Multiplies every light: for dark skins. */
  exposure?: number;
  /** Drops the suit-colour tint the game lays over the whole Vanguard model, skin included. */
  untinted?: boolean;
  fov?: number;
  /** Bone turns on top of the pose, radians, by bone name ending ("LeftArm"): for poses the game has no move for. */
  bones?: Record<string, [number, number, number]>;
}

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.NeutralToneMapping;

function lights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a2438, 1.9));
  const key = new THREE.DirectionalLight(0xfff0dc, 2.9);
  key.position.set(-2.5, 3, 4);
  const rim = new THREE.DirectionalLight(0xff2f98, 7);
  rim.position.set(3.5, 1.2, -2.5);
  const rim2 = new THREE.DirectionalLight(0xff7cc4, 2.5);
  rim2.position.set(-4, -1, -2);
  scene.add(key, rim, rim2);
}

export async function ready(): Promise<void> {
  setOperatorHdSource(() => true);
  await loadMeshyArt();
}

/** Renders one cutout. `muzzle` is the barrel's end in the picture (pixels), for the gun only. */
export async function shoot(s: Shot): Promise<{ png: string; muzzle: [number, number] | null }> {
  const [w, h] = s.size;
  renderer.setSize(w, h, false);
  renderer.toneMappingExposure = s.exposure ?? 1;
  const scene = new THREE.Scene();
  lights(scene);
  const camera = new THREE.PerspectiveCamera(s.fov ?? 30, w / h, 0.02, 60);
  const turn = new THREE.Group();
  turn.rotation.set(...s.rot);
  scene.add(turn);
  let muzzleLocal: THREE.Object3D | null = null;
  const focus = new THREE.Box3();

  if (s.operator) {
    const op = makeOperative("#6286d9");
    op.setOperator(s.operator);
    op.setHp(1);
    const skin = (await loadOperatorArt(s.operator, true)) ?? (await loadOperatorArt(s.operator));
    if (!skin) throw new Error(`no art for ${s.operator}`);
    op.useSkin(skin);
    op.setRagdoll(false);
    op.setPose({ weapon: null, speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0, ...s.pose });
    turn.add(op.root);
    camera.position.set(0, 0, 3);
    scene.updateMatrixWorld(true);
    for (let i = 0; i < 90; i++) op.update(1 / 60, camera);
    await new Promise((r) => setTimeout(r, 500)); // update() may swap the skin for its own LOD copy
    for (let i = 0; i < 90; i++) op.update(1 / 60, camera);
    for (const [name, [x, y, z]] of Object.entries(s.bones ?? {})) {
      let found = false;
      op.root.traverse((o) => {
        if ((o as THREE.Bone).isBone && o.name.replace(/^mixamorig\d*:?/, "") === name) {
          o.rotateX(x); o.rotateY(y); o.rotateZ(z);
          found = true;
        }
      });
      if (!found) throw new Error(`no bone ${name} on ${s.operator}`);
    }
    if (s.untinted) {
      op.root.traverse((o) => {
        for (const m of [(o as THREE.Mesh).material].flat() as THREE.MeshStandardMaterial[]) {
          const base = m?.userData.operatorBase as THREE.Color | undefined;
          if (base) m.color.copy(base);
        }
      });
    }
    scene.updateMatrixWorld(true);
    if (s.frame === "head") {
      let head: THREE.Object3D | null = null;
      op.root.traverse((o) => { if ((o as THREE.Bone).isBone && /Head$/.test(o.name)) head ??= o; });
      if (!head) throw new Error(`no head bone on ${s.operator}`);
      const at = (head as THREE.Object3D).getWorldPosition(new THREE.Vector3());
      const [span, lift] = s.span ?? [0.5, 0.07];
      focus.setFromCenterAndSize(at.add(new THREE.Vector3(0, lift, 0)), new THREE.Vector3(span, span, 0.1));
    }
  } else {
    const m = buildWeapon("shotgun", new MaterialBank().gunKit("shotgun"));
    const centre = new THREE.Box3().setFromObject(m.group).getCenter(new THREE.Vector3());
    m.group.position.sub(centre);
    muzzleLocal = new THREE.Object3D();
    muzzleLocal.position.copy(m.muzzle);
    m.group.add(muzzleLocal);
    turn.add(m.group);
    scene.updateMatrixWorld(true);
  }

  // a skinned mesh's plain bounds are its bind pose: measure the posed vertices
  if (focus.isEmpty()) {
    turn.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      let shown: THREE.Object3D | null = mesh;
      while (shown && shown.visible) shown = shown.parent;
      if (shown) return;
      const p = mesh.geometry.getAttribute("position");
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i += 3) {
        mesh.getVertexPosition(i, v);
        focus.expandByPoint(v.applyMatrix4(mesh.matrixWorld));
      }
    });
  }
  const centre = focus.getCenter(new THREE.Vector3());
  const size = focus.getSize(new THREE.Vector3());
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = Math.max(size.y / 2 / tan, size.x / 2 / (tan * camera.aspect)) * 1.12 + size.z / 2;
  camera.position.set(centre.x, centre.y, centre.z + dist);
  camera.lookAt(centre);
  camera.updateMatrixWorld(true);
  renderer.render(scene, camera);
  let muzzle: [number, number] | null = null;
  if (muzzleLocal) {
    const p = muzzleLocal.getWorldPosition(new THREE.Vector3()).project(camera);
    muzzle = [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h];
  }
  return { png: renderer.domElement.toDataURL("image/png"), muzzle };
}

/** The title card's fireball `t` seconds after the boom, or its gunshot `t` seconds after the shot, on nothing. */
export function flame(kind: "boom" | "shot", t: number, scale = 2): string {
  const fire = createFire();
  const c = document.createElement("canvas");
  c.width = CARD.w * scale;
  c.height = CARD.h * scale;
  const g = c.getContext("2d")!;
  g.scale(scale, scale);
  if (kind === "boom") {
    g.ellipse = () => {}; // no shockwave ring in a layer
    fire.draw(g, T.boom + t, true);
    fire.draw(g, T.boom + t, false);
    fire.embers(g, T.boom + t);
  } else {
    g.fillRect = () => {}; // the gunshot washes the whole card pink; a layer wants only the burst
    fire.muzzle(g, T.shot + t, CARD.w / 2, CARD.h / 2);
  }
  return c.toDataURL("image/png");
}
