// Presentation-only highlight playback; recorded transforms never feed the live simulation.
import * as THREE from "three";
import { replayFrame, type ReplayClip, type ReplaySound } from "../../net/highlight";
import { makeOperative, type Operative } from "./operative";
import { PIVOT } from "./figures";
import { operativeArt } from "./meshyArt";
import { rayArena, type Arena } from "../../core/yeet/arena";

export function followCamera(camera: THREE.PerspectiveCamera, arena: Arena, target: THREE.Vector3, offset: THREE.Vector3): void {
  const distance = offset.length(), direction = offset.clone().normalize();
  const clear = Math.max(0.2, rayArena(arena, target, direction, distance) - 0.25);
  camera.position.copy(target).addScaledVector(direction, clear); camera.lookAt(target);
}

/**
 * The replay's spectator view (playtest 2026-11-29): it follows the knocked-out player and keeps the shooter in
 * frame, from the side of the line between them, looking at a point nearer the victim. Too far apart: the victim only.
 */
export function spectatorCamera(camera: THREE.PerspectiveCamera, arena: Arena, victim: { x: number; y: number; z: number }, shooter: { x: number; y: number; z: number }): void {
  const v = new THREE.Vector3(victim.x, victim.y + 1, victim.z), s = new THREE.Vector3(shooter.x, shooter.y + 1, shooter.z);
  const sep = Math.hypot(v.x - s.x, v.z - s.z);
  const dir = sep > 0.5 ? new THREE.Vector3(v.x - s.x, 0, v.z - s.z).normalize() : new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  const both = sep <= SPECTATOR.maxSep;
  const look = both ? v.clone().lerp(s, SPECTATOR.towardShooter) : v;
  const dist = both ? Math.min(SPECTATOR.maxDist, SPECTATOR.minDist + sep * SPECTATOR.perMetre) : SPECTATOR.minDist;
  // either side of the line, or high above it: whichever a wall cuts short the least
  const up = new THREE.Vector3(0, dist * 0.35, 0);
  const options = [side.clone(), side.clone().negate()].map((sd) => sd.multiplyScalar(dist).addScaledVector(dir, dist * 0.35).add(up));
  options.push(side.clone().multiplyScalar(dist * 0.4).add(new THREE.Vector3(0, dist, 0)));
  const room = (o: THREE.Vector3) => rayArena(arena, look, o.clone().normalize(), o.length()) / o.length();
  const offset = options.reduce((a, b) => (room(b) > room(a) + 0.05 ? b : a));
  followCamera(camera, arena, look, offset);
}
const SPECTATOR = { maxSep: 45, towardShooter: 0.35, minDist: 7, perMetre: 0.55, maxDist: 24 };

