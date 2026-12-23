// ---------------------------------------------------------------------------
// motionBench.ts
// Purpose : Entry point of motion-bench.html: knockouts by each cause, hits, landings, stops, tumbles and gun holds
//           in third person, on several operators at once. The real sim plays each scene (a real shot, blast or cut),
//           and the figures are placed and posed by the same code as a match (figureMotion.ts, operativePose.ts).
// Usage   : python tools/dev.py run, open /motion-bench.html?scene=ko-blast. Dev server only.
//           &ops=navy,t-pose-robot,samurai-titan  &weapon=rocket  &aim=1  &side=<rad>  &dist=<m>  &hd
//           &manual stops the clock: window.motionBench.step(dt) draws one frame (tools/record_motion_bench.mjs).
// Notes   : Every operator shows the same player; the attacker is not drawn. ?replay plays the scene back through
//           the replay recorder's frames instead, to compare a kill cam's bodies with the live ones.
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { box } from "../core/yeet/arena";
import { sandboxLevel, type Level } from "../core/yeet/levels";
import { NO_INPUT, YeetSim, type PlayerState, type YeetInput } from "../core/yeet/sim";
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import { bodyFromPlayer, FigureMotion } from "../game/yeet/figureMotion";
import { loadMeshyArt } from "../game/yeet/meshyArt";
import { makeOperative } from "../game/yeet/operative";
import { inputFromPlayer } from "../game/yeet/operativePose";
import { enableOperatorArt, setOperatorDetailOverride } from "../game/yeet/operatorArt";
import { replayPose } from "../game/yeet/matchReplay";
import { captureReplayFrame, replayFrame, replayVelocity, type ReplayFrame } from "../net/highlight";
import type { OperatorId } from "../net/profile";
import { buildRange } from "./stage";

type Act = Partial<YeetInput>;
interface Scene { seconds: number; setup(me: PlayerState, foe: PlayerState, sim: YeetSim): void; act?(t: number, me: PlayerState, foe: PlayerState): { me?: Act; foe?: Act } }

const params = new URLSearchParams(location.search);
const START = 0.5;
const once = (t: number, at = START) => t >= at && t < at + TUNING.step * 1.5;
/** The foe stands `d` metres off at angle `a` round me (0 = in front) and looks at my chest. */
const face = (me: PlayerState, foe: PlayerState, d: number, a = 0) => {
  const y = me.yaw + a;
  foe.pos = { x: me.pos.x - Math.sin(y) * d, y: 0, z: me.pos.z - Math.cos(y) * d };
  foe.yaw = y + Math.PI;
  foe.pitch = -Math.atan2(0.5, d);
};
const arm = (p: PlayerState, w: WeaponId) => { if (!p.owned.includes(w)) p.owned.push(w); p.weapon = w; p.mag[w] = TUNING.weapons[w]?.mag ?? 1; };
const shot = (w: WeaponId, d: number, hp: number, a = 0): Scene => ({
  seconds: 3.4,
  setup: (me, foe) => { arm(foe, w); face(me, foe, d, a); me.hp = hp; },
  act: (t) => ({ foe: { aiming: true, firePressed: once(t) } }),
});
const SCENES: Record<string, Scene> = {
  "ko-bullet": shot("sniper", 7, 5),
  "ko-behind": shot("sniper", 7, 5, Math.PI),
  "ko-shotgun": shot("shotgun", 3, 5),
  "ko-blast": shot("rocket", 6, 5),
  "ko-slash": { seconds: 3.4, setup: (me, foe) => { arm(foe, "reaper"); face(me, foe, 1.6); me.hp = 5; }, act: (t) => ({ foe: { slash: once(t) } }) },
  // not a knockout: the fall on the back that players must tell apart from one
  knockdown: { seconds: 3.4, setup: () => {}, act: (t, me) => { if (once(t)) { me.sniperBackFall = true; me.tumbling = 2.2; me.tumbleAge = 0.01; me.vel = { x: 0, y: 3, z: 5 }; me.onGround = false; } return {}; } },
  // rolls backwards until the wall stops it; the camera stands still so the distance shows
  "ko-roll": { ...shot("pistol", 6, 5), seconds: 5.5 },
  "ko-bonk": { seconds: 3.4, setup: (me) => { me.hp = 3; }, act: (t, me) => { if (once(t)) { me.vel = { x: 0, y: 5, z: -27 }; me.onGround = false; } return {}; } },
  "hit-front": shot("pistol", 6, 100),
  "hit-side": shot("pistol", 6, 100, Math.PI / 2),
  "hit-behind": shot("sniper", 8, 100, Math.PI),
  jump: { seconds: 1.8, setup: () => {}, act: (t) => ({ me: { jump: once(t) } }) },
  "run-jump": { seconds: 2.2, setup: () => {}, act: (t) => ({ me: { moveZ: 1, jump: once(t, 0.9) } }) },
  fall: { seconds: 3, setup: (me) => { me.pos.y = 9; me.onGround = false; } },
  "stop-strafe": { seconds: 3.4, setup: () => {}, act: (t) => ({ me: t < 1 ? { moveZ: 1 } : t < 1.6 ? {} : t < 2.2 ? { moveX: 1 } : t < 2.8 ? { moveX: -1 } : {} }) },
  tumble: { seconds: 3.6, setup: () => {} },
  hold: { seconds: 1, setup: () => {} },
};

