import * as THREE from "three";
import { modelLoader } from "../modelLoader";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Log } from "../../core/log";
import type { Box } from "../../core/yeet/arena";
import type { Level } from "../../core/yeet/levels";
import type { Props } from "./props";

const ROOT = "assets_src/approved-art/";
const scenery = (asset: string) => `scenery/${asset}.glb`;

/** Preview art is grounded and fitted to the existing obstacle envelope. */
function fitBox(model: THREE.Object3D, box: Box, lengthwise: boolean): THREE.Group {
  const sy = box.max.y - box.min.y;
  const sx = box.max.x - box.min.x;
  const sz = box.max.z - box.min.z;
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  if (lengthwise && (size.x > size.z) !== (sx > sz)) model.rotation.y += Math.PI / 2;
  return ground(model, (box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2, sy, sx, sz);
}

function ground(model: THREE.Object3D, x: number, y: number, z: number, height: number, width?: number, depth?: number): THREE.Group {
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const origin = new THREE.Group();
  const fitted = new THREE.Group();
  const scale = height / size.y;
  fitted.scale.set(width === undefined ? scale : width / size.x, scale, depth === undefined ? scale : depth / size.z);
  model.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
  fitted.add(model);
  origin.add(fitted);
  origin.position.set(x, y, z);
  return origin;
}

export async function loadLevelArt(level: Level, props: Props, hideBox: (box: Box) => void) {
  const loader = modelLoader();
  const sources = new Map<string, ReturnType<GLTFLoader["loadAsync"]>>();
  const mixers: THREE.AnimationMixer[] = [];
  const jobs: Promise<void>[] = [];
  const barriers: THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshStandardMaterial>[] = [];
  const place = (path: string, attach: (model: THREE.Object3D) => void) => {
    let source = sources.get(path);
    if (!source) {
      source = loader.loadAsync(ROOT + path);
      sources.set(path, source);
    }
    jobs.push(source.then(({ scene, animations }) => {
      const model = scene.clone();
      model.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
      attach(model);
      if (animations.length) {
        const mixer = new THREE.AnimationMixer(model);
        mixer.clipAction(animations[0]).play();
        mixers.push(mixer);
      }
    }).catch((error: unknown) => { Log.warn("art", `Level art unavailable for ${path}: ${String(error)}`); }));
  };

  let car = 0;
  let truck = 0;
  const cars = ["wrecked-car", "charred-car", "rusty-van"];
  level.arena.boxes.forEach((box, index) => {
    let path: string | undefined;
    if (level.id === "industrial") {
      if (box.prop === "truck") path = scenery(truck++ === 0 ? "box-truck" : "burned-out-truck");
      if (box.prop === "drum") path = scenery("fuel-drum");
      if (box.paint === "container") path = scenery("shipping-container-2000");
      const sx = box.max.x - box.min.x;
      const sz = box.max.z - box.min.z;
      if (box.min.y === 0 && box.max.y === 1 && Math.max(sx, sz) === 4 && Math.min(sx, sz) < 0.61) {
        const profile = new THREE.Shape();
        profile.moveTo(-0.3, 0);
        profile.lineTo(0.3, 0);
        profile.lineTo(0.3, 0.18);
        profile.lineTo(0.14, 0.55);
        profile.lineTo(0.09, 1);
        profile.lineTo(-0.09, 1);
        profile.lineTo(-0.14, 0.55);
        profile.lineTo(-0.3, 0.18);
        profile.closePath();
        const geometry = new THREE.ExtrudeGeometry(profile, { depth: 4, bevelEnabled: false });
        geometry.translate(0, 0, -2);
        const barrier = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x9c9992, roughness: 0.95 }));
        barrier.position.set((box.min.x + box.max.x) / 2, 0, (box.min.z + box.max.z) / 2);
        barrier.rotation.y = sx > sz ? Math.PI / 2 : 0;
        barrier.castShadow = barrier.receiveShadow = true;
        props.group.add(barrier);
        barriers.push(barrier);
        hideBox(box);
      }
    } else if (level.id === "junkyard" && box.prop === "car") {
      path = scenery(cars[car++ % cars.length]);
    } else if (level.id === "island" && box.paint === "rock" && box.min.y < 0) {
      path = scenery("sea-stack");
    }
    if (!path) return;
    place(path, (model) => {
      const fitted = fitBox(model, box, box.prop === "truck" || box.prop === "car" || box.paint === "container");
      if (!props.replaceBox(index, fitted)) {
        hideBox(box);
        props.group.add(fitted);
      }
    });
  });

  level.decor?.forEach((decor, index) => {
    const asset = decor.kind === "palm" ? (index % 2 === 0 ? "leaning-palm" : "stylized-palm")
      : decor.kind === "rock" ? "granite-boulder" : decor.kind === "crane" ? "yellow-crane-6000" : null;
    if (!asset) return;
    const height = decor.kind === "palm" ? 6 : decor.kind === "crane" ? 18 : 1.6;
    place(scenery(asset), (model) => {
      const fitted = ground(model, decor.pos.x, decor.pos.y, decor.pos.z, height * (decor.scale ?? 1));
      fitted.rotation.y = decor.yaw ?? 0;
      props.replaceDecor(index, fitted);
    });
  });

  const accent = (path: string, x: number, y: number, z: number, height: number) => {
    place(path, (model) => props.group.add(ground(model, x, y, z, height)));
  };
  if (level.id === "industrial") {
    accent(scenery("forklift-3000"), 28, 0, 14.5, 2.4);
    accent("vinish/industrial/industrial-mixer.glb", -29, 0, 17.5, 2);
    accent("vinish/industrial/belt-conveyor.glb", -21, 0, 17.5, 1.1);
    accent("vinish/industrial/portable-toilet.glb", 28, 0, 18.5, 2.2);
    accent("vinish/industrial/scaffold.glb", -31, 0, -12, 3.2);
  } else if (level.id === "junkyard") {
    accent(scenery("rusty-car-stack"), 21, 0, -21, 3.6);
    accent("vinish/junkyard/oil-drum.glb", -23, 0, 20, 1);
  } else if (level.id === "island") {
    accent("vinish/island/crab.glb", -9, 0, 11, 0.25);
    accent("vinish/island/sea-turtle.glb", -11, 0, 7, 0.35);
  }
  await Promise.all(jobs);
  if (sources.size) Log.info("art", `Scenery preview ready for ${level.id}`);
  return {
    update(dt: number) { for (const mixer of mixers) mixer.update(dt); },
    dispose() {
      for (const barrier of barriers) {
        barrier.geometry.dispose();
        barrier.material.dispose();
      }
      for (const mixer of mixers) mixer.stopAllAction();
      for (const source of sources.values()) void source.then(({ scene }) => {
        const textures = new Set<THREE.Texture>();
        const materials = new Set<THREE.Material>();
        const geometry = new Set<THREE.BufferGeometry>();
        scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          geometry.add(o.geometry);
          for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
            materials.add(material);
            for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
          }
        });
        for (const texture of textures) texture.dispose();
        for (const material of materials) material.dispose();
        for (const mesh of geometry) mesh.dispose();
      }).catch(() => {});
    },
  };
}
