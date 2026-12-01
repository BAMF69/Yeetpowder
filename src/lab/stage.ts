// ---------------------------------------------------------------------------
// stage.ts
// Purpose : Animation Lab: the place the animations play in. A plain firing range (floor with a metre grid,
//           crates, target posts down range at +Z, where every actor faces) and the lights. Kept simple so the
//           character reads, but with enough around it to judge first-person framing and scale.
// Usage   : const lights = buildRange(scene, { shadows: true })
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import * as THREE from "three";

export const STAGE_COLORS = { sky: "#1b2030", floor: "#3a3f4a", grid: "#596070", gridMajor: "#7f8798", crate: "#8a6a44", target: "#e85d9b", post: "#2a2d34" };

export function buildRange(scene: THREE.Scene, opts: { shadows: boolean; props?: boolean }): void {
  scene.background = new THREE.Color(STAGE_COLORS.sky);
  scene.fog = new THREE.Fog(STAGE_COLORS.sky, 18, 60);
  scene.add(new THREE.HemisphereLight(0xd5e6ff, 0x30303c, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.set(3, 6, 4);
  if (opts.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    c.left = c.bottom = -4; c.right = c.top = 4; c.near = 0.5; c.far = 20;
    sun.shadow.bias = -0.0005;
  }
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffd9b0, 0.8);
  fill.position.set(-4, 3, -2);
  scene.add(fill);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: STAGE_COLORS.floor, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(40, 40, STAGE_COLORS.gridMajor, STAGE_COLORS.grid);
  grid.position.y = 0.002;
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.45;
  scene.add(grid);
  if (opts.props === false) return;

  const crateMat = new THREE.MeshStandardMaterial({ color: STAGE_COLORS.crate, roughness: 0.8 });
  const crate = (x: number, z: number, s: number, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
    m.position.set(x, s / 2, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m);
  };
  crate(2.6, 4, 1, 0.3); crate(2.9, 5.1, 0.8, -0.2); crate(-3.2, 6, 1.2, 0.5); crate(-2.4, 2.2, 0.6, 0.1);
  const postMat = new THREE.MeshStandardMaterial({ color: STAGE_COLORS.post });
  const targetMat = new THREE.MeshStandardMaterial({ color: STAGE_COLORS.target, roughness: 0.6 });
  for (const [x, z] of [[-1.5, 10], [0.4, 13], [2.2, 9]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), postMat);
    post.position.set(x, 0.6, z); post.castShadow = true; scene.add(post);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.04, 20), targetMat);
    disc.rotation.x = Math.PI / 2; disc.position.set(x, 1.45, z); disc.castShadow = true; scene.add(disc);
  }
  // a wall far behind, so first person has something to frame against
  const wall = new THREE.Mesh(new THREE.BoxGeometry(30, 4, 0.4), new THREE.MeshStandardMaterial({ color: "#2b303c" }));
  wall.position.set(0, 2, 18); wall.receiveShadow = true; scene.add(wall);
}