const name = params.get("scene") ?? "ko-blast";
const scene = SCENES[name] ?? SCENES["ko-blast"];
const ops = (params.get("ops") ?? "navy,t-pose-robot,samurai-titan").split(",") as OperatorId[];
const menu = document.getElementById("menu")!;
for (const key of Object.keys(SCENES)) {
  const a = document.createElement("a");
  const q = new URLSearchParams(params); q.set("scene", key);
  a.href = `?${q}`; a.textContent = key; a.classList.toggle("on", key === name);
  if (!params.has("manual")) menu.append(a);
}

const view = document.getElementById("view")!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
view.appendChild(renderer.domElement);
const stage = new THREE.Scene();
buildRange(stage, { shadows: false, props: false });
stage.fog = null;
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);

const level = (): Level => {
  const base = sandboxLevel();
  const wall = name === "ko-bonk" ? [box(-20, 0, -7, 20, 8, -6, "wall")] : name === "ko-roll" ? [box(-20, 0, 12, 20, 3, 13, "wall")] : [];
  return { ...base, spawn: { x: 0, y: 0, z: 0 }, spawns: [{ x: 0, y: 0, z: 0 }, { x: 15, y: 0, z: 15 }], spawnYaws: [0, 0],
    arena: { boxes: [box(-60, -1, -60, 60, 0, 60, "floor"), ...wall], dummySpawns: [] } };
};
if (name === "ko-bonk") {
  const m = new THREE.Mesh(new THREE.BoxGeometry(40, 8, 1), new THREE.MeshStandardMaterial({ color: "#39405a" }));
  m.position.set(0, 4, -6.5); stage.add(m);
}

if (name === "ko-roll") {
  const m = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 1), new THREE.MeshStandardMaterial({ color: "#6a4f3a" }));
  m.position.set(0, 1.5, 12.5); stage.add(m);
}

const GAP = 2.4;
const figures = ops.map((op, i) => {
  const o = makeOperative("#3b4a78");
  o.setOperator(op); o.setHp(1);
  stage.add(o.root);
  return { op: o, motion: new FigureMotion(), x: (i - (ops.length - 1) / 2) * GAP };
});

let sim = new YeetSim(TUNING, level(), 2), acc = 0, clock = 0;
const events: string[] = [];
let tape: ReplayFrame[] = [];
const wantWeapon = params.get("weapon") as WeaponId | null;

