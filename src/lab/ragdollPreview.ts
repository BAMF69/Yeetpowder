// ---------------------------------------------------------------------------
// ragdollPreview.ts
// Purpose : Entry point of ragdoll-preview.html: two real operatives launched side by side with the game's own
//           gravity and tumble roll, the left with ragdoll-lite off, the right with it on, so the flop can be judged
//           and tuned (TUNING.ragdoll) without setting up a match.
// Usage   : python tools/dev.py run, open /ragdoll-preview.html. Dev server only. ?manual stops the clock: then
//           window.ragdollPreview.step(dt) advances and draws one frame (tools/record_ragdoll_preview.mjs uses it
//           for a frame-exact GIF).
// Notes   : The motion is scripted (stand, launch, head-over-heels roll, land, settle), not the sim, because the
//           sim's launches need a shooter and a target lined up; the numbers (TUNING.gravity, TUNING.tumble.roll)
//           are the sim's, and the ragdoll reads only the figure's motion, exactly as in a match.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { makeOperative, type Operative } from "../game/yeet/operative";
import type { PoseInput } from "../game/yeet/operativePose";
import { PIVOT } from "../game/yeet/figures";
import { TUNING } from "../core/yeet/tuning";
import { buildRange } from "./stage";

const LOOP = 3.6; // s
const LAUNCH_AT = 0.5; // s standing first
const LAUNCH = { up: 11, forward: 3 }; // m/s, a Boomstick-sized kick

const view = document.getElementById("view")!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
view.appendChild(renderer.domElement);
const scene = new THREE.Scene();
buildRange(scene, { shadows: true, props: false });
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
camera.position.set(3.5, 2.6, 8.2);
camera.lookAt(0, 2.0, 1.2);

interface Body { op: Operative; x: number; z: number; y: number; vz: number; vy: number; roll: number; landed: number }
const bodies: Body[] = [-2.3, 2.3].map((x, i) => {
  const op = makeOperative("#3b4a78");
  op.setRagdoll(i === 1);
  scene.add(op.root);
  return { op, x, z: 0, y: 0, vz: 0, vy: 0, roll: 0, landed: -1 };
});

let clock = 0;
const base: PoseInput = { weapon: "pistol", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };

function stepBody(b: Body, t: number, dt: number): void {
  if (t < LAUNCH_AT) { b.z = 0; b.y = 0; b.vy = 0; b.vz = 0; b.roll = 0; b.landed = -1; }
  else if (b.landed < 0) {
    if (b.vy === 0 && b.y === 0) { b.vy = LAUNCH.up; b.vz = LAUNCH.forward; }
    b.vy -= TUNING.gravity * dt;
    b.y += b.vy * dt; b.z += b.vz * dt;
    b.roll += TUNING.tumble.roll * dt;
    if (b.y <= 0) { b.y = 0; b.vy = 0; b.vz = 0; b.landed = t; }
  } else {
    // settle: roll on to the nearest upright, then stand
    const target = Math.ceil(b.roll / (2 * Math.PI)) * 2 * Math.PI;
    b.roll += (target - b.roll) * Math.min(1, dt * 9);
  }
  const flying = t >= LAUNCH_AT && b.landed < 0;
  b.op.setPose({ ...base, onGround: !flying, tumbling: flying, fling: flying ? 1 : 0 });
  b.op.root.position.set(b.x, b.y + PIVOT, b.z);
  b.op.root.rotation.set(b.roll, 0, 0);
}

function step(dt: number): void {
  clock += dt;
  const t = clock % LOOP;
  for (const b of bodies) { stepBody(b, t, dt); b.op.update(dt, camera); }
  renderer.render(scene, camera);
}

function resize(): void {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

const manual = new URLSearchParams(location.search).has("manual");
(window as unknown as { ragdollPreview: unknown }).ragdollPreview = { step, ready: true };
if (!manual) {
  let last = performance.now();
  const loop = (now: number) => { step(Math.min(0.05, (now - last) / 1000)); last = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
} else step(1 / 60);

// ---------------------------------------------------------------------------
// End of ragdollPreview.ts
// ---------------------------------------------------------------------------
