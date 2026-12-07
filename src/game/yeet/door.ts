// ---------------------------------------------------------------------------
// door.ts
// Purpose : A breakable doorway leaf, drawn: planked steel with a frame and cross brace. Whole, it is the door; broken,
//           the very pieces it was made of fly off the way it was hit, bounce and lie on the floor, and a few jagged
//           bits stay in the frame.
// Usage   : const door = makeDoor(box, kit); group.add(door.root)    (props.ts)
//           door.shatter(push)  on the break;  door.setBroken(sim says so);  door.update(dt) each frame
// Notes   : Cosmetic only (the sim's box is hazards.ts). The scatter is seeded by the leaf's position, so the same
//           break looks the same from every camera and on a replay. Pieces are removed after DEBRIS.life.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { Box } from "../../core/yeet/arena";

const DEBRIS = { gravity: 18, bounce: 0.3, friction: 0.6, life: 14, shrink: 1.5, spread: 3.5, lift: 4, spin: 7 };
const PLANKS = ["#3f6d64", "#47776d", "#396359"];

/** props.ts's shared makers, so materials and geometry are cached and freed with the rest of the level. */
export interface DoorKit {
  mat(colour: string, rough?: number, metal?: number): THREE.Material;
  part(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number): THREE.Mesh;
}

interface Piece { mesh: THREE.Object3D; vel: THREE.Vector3; spin: THREE.Vector3; rest: number }

export interface Door {
  root: THREE.Group;
  /** Throws the pieces the way `push` points (m/s). */
  shatter(push: { x: number; y: number; z: number }): void;
  setBroken(broken: boolean): void;
  update(dt: number): void;
}

export function makeDoor(b: Box, kit: DoorKit): Door {
  const root = new THREE.Group();
  const whole = new THREE.Group();
  const stubs = new THREE.Group();
  const loose = new THREE.Group();
  const thinX = b.max.x - b.min.x < b.max.z - b.min.z;
  const w = thinX ? b.max.z - b.min.z : b.max.x - b.min.x;
  const h = b.max.y - b.min.y;
  const t = (thinX ? b.max.x - b.min.x : b.max.z - b.min.z) * 0.7;
  // built along local x (across the doorway), then turned onto the box
  root.position.set((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2);
  if (thinX) root.rotation.y = Math.PI / 2;
  root.add(whole, stubs, loose);

  const block = (parent: THREE.Object3D, sx: number, sy: number, sz: number, colour: string, x: number, y: number, metal = 0.35) =>
    kit.part(parent, new THREE.BoxGeometry(sx, sy, sz), kit.mat(colour, 0.65, metal), x, y, 0);
  const cols = 4, rows = 6, cw = w / cols, rh = h / rows;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    block(whole, cw - 0.04, rh - 0.03, t, PLANKS[(c + r * 2) % PLANKS.length], -w / 2 + cw * (c + 0.5), rh * (r + 0.5));
  }
  // the frame, a hazard rail at hand height and a cross brace, each in short lengths so they break apart too
  const steel = "#28413d";
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + (w / 4) * (i + 0.5);
    block(whole, w / 4, 0.22, t + 0.08, steel, x, 0.11);
    block(whole, w / 4, 0.22, t + 0.08, steel, x, h - 0.11);
    block(whole, w / 4 - 0.06, 0.2, t + 0.1, i % 2 ? "#2a2522" : "#d9a021", x, rh * 1.5, 0.2);
  }
  for (let i = 0; i < 6; i++) {
    const y = (h / 6) * (i + 0.5);
    block(whole, 0.18, h / 6, t + 0.08, steel, -w / 2 + 0.09, y);
    block(whole, 0.18, h / 6, t + 0.08, steel, w / 2 - 0.09, y);
  }
  const diagonal = Math.hypot(w, h * 0.62), angle = Math.atan2(h * 0.62, w);
  for (const dir of [1, -1]) for (let i = 0; i < 5; i++) {
    const k = (i + 0.5) / 5 - 0.5;
    const brace = block(whole, diagonal / 5, 0.16, t + 0.06, steel, k * w, h * 0.62 + dir * k * h * 0.62);
    brace.rotation.z = dir * angle;
  }
  // what stays behind: torn slabs hanging from the top and clinging to the jambs
  for (const [x, y, sx, sy, turn] of [[-0.42, 0.96, 0.7, 0.5, -0.2], [-0.1, 0.98, 0.5, 0.3, 0.35], [0.38, 0.95, 0.9, 0.55, 0.25],
    [-0.47, 0.55, 0.3, 0.8, 0.15], [-0.47, 0.04, 0.35, 0.5, -0.1], [0.47, 0.3, 0.25, 0.9, -0.15]] as const) {
    block(stubs, sx, sy, t * 0.9, PLANKS[1], x * w, y * h).rotation.z = turn;
  }
  stubs.visible = false;

  let seed = Math.round(Math.abs(root.position.x * 31 + root.position.z * 977)) + 7;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  let pieces: Piece[] = [];
  let age = 0;
  const local = new THREE.Vector3();
  const turn = new THREE.Quaternion();

  return {
    root,
    shatter(push) {
      loose.clear();
      age = 0;
      // the push in the leaf's own frame
      local.set(push.x, 0, push.z).applyQuaternion(turn.copy(root.quaternion).invert());
      const speed = Math.min(20, Math.max(6, local.length()));
      local.normalize();
      pieces = whole.children.map((source) => {
        const mesh = source.clone();
        loose.add(mesh);
        const vel = local.clone().multiplyScalar(speed * (0.2 + rand() * 0.55)); // slower than whoever went through, so they come out ahead
        vel.x += (rand() - 0.5) * DEBRIS.spread * 2 + (mesh.position.x / w) * DEBRIS.spread * 2; // outwards, opening a gap
        vel.y = rand() * DEBRIS.lift + (mesh.position.y / h) * 2 - 0.5;
        const spin = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(DEBRIS.spin * 2);
        const box = (mesh as THREE.Mesh).geometry;
        box.computeBoundingBox();
        return { mesh, vel, spin, rest: (box.boundingBox!.max.z - box.boundingBox!.min.z) / 2 };
      });
    },
    setBroken(broken) {
      whole.visible = !broken;
      stubs.visible = broken;
      if (!broken) { loose.clear(); pieces = []; }
    },
    update(dt) {
      if (!pieces.length || dt <= 0) return;
      age += dt;
      if (age > DEBRIS.life) { loose.clear(); pieces = []; return; }
      const fade = Math.min(1, (DEBRIS.life - age) / DEBRIS.shrink);
      for (const p of pieces) {
        if (fade < 1) p.mesh.scale.setScalar(fade);
        p.vel.y -= DEBRIS.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += p.spin.x * dt;
        p.mesh.rotation.y += p.spin.y * dt;
        p.mesh.rotation.z += p.spin.z * dt;
        if (p.mesh.position.y > p.rest || p.vel.y > 0) continue;
        p.mesh.position.y = p.rest;
        p.vel.y = -p.vel.y * DEBRIS.bounce;
        p.vel.x *= DEBRIS.friction;
        p.vel.z *= DEBRIS.friction;
        p.spin.multiplyScalar(DEBRIS.friction);
        if (p.vel.y < 1) { // lie flat
          p.vel.y = 0;
          p.mesh.rotation.x += (Math.PI / 2 - p.mesh.rotation.x) * Math.min(1, dt * 8);
          p.mesh.rotation.y *= Math.max(0, 1 - dt * 8);
        }
      }
    },
  };
}

// ---------------------------------------------------------------------------
// End of door.ts
// ---------------------------------------------------------------------------
