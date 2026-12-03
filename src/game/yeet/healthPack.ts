import * as THREE from "three";
import type { MaterialBank } from "./materials";

let preview: THREE.Object3D | null = null;
const gripWidths = new WeakMap<THREE.Group, number>();
/** Source art remains development-only until its exact source/license is confirmed. */
export function registerHealthPackPreview(source: THREE.Object3D): void { preview = source; }
/** Wrist target at one side of the case, in world space. The lab and game can use different case meshes. */
export function healthPackGrip(pack: THREE.Group, side: -1 | 1, out: THREE.Vector3): THREE.Vector3 {
  return pack.localToWorld(out.set(side * (gripWidths.get(pack) ?? 0.16), -0.05, 0));
}
export function buildHealthPack(bank: MaterialBank): THREE.Group {
  const group = new THREE.Group();
  if (preview) {
    const art = preview.clone(), bounds = new THREE.Box3().setFromObject(art), center = bounds.getCenter(new THREE.Vector3());
    const fit = 0.3 / Math.max(0.001, bounds.max.y - bounds.min.y);
    art.position.sub(center); const fitGroup = new THREE.Group(); fitGroup.add(art); fitGroup.scale.setScalar(fit); group.add(fitGroup);
    gripWidths.set(group, (bounds.max.x - bounds.min.x) * fit * 0.48);
  } else {
    const part = (w: number, h: number, d: number, color: string, z = 0) => {
      const mesh = new THREE.Mesh(bank.geo(new THREE.BoxGeometry(w, h, d)), bank.plain(color)); mesh.position.z = z; group.add(mesh);
    };
    part(0.36, 0.26, 0.14, "#137c49"); part(0.06, 0.17, 0.015, "#eaffea", 0.078); part(0.18, 0.06, 0.015, "#eaffea", 0.078);
  }
  return group;
}
