import * as THREE from "three";
import { TUNING } from "../../core/yeet/tuning";
import type { Vec3 } from "../../core/yeet/vec";

const SHARK = { rise: 0.32, hold: 0.12, sink: 0.55, height: 2.2 };

export class SharkView {
  readonly root = new THREE.Group();

  constructor() {
    const grey = new THREE.MeshStandardMaterial({ color: "#6f7d86", roughness: 0.6, metalness: 0.1, flatShading: true });
    const belly = new THREE.MeshStandardMaterial({ color: "#d9dde0", roughness: 0.7, flatShading: true });
    const eyes = new THREE.MeshStandardMaterial({ color: "#111" });
    const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    part(new THREE.SphereGeometry(0.6, 10, 8), grey, 0, 0, 0).scale.set(0.9, 3, 0.9);
    part(new THREE.ConeGeometry(0.25, 0.9, 4), grey, 0, -0.2, -0.7).rotation.x = -Math.PI / 2;
    const tail = part(new THREE.ConeGeometry(0.4, 1, 4), grey, 0, -2.1, 0);
    tail.rotation.x = Math.PI;
    tail.scale.set(1, 1, 0.3);
    part(new THREE.ConeGeometry(0.5, 0.9, 6), belly, 0, 1.4, 0.35).rotation.x = 0.5;
    for (const x of [-0.25, 0.25]) part(new THREE.SphereGeometry(0.07, 6, 4), eyes, x, 1.25, -0.4);
    this.root.visible = false;
  }

  pose(at: Vec3, time: number): void {
    const approach = TUNING.shark.approach;
    const bite = time - approach;
    this.root.visible = time >= 0 && bite < SHARK.rise + SHARK.hold + SHARK.sink;
    if (!this.root.visible) return;
    if (bite < 0) {
      const distance = (1 - time / approach) * 10;
      this.root.position.set(at.x + distance, at.y + 0.05, at.z + distance);
      this.root.rotation.set(Math.PI / 2, Math.PI * 1.25, 0);
      return;
    }
    const rise = bite < SHARK.rise ? bite / SHARK.rise : bite < SHARK.rise + SHARK.hold
      ? 1 : 1 - (bite - SHARK.rise - SHARK.hold) / SHARK.sink;
    const eased = rise * rise * (3 - 2 * rise);
    this.root.position.set(at.x, at.y - 2.5 + eased * (SHARK.height + 2.5), at.z);
    this.root.rotation.set(0, 0, (1 - eased) * 0.5);
  }

  dispose(): void {
    const materials = new Set<THREE.Material>();
    for (const child of this.root.children) {
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      mesh.geometry.dispose();
      materials.add(mesh.material);
    }
    for (const material of materials) material.dispose();
    this.root.removeFromParent();
  }
}
