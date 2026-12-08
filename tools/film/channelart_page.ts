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
  /** The cartoon "just got yeeted" head: faces `look` (radians, in the picture), blown up `big` times. */
  silly?: { look: [number, number, number]; big: number };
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

/** Saucer eyes, flying eyebrows and a screaming mouth, in metres from the head bone of a face looking at +Z.
 *  `front(x, y)` is how far forward the real face is there, so each part sits on the skin. */
function sillyFace(front: (x: number, y: number) => number): THREE.Group {
  const face = new THREE.Group();
  const ball = (rx: number, ry: number, rz: number, mat: THREE.Material, x: number, y: number, z: number, tilt = 0) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
    m.scale.set(rx, ry, rz);
    m.position.set(x, y, z);
    m.rotation.z = tilt;
    face.add(m);
  };
  const ink = new THREE.MeshBasicMaterial({ color: "#14070c" });
  const white = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.25, emissive: "#8a8580" });
  const glint = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const tongue = new THREE.MeshStandardMaterial({ color: "#ff4f8f", roughness: 0.5, emissive: "#5a0f2c" });
  for (const [side, r, pupil] of [[-1, 0.037, 0.0085], [1, 0.032, 0.0065]] as const) { // mismatched: sillier
    const x = side * 0.037, y = 0.118;
    const z = Math.max(front(x, y), front(x * 0.4, y));
    ball(r * 1.13, r * 1.2, 0.012, ink, x, y, z - 0.002);
    ball(r, r * 1.07, 0.022, white, x, y, z);
    ball(pupil, pupil, 0.005, ink, x - side * 0.006, y - side * 0.004, z + 0.023);
    ball(pupil * 0.35, pupil * 0.35, 0.002, glint, x - side * 0.006 + 0.003, y - side * 0.004 + 0.003, z + 0.029);
    const brow = 0.178 + (side < 0 ? 0.008 : 0);
    ball(0.03, 0.0075, 0.012, ink, side * 0.044, brow, front(side * 0.044, brow) + 0.004, side * -0.3);
  }
  const mz = Math.max(front(0, 0.05), front(0, 0.02));
  ball(0.036, 0.043, 0.016, ink, 0, 0.032, mz - 0.006);
  ball(0.025, 0.008, 0.007, white, 0, 0.062, mz + 0.008);
  ball(0.024, 0.017, 0.008, tongue, 0.003, 0.008, mz + 0.007);
  return face;
}

/** Renders one cutout. `muzzle` is the barrel's end in the picture (pixels), when there is a gun. */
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
    if (s.silly) {
      let head: THREE.Object3D | null = null, bind: THREE.Object3D | null = null;
      op.root.traverse((o) => { if ((o as THREE.Bone).isBone && /Head$/.test(o.name)) head ??= o; });
      skin.updateMatrixWorld(true);
      skin.traverse((o) => { if ((o as THREE.Bone).isBone && /Head$/.test(o.name)) bind ??= o; });
      if (!head || !bind) throw new Error(`no head bone on ${s.operator}`);
      const bone = head as THREE.Object3D;
      scene.updateMatrixWorld(true);
      const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(...s.silly.look));
      const want = look.clone().multiply((bind as THREE.Object3D).getWorldQuaternion(new THREE.Quaternion()));
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want));
      bone.updateMatrixWorld(true);
      const skinned: THREE.SkinnedMesh[] = [];
      op.root.traverse((o) => {
        let shown: THREE.Object3D | null = o;
        while (shown && shown.visible) shown = shown.parent;
        if (!shown && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh);
      });
      for (const m of skinned) { m.skeleton.update(); m.computeBoundingSphere(); m.computeBoundingBox(); }
      const at = bone.getWorldPosition(new THREE.Vector3());
      const back = new THREE.Vector3(0, 0, -1).applyQuaternion(look);
      const ray = new THREE.Raycaster();
      const front = (x: number, y: number) => {
        ray.set(new THREE.Vector3(x, y, 0.5).applyQuaternion(look).add(at), back);
        const hit = ray.intersectObjects(skinned, false)[0];
        return hit ? 0.5 - hit.distance : 0.09;
      };
      const face = sillyFace(front);
      face.position.copy(bone.getWorldPosition(new THREE.Vector3()));
      face.quaternion.copy(look);
      scene.add(face);
      scene.updateMatrixWorld(true);
      bone.attach(face);
      bone.scale.multiplyScalar(s.silly.big);
    }
    scene.updateMatrixWorld(true);
    if (s.pose?.weapon) {
      const weapon = s.pose.weapon;
      muzzleLocal = new THREE.Object3D();
      if (!op.muzzleWorld(weapon, muzzleLocal.position)) throw new Error(`no ${weapon} in hand`);
      scene.add(muzzleLocal);
    }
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