function restart(): void {
  sim = new YeetSim(TUNING, level(), 2);
  acc = clock = 0; events.length = 0; tape = [];
  const [me, foe] = sim.players;
  me.pos = { x: 0, y: 0, z: 0 }; me.yaw = 0;
  arm(me, wantWeapon ?? "shotgun");
  if (name === "tumble") { me.vel = { x: 0, y: 0, z: -7 }; sim.startTumble([], "hit", me); }
  scene.setup(me, foe, sim);
  for (const f of figures) f.motion.reset();
}

function advance(dt: number): void {
  acc += dt;
  while (acc >= TUNING.step - 1e-9) {
    acc -= TUNING.step;
    const t = sim.time, act = scene.act?.(t, sim.players[0], sim.players[1]) ?? {};
    const aiming = params.get("aim") === "1";
    for (const e of sim.step([{ ...NO_INPUT, aiming, ...act.me }, { ...NO_INPUT, ...act.foe }])) events.push(`${sim.time.toFixed(2)} ${e.type}`);
    tape.push(captureReplayFrame(sim.time, sim.players, [true, true], [{ aiming }, undefined]));
  }
}

const REPLAY_LAG = 0.1;
function draw(dt: number): void {
  const st = sim.players[0], replay = params.has("replay");
  const time = sim.time - REPLAY_LAG, clip = { slot: 0, speed: 0, peak: 0, frames: tape.filter((_f, i) => i % 3 === 0) };
  const frame = replay && clip.frames.length > 2 ? replayFrame(clip, time) : null, rec = frame?.actors[0];
  for (const f of figures) {
    if (frame && rec) {
      const v = replayVelocity(clip, time, 0);
      f.motion.place(f.op.root, rec, rec.yaw, { dead: rec.dead, tumbling: !!rec.tumbling, onGround: rec.ground, tumbleRoll: rec.roll || TUNING.tumble.roll, getUp: !!rec.getUp, lie: rec.lie,
        cause: rec.ko?.cause, koAge: rec.ko?.age, forward: -Math.sin(rec.yaw) * v.x - Math.cos(rec.yaw) * v.z, speed: Math.hypot(v.x, v.z), vy: v.y }, dt);
      f.op.setPose(f.motion.finish(replayPose(rec, time, v, frame.actors)));
    } else {
      f.motion.place(f.op.root, st.pos, st.yaw, bodyFromPlayer(sim.players, 0, sim.time), dt);
      f.op.setPose(f.motion.finish(inputFromPlayer(st, sim.time, params.get("aim") === "1" ? 1 : 0, 0, sim.players, 0)));
    }
    f.op.root.position.x += f.x;
    f.op.update(dt, camera);
  }
  const side = Number(params.get("side") ?? 2.2), dist = Number(params.get("dist") ?? 7);
  const track = name === "ko-roll" ? { x: 0, y: 0, z: 6 } : rec ?? st.pos;
  camera.position.set(track.x + Math.sin(side) * dist, track.y * 0.7 + 1.9, track.z + Math.cos(side) * dist);
  camera.lookAt(track.x, track.y * 0.7 + 0.9, track.z);
  renderer.render(stage, camera);
}

function step(dt: number): void {
  clock += dt;
  if (!params.has("manual") && clock > scene.seconds) restart();
  advance(dt); draw(dt);
}

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);

async function boot(): Promise<void> {
  if (params.has("hd")) setOperatorDetailOverride("hd");
  await loadMeshyArt(() => {}, false, "approved");
  enableOperatorArt(true);
  resize(); restart();
  while (!figures.every((f) => f.op.skinReady())) { draw(1 / 60); await new Promise((r) => setTimeout(r, 50)); }
  await new Promise((r) => setTimeout(r, 400)); // the clip sources
  for (let i = 0; i < 30; i++) draw(1 / 60);
  restart();
  (window as unknown as { motionBench: unknown }).motionBench = { step, events, seconds: scene.seconds, ready: true, figures, sim: () => sim };
  if (params.has("manual")) return;
  let last = performance.now();
  const loop = (now: number) => { step(Math.min(0.05, (now - last) / 1000)); last = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
void boot();

// ---------------------------------------------------------------------------
// End of motionBench.ts
// ---------------------------------------------------------------------------