export class MatchReplay {
  readonly root = new THREE.Group();
  private actors: Operative[] = [];
  private clip: ReplayClip | null = null;
  private time = 0;
  private introTime = 0;
  private title: HTMLDivElement | null = null;
  private readonly overlay = document.createElement("div");
  private done: (() => void) | null = null;
  /** The next of clip.sounds to play. */
  private soundAt = 0;
  /** Plays a recorded moment's sound (set by the world: it owns the sound player); `at` is where it happened. */
  onSound: ((s: ReplaySound, at: THREE.Vector3 | null) => void) | null = null;
  constructor(scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera, private readonly arena: Arena) {
    scene.add(this.root); this.root.visible = false;
    this.overlay.style.cssText = "position:fixed;inset:0;z-index:60;pointer-events:none;display:none;color:white;font:bold 20px system-ui;text-align:center";
    document.body.append(this.overlay);
  }
  get playing(): boolean { return !!this.clip; }
  play(clip: ReplayClip, done: () => void): void {
    if (!clip.frames.length) return;
    this.clip = clip; this.done = done; this.time = clip.frames[0].time;
    this.introTime = 0; this.soundAt = 0;
    while (this.actors.length < clip.frames[0].actors.length) {
      const op = makeOperative(["#1e88e5", "#fb8c00", "#e53935", "#43a047"][this.actors.length % 4]);
      const skin = operativeArt(); if (skin) op.useSkin(skin);
      this.root.add(op.root); this.actors.push(op);
    }
    this.root.visible = true; this.overlay.style.display = "block";
    this.actors.forEach((actor, slot) => actor.setOperator(clip.operators?.[slot] ?? (slot === clip.slot ? clip.operator : undefined) ?? "navy"));
    this.overlay.replaceChildren();
    const title = document.createElement("div");
    this.title = title;
    title.className = "bz-plate bz-title"; // looks: shell.css "Blast Zone panels"
    title.style.cssText = "margin:20px auto;padding:12px 20px;max-width:650px";
    title.textContent = `${clip.winner?.name ?? clip.name ?? "Player " + (clip.slot + 1)} · ${clip.winner?.score ?? 0} KOs`;
    const skip = document.createElement("button"); skip.textContent = "Skip replay";
    skip.className = "bz-btn";
    skip.style.cssText = "pointer-events:auto;position:absolute;bottom:25px;left:50%;transform:translateX(-50%)";
    skip.onclick = () => this.stop(); this.overlay.append(title, skip);
  }
  update(dt: number): void {
    const clip = this.clip; if (!clip) return;
    // Slow motion around the actual highest-speed instant, ordinary speed for the lead-in.
    const intro = this.introTime < 2; this.introTime += dt;
    if (!intro) this.time += dt * (Math.abs(this.time - clip.peak) < 0.6 ? 0.45 : 1);
    if (this.title) this.title.textContent = intro ? `${clip.winner?.name ?? clip.name ?? "Player " + (clip.slot + 1)} · ${clip.winner?.score ?? 0} KOs`
      : `Yeet of the match · ${clip.shooterName ? clip.shooterName + " yeeted " : ""}${clip.name ?? "Player " + (clip.slot + 1)} · ${clip.speed.toFixed(1)} yeters per second`;
    const frame = intro ? clip.intro ?? clip.frames.at(-1)! : replayFrame(clip, this.time);
    // the match's sounds, as they happened (the intro orbit stays quiet for the announcer)
    const sounds = clip.sounds ?? [];
    while (!intro && this.soundAt < sounds.length && sounds[this.soundAt].time <= this.time) {
      const s = sounds[this.soundAt++];
      const a = s.at ?? (s.p !== undefined ? frame.actors[s.p] : null);
      this.onSound?.(s, a ? new THREE.Vector3(a.x, a.y, a.z) : null);
    }
    frame.actors.forEach((p, i) => {
      const op = this.actors[i]; op.root.visible = !!p && !p.hidden;
      if (!p) return;
      op.root.position.set(p.x, p.y + PIVOT, p.z); op.root.rotation.set(0, p.yaw + Math.PI, 0);
      op.setPose({ weapon: p.weapon, speed: p.speed, onGround: p.ground, aim: 0, pitch: p.pitch, fling: p.ground ? 0 : 1, tumbling: false, dead: p.dead, kneel: 0 });
      op.update(intro ? 0 : dt, this.camera);
    });
    const target = frame.actors[intro ? clip.winner?.slot ?? clip.slot : clip.slot];
    const shooter = clip.shooter !== undefined ? frame.actors[clip.shooter] : null;
    if (!intro && frame.actors[clip.slot] && shooter) {
      spectatorCamera(this.camera, this.arena, frame.actors[clip.slot]!, shooter);
      this.camera.fov = 70; this.camera.updateProjectionMatrix();
    } else if (target) {
      const orbit = target.yaw + (intro ? this.introTime * 0.7 : 0);
      const backX = Math.sin(orbit) * 9, backZ = Math.cos(orbit) * 9;
      followCamera(this.camera, this.arena, new THREE.Vector3(target.x, target.y + 1, target.z), new THREE.Vector3(backX + 3, 4, backZ));
      this.camera.fov = 70; this.camera.updateProjectionMatrix();
    }
    if (!intro && this.time >= clip.frames.at(-1)!.time + 0.2) this.stop();
  }
  stop(): void {
    this.clip = null; this.root.visible = false; this.overlay.style.display = "none";
    const done = this.done; this.done = null; done?.();
  }
  dispose(): void { this.done = null; this.stop(); this.overlay.remove(); for (const op of this.actors) op.dispose(); }
}
