// Presentation-only highlight playback; recorded transforms never feed the live simulation.
import { blownBack, flingAmount, moveAngle, slashProgress, type PoseInput } from "./operativePose";
import { blendGrip, THIRD_PERSON_GRIPS } from "./thirdPersonGrips";
import { FIRST_PERSON_GRIPS } from "./firstPersonGrips";
import { hasWeaponArt } from "./gunModels";
import type { ReplayActor } from "../../net/highlight";
import * as THREE from "three";
import { HIGHLIGHT, KILLCAM, replayFrame, replayVelocity, type ReplayClip, type ReplaySound, type ReplayFrame } from "../../net/highlight";
import { makeOperative, type Operative } from "./operative";
import { TUNING } from "../../core/yeet/tuning";
import { yotmCue } from "../../core/announcerCues";

/** Seconds between Rex's reactions to what a replay shows (was 0.65: he talked over the whole Yeet of the Match, BAMF69 2026-12-13). */
const REPLAY_CUE_GAP = 4;
/**
 * s after "Yeet of the match!" before Rex's quip about the shot (orbit, launch...): he must not call it before the KO
 * is on screen (BAMF69, 2026-12-17). With a shooter's view the KO lands YOTM_POV_KO s in; without one it comes sooner.
 */
const YOTM_POV_KO = 5;
const YOTM_QUIP_DELAY = { pov: YOTM_POV_KO + 0.5, noPov: 3.5 };
import { BODY_MOTION, pushFrom } from "../../core/yeet/bodyMotion";
import { FigureMotion } from "./figureMotion";
import { fovForAspect } from "../../core/yeet/view";
import { Viewmodel } from "./viewmodel";
import { SharkView } from "./sharkView";
import { replayReaction } from "./replaySounds";
import { operativeArt } from "./meshyArt";
import { rayArena, type Arena } from "../../core/yeet/arena";
import { shell } from "../../shell/app";

const WINNER_SECONDS = 5;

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

/** Flip turns as live play draws them (YeetWorld FLIP_AXIS): pitch for back/front flips, roll for a cartwheel. */
const FLIP_AXIS = { backflip: [1, 0], frontflip: [-1, 0], cartwheel: [0, 1] } as const;
const X_AXIS = new THREE.Vector3(1, 0, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * How far through its last flip a recorded figure is at `time`: k (0..1), the turn so far (radians, eased as live)
 * and the flip's axes, or null when it is not flipping (or reduce motion is on).
 */
export function replayFlip(p: ReplayActor, time: number, reduceMotion = false): { k: number; turn: number; pitch: number; roll: number } | null {
  if (!p.flip || reduceMotion) return null;
  const k = (time - p.flip.at) / TUNING.reaper.flipTime;
  if (!(k >= 0 && k < 1)) return null;
  const [pitch, r] = FLIP_AXIS[p.flip.kind];
  return { k, turn: Math.PI * 2 * (k * k * (3 - 2 * k)), pitch, roll: r * (p.flip.side || 1) };
}

/**
 * A recorded figure as the pose input live play builds (aim, stance, slash, hook, healing, tumbling, flip). With its
 * velocity (and the frame's figures, for who hit it) it also runs, jumps, lands, flinches and gets up as it did live.
 */
export function replayPose(p: ReplayActor, time: number, vel?: { x: number; y: number; z: number }, actors: readonly (ReplayActor | null)[] = []): PoseInput {
  const from = p.hit && actors[p.hit.by];
  return { flip: replayFlip(p, time)?.k ?? 0, weapon: p.weapon, speed: vel ? Math.hypot(vel.x, vel.z) : p.speed, onGround: p.ground, aim: p.aiming ? 1 : 0, pitch: p.pitch,
    fling: flingAmount(p.weapon, time - (p.shotAt ?? -99)),
    ...(vel ? { vy: vel.y, blown: blownBack(vel.x, vel.z, p.yaw), moveAngle: moveAngle(vel.x, vel.z, p.yaw) } : {}),
    getUp: p.getUp, ko: p.ko,
    hit: p.hit && from ? pushFrom(p.hit.at, { pos: p, yaw: p.yaw }, from, (p.hit.weapon && BODY_MOTION.flinch.weapon[p.hit.weapon]) ?? BODY_MOTION.flinch.other) : undefined,
    tumbling: !!p.tumbling, dead: p.dead, kneel: 0, stance: p.weapon === "sakura" && !!p.stance,
    slash: p.slashAt === undefined ? 0 : slashProgress(p.weapon, time - p.slashAt),
    hook: p.weapon === "reaper" && !!p.hook, healing: !!p.healing };
}

export class MatchReplay {
  readonly root = new THREE.Group();
  private actors: Operative[] = [];
  private clip: ReplayClip | null = null;
  private readonly motions: FigureMotion[] = [];
  /** The clip time last drawn: bodies move by the clip's clock, so slow motion slows them too. */
  private drawnAt = -Infinity;
  private time = 0;
  private introTime = 0;
  private highlightPov = 0;
  private povSlot = -1;
  private killcamElapsed: number | null = null;
  private killGun: Viewmodel | null = null;
  private recordedShot = -Infinity;
  private shark: SharkView | undefined;
  private readonly prevPosition = new THREE.Vector3();
  private readonly prevRotation = new THREE.Quaternion();
  private readonly flipQ = new THREE.Quaternion();
  private cameraPrimed = false;
  private voice: SpeechSynthesisUtterance | null = null;
  private title: HTMLDivElement | null = null;
  private readonly overlay = document.createElement("div");
  private done: (() => void) | null = null;
  /** The next of clip.sounds to play. */
  private soundAt = 0;
  private soundTime = -Infinity;
  private replayCueAt = -Infinity;
  /** Rex's quip, waiting for YOTM_QUIP_DELAY after the title call. */
  private quip: { cue: string; at: number } | null = null;
  private playbackTime = 0;
  private readonly stamps = document.createElement("div");
  /** Plays a recorded moment's sound (set by the world: it owns the sound player); `at` is where it happened. */
  onCue: ((id: string) => boolean) | null = null;
  onSound: ((s: ReplaySound, at: THREE.Vector3 | null) => void) | null = null;
  constructor(scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera, private readonly arena: Arena, region?: HTMLElement) {
    scene.add(this.root); this.root.visible = false;
    this.overlay.style.cssText = "position:fixed;inset:0;z-index:60;pointer-events:none;display:none;color:white;font:bold 20px system-ui;text-align:center";
    if (region) this.overlay.style.position = "absolute";
    (region ?? document.body).append(this.overlay);
  }
  showForRender(show: boolean): void { this.root.visible = show && this.playing; if (this.killGun) this.killGun.root.visible = show && this.playing && this.povSlot >= 0; }
  get playing(): boolean { return !!this.clip; }
  get killcam(): boolean { return this.killcamElapsed !== null; }

  playKillcam(clip: ReplayClip, done: () => void): void {
    if (!clip.frames.length) return;
    this.prepare(clip, clip.frames[0], done);
    this.killcamElapsed = 0;
    this.recordedShot = clip.frames[0].actors[clip.shooter ?? clip.slot]?.shotAt ?? -Infinity;
    if (!this.killGun) {
      this.killGun = new Viewmodel();
      this.camera.add(this.killGun.root);
    }
    this.killGun.setOperator(clip.operators?.[clip.shooter ?? clip.slot] ?? "navy");
    this.killGun.root.visible = true;
    const title = document.createElement("div");
    title.className = "bz-plate bz-title";
    title.style.cssText = "margin:18px auto;padding:8px;width:fit-content";
    title.textContent = clip.shooterName ? `Kill cam · ${clip.shooterName}` : "Kill cam";
    const sides = document.createElement("div");
    sides.className = "killcam-sides";
    sides.setAttribute("aria-hidden", "true");
    // playtest 2026-12-08: a way out of the kill cam. Click or tap here; Space or the pad's A also skip (the worlds
    // route the jump press to stop(), as the cursor is locked in play)
    const skip = document.createElement("button");
    skip.textContent = "Skip kill cam · Space / A";
    skip.className = "bz-btn killcam-skip";
    skip.style.cssText = "pointer-events:auto;font:inherit;padding:10px;position:absolute;bottom:25px;left:50%;transform:translateX(-50%)";
    skip.onclick = (e) => { e.stopPropagation(); this.stop(); };
    this.overlay.append(sides, title, skip);
  }
  showResult(frame: ReplayFrame, name: string, winners: readonly number[], done: () => void, localSlot?: number, operators?: ReplayClip["operators"]): void {
    const slot = winners[0] ?? Math.max(0, frame.actors.findIndex(Boolean));
    this.play({ slot, speed: 0, peak: frame.time, frames: [], intro: frame, name, operators }, done, winners, localSlot);
  }

  play(clip: ReplayClip, done: () => void, winners?: readonly number[], localSlot?: number): void {
    const firstFrame = clip.intro ?? clip.frames[0];
    if (!firstFrame) return;
    this.prepare(clip, firstFrame, done);
    const flames = document.createElement("div");
    flames.className = shell.settings.access.reduce_motion ? "yeet-result-flames still" : "yeet-result-flames";
    flames.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 4; i++) flames.append(document.createElement("div"));
    const title = document.createElement("div");
    this.title = title;
    title.style.cssText = "margin:20px auto;padding:12px;background:#141822dd;border:2px solid #ffd84a;border-radius:12px;max-width:650px";
    const winnerName = clip.winner?.name ?? clip.name ?? "Player " + (clip.slot + 1);
    const draw = winners !== undefined && winners.length !== 1;
    title.textContent = draw ? "DRAW" : `${winnerName} WINS`;
    title.className = shell.settings.access.reduce_motion ? "bz-plate bz-title yeet-winner-stamp still" : "bz-plate bz-title yeet-winner-stamp";
    const winnerSlot = winners?.[0] ?? clip.winner?.slot ?? clip.slot;
    const won = winnerSlot === localSlot;
    const cue = draw ? "draw" : localSlot === undefined ? `player_wins_${winnerSlot + 1}` : won ? "you_win" : "you_lose";
    if (!this.onCue?.(cue)) this.announce(draw ? "It's a draw!" : localSlot === undefined ? `${winnerName} wins!` : won ? "You won!" : "You lost!");
    const skip = document.createElement("button"); skip.textContent = clip.frames.length ? "Skip replay" : "Continue";
    skip.style.cssText = "pointer-events:auto;font:inherit;padding:10px;position:absolute;bottom:25px;left:50%;transform:translateX(-50%)";
    skip.className = "bz-btn";
    skip.onclick = () => this.stop(); this.overlay.append(flames, title, skip);
  }

  private prepare(clip: ReplayClip, firstFrame: ReplayFrame, done: () => void): void {
    this.clip = clip; this.done = done; this.time = clip.frames[0]?.time ?? firstFrame.time;
    this.killcamElapsed = null; this.highlightPov = 0; this.povSlot = -1; this.cameraPrimed = false; this.title = null;
    this.drawnAt = -Infinity;
    this.introTime = 0; this.soundAt = 0; this.soundTime = -Infinity; this.replayCueAt = -Infinity; this.playbackTime = 0;
    while (this.actors.length < firstFrame.actors.length) {
      const op = makeOperative(["#1e88e5", "#fb8c00", "#e53935", "#43a047"][this.actors.length % 4]);
      const skin = operativeArt(); if (skin) op.useSkin(skin);
      this.root.add(op.root); this.actors.push(op); this.motions.push(new FigureMotion());
    }
    this.root.visible = true; this.overlay.style.display = "block";
    this.overlay.dataset.padMenu = "replay";
    this.actors.forEach((actor, slot) => actor.setOperator(clip.operators?.[slot] ?? (slot === clip.slot ? clip.operator : undefined) ?? "navy"));
    this.stamps.className = shell.settings.access.reduce_motion ? "replay-stamps still" : "replay-stamps";
    this.stamps.replaceChildren();
    this.overlay.replaceChildren(this.stamps);
  }
  update(dt: number): void {
    const clip = this.clip; if (!clip) return;
    this.playbackTime += dt;
    if (this.killcamElapsed !== null) {
      this.killcamElapsed += dt;
      const end = clip.frames.at(-1)!.time, start = clip.frames[0].time;
      const killAt = clip.killAt ?? end;
      const begin = killAt - KILLCAM.before;
      const time = begin + this.killcamElapsed;
      const frame = replayFrame(clip, Math.max(start, Math.min(end, time)));
      this.playSounds(clip, frame, time - dt, time);
      if (clip.camera === "victim" || clip.camera === "environment") this.drawKillcamScene(clip, frame, time, dt);
      else this.drawPov(clip, frame, clip.shooter ?? clip.slot, dt);
      if (this.killcamElapsed >= KILLCAM.before + KILLCAM.after) this.stop();
      return;
    }
    // Slow motion around the actual highest-speed instant, ordinary speed for the lead-in.
    const wasIntro = this.introTime < WINNER_SECONDS;
    this.introTime += dt;
    const intro = this.introTime < WINNER_SECONDS;
    if (wasIntro && !intro) {
      if (clip.frames.length === 0) { this.stop(); return; }
      this.overlay.querySelector(".yeet-result-flames")?.remove();
      const quipDelay = clip.killAt !== undefined && clip.shooter !== undefined && clip.shooter !== clip.slot ? YOTM_QUIP_DELAY.pov : YOTM_QUIP_DELAY.noPov;
      if (!this.onCue?.("yotm")) this.announce("Yeet of the match!");
      else this.quip = { cue: yotmCue({ how: clip.how, speed: clip.speed,
        height: Math.max(0, ...clip.frames.map((f) => f.actors[clip.slot]?.y ?? 0)) }), at: this.playbackTime + quipDelay };
      this.replayCueAt = this.playbackTime + quipDelay + 2 * REPLAY_CUE_GAP; // "Yeet of the match!" and its call get the floor
    }
    if (this.quip && this.playbackTime >= this.quip.at) {
      this.onCue?.(this.quip.cue);
      this.quip = null;
      if (this.title) {
        this.title.className = "bz-plate bz-title";
        this.title.textContent = `Yeet of the match · ${clip.shooterName ? clip.shooterName + " yeeted " : ""}${clip.name ?? "Player " + (clip.slot + 1)} · ${clip.speed.toFixed(1)} yeters per second`;
      }
    }
    if (!intro && clip.killAt !== undefined && clip.shooter !== undefined && clip.shooter !== clip.slot && this.highlightPov < 9) {
      const elapsed = this.highlightPov;
      this.highlightPov += dt;
      const slot = elapsed < 5 ? clip.shooter : clip.slot;
      const time = clip.killAt + (elapsed < 5 ? elapsed - 5 : elapsed - 7);
      const frame = replayFrame(clip, time);
      this.playSounds(clip, frame, time - dt, time);
      this.drawPov(clip, frame, slot, dt);
      if (this.title) this.title.textContent = slot === clip.shooter ? "Yeet of the match · Kill cam" : "Yeet of the match · Victim cam";
      this.cameraPrimed = false;
      this.time = Math.max(clip.frames[0].time, clip.peak - HIGHLIGHT.before);
      return;
    }
    if (!intro && this.povSlot >= 0) {
      if (this.killGun) this.killGun.root.visible = false;
      this.povSlot = -1;
      if (this.title) this.title.textContent = `Yeet of the match · ${clip.name ?? "Player " + (clip.slot + 1)} · ${clip.speed.toFixed(1)} y/s`;
      this.soundTime = -Infinity;
    }
    const previousTime = this.time;
    if (!intro) this.time += dt * (Math.abs(this.time - clip.peak) < 0.6 ? 0.45 : 1);
    const frame = intro ? clip.intro ?? clip.frames.at(-1)! : replayFrame(clip, this.time);
    if (!intro) this.playSounds(clip, frame, previousTime, this.time);
    this.drawActors(frame, clip, intro, dt);
    this.prevPosition.copy(this.camera.position);
    this.prevRotation.copy(this.camera.quaternion);
    const target = frame.actors[intro ? clip.winner?.slot ?? clip.slot : clip.slot];
    const shooter = clip.shooter !== undefined ? frame.actors[clip.shooter] : null;
    if (!intro && frame.actors[clip.slot] && shooter) spectatorCamera(this.camera, this.arena, frame.actors[clip.slot]!, shooter);
    else if (target) {
      const orbit = target.yaw + (intro ? Math.PI - 0.35 : 0);
      followCamera(this.camera, this.arena, new THREE.Vector3(target.x, target.y + 1, target.z),
        new THREE.Vector3(Math.sin(orbit) * 9 + 3, 4, Math.cos(orbit) * 9));
    }
    if (this.cameraPrimed) {
      const follow = 1 - Math.exp(-5 * dt);
      this.camera.position.lerp(this.prevPosition, 1 - follow);
      this.camera.quaternion.slerp(this.prevRotation, 1 - follow);
    }
    this.cameraPrimed = true;
    this.camera.fov = 70;
    this.camera.updateProjectionMatrix();
    if (!intro && this.time >= clip.frames.at(-1)!.time + 0.2) this.stop();
  }

  private playSounds(clip: ReplayClip, frame: ReplayFrame, from: number, to: number): void {
    const sounds = clip.sounds ?? [];
    if (this.soundTime > to || this.soundTime === -Infinity) {
      this.soundAt = sounds.findIndex((s) => s.time >= from - 1e-6);
      if (this.soundAt < 0) this.soundAt = sounds.length;
      this.stamps.replaceChildren();
    }
    this.soundTime = to;
    let voice: ReturnType<typeof replayReaction>;
    while (this.soundAt < sounds.length && sounds[this.soundAt].time <= to + 1e-6) {
      const s = sounds[this.soundAt++];
      const a = s.at ?? (s.p !== undefined ? frame.actors[s.p] : null);
      this.onSound?.(s, a ? new THREE.Vector3(a.x, a.y, a.z) : null);
      if (s.p !== undefined && s.p !== clip.slot && s.p !== clip.shooter) continue;
      const reaction = replayReaction(s);
      if (!reaction) continue;
      if (![...this.stamps.children].some((el) => el.textContent === reaction.stamp)) {
        const stamp = document.createElement("b");
        stamp.textContent = reaction.stamp;
        stamp.classList.toggle("impact", !!reaction.impact);
        stamp.addEventListener("animationend", () => stamp.remove(), { once: true });
        this.stamps.prepend(stamp);
        if (this.stamps.children.length > 3) this.stamps.lastElementChild?.remove();
      }
      if (reaction.cue && (!voice || (reaction.priority ?? 1) > (voice.priority ?? 1))) voice = reaction;
    }
    if (voice?.cue && this.playbackTime >= this.replayCueAt) {
      this.onCue?.(voice.cue);
      this.replayCueAt = this.playbackTime + REPLAY_CUE_GAP;
    }
  }

  private drawKillcamScene(clip: ReplayClip, frame: ReplayFrame, time: number, dt: number): void {
    if (this.killGun) this.killGun.root.visible = false;
    this.drawActors(frame, clip, false, dt);
    const target = frame.actors[clip.slot];
    const at = clip.environment ?? (target && { x: target.x, y: target.y + 1, z: target.z });
    if (!at) return;
    const offset = clip.camera === "environment" ? new THREE.Vector3(8, 5, 7) : new THREE.Vector3(Math.sin(target?.yaw ?? 0) * 7, 3, Math.cos(target?.yaw ?? 0) * 7);
    followCamera(this.camera, this.arena, new THREE.Vector3(at.x, at.y, at.z), offset);
    this.camera.fov = 70;
    this.camera.updateProjectionMatrix();
    if (clip.how === "shark" && clip.environment) {
      if (!this.shark) { this.shark = new SharkView(); this.root.add(this.shark.root); }
      this.shark.pose(clip.environment, time - (clip.killAt ?? time) + TUNING.shark.approach);
    }
  }

  private drawPov(clip: ReplayClip, frame: ReplayFrame, slot: number, dt: number): void {
    if (this.povSlot !== slot) {
      this.povSlot = slot;
      this.recordedShot = frame.actors[slot]?.shotAt ?? -Infinity;
      if (!this.killGun) {
        this.killGun = new Viewmodel();
        this.camera.add(this.killGun.root);
      }
      this.killGun.setOperator(clip.operators?.[slot] ?? "navy");
    }
    if (this.killGun) this.killGun.root.visible = !!frame.actors[slot] && !frame.actors[slot]?.dead;
      this.drawActors(frame, clip, false, dt, slot);
      const killer = frame.actors[slot];
      if (killer) {
        this.camera.position.set(killer.x, killer.y + TUNING.player.eyeHeight, killer.z);
        // the killer's own flip turns the view once, as it did for them (pitch for flips, roll for a cartwheel)
        const flip = replayFlip(killer, frame.time, shell.settings.access.reduce_motion);
        this.camera.rotation.set(killer.pitch + (flip ? flip.pitch * flip.turn : 0), killer.yaw, flip ? -flip.roll * flip.turn : 0, "YXZ");
        this.camera.fov = fovForAspect(killer.aiming ? TUNING.aim.fov[killer.weapon] : TUNING.aim.hipFov, this.camera.aspect);
        if (this.killGun) {
          if (this.killGun.weapon !== killer.weapon) this.killGun.show(killer.weapon);
          this.killGun.setAim(Number(!!killer.aiming));
          // first-person grips JSON, as YeetWorld / ArenaWorld apply it to the live gun
          if (!shell.params.has("noart")) this.killGun.setEditorGrip(blendGrip(FIRST_PERSON_GRIPS, replayPose(killer, frame.time), killer.grip), false);
          if (killer.shotAt !== undefined && killer.shotAt > this.recordedShot) {
            this.recordedShot = killer.shotAt;
            this.killGun.fired(killer.weapon, TUNING.weapons[killer.weapon].trauma, !!killer.aiming);
            if (!clip.sounds?.length) this.onSound?.({ time: frame.time, type: "fire", weapon: killer.weapon }, null);
          }
          this.killGun.update(dt, false);
        }
        this.camera.updateProjectionMatrix();
      }
  }

  private drawActors(frame: ReplayFrame, clip: ReplayClip, intro: boolean, dt: number, hide?: number): void {
    // a cut (another angle starts earlier, the clip begins) starts the bodies afresh
    const passed = frame.time - this.drawnAt, cut = !(passed >= 0 && passed < 0.5);
    this.drawnAt = frame.time;
    if (cut) for (const m of this.motions) m.reset();
    const step = intro || cut ? dt : passed;
    this.actors.forEach((op, i) => {
      const p = frame.actors[i];
      const focus = clip.winner?.slot ?? clip.slot;
      op.root.visible = !!p && i !== hide && (intro ? i === focus : !p.hidden);
      if (!p) return;
      const vel = intro ? { x: 0, y: 0, z: 0 } : replayVelocity(clip, frame.time, i);
      const motion = this.motions[i];
      motion.place(op.root, p, p.yaw, {
        dead: p.dead, tumbling: !!p.tumbling, onGround: p.ground, tumbleRoll: p.roll || TUNING.tumble.roll, getUp: !!p.getUp, lie: p.lie, cause: p.ko?.cause, koAge: p.ko?.age, rollDir: p.ko?.dir,
        forward: -Math.sin(p.yaw) * vel.x - Math.cos(p.yaw) * vel.z, speed: Math.hypot(vel.x, vel.z), vy: vel.y,
      }, step);
      // a Reaper's Kick flip turns the whole figure once, as live play turns other players (YeetWorld.otherPose)
      const flip = replayFlip(p, frame.time, shell.settings.access.reduce_motion);
      if (flip?.pitch) op.root.quaternion.multiply(this.flipQ.setFromAxisAngle(X_AXIS, -flip.pitch * flip.turn));
      if (flip?.roll) op.root.quaternion.multiply(this.flipQ.setFromAxisAngle(Z_AXIS, flip.roll * flip.turn));
      // the recorded aim and move state pick the same third-person grip as live play (thirdPersonGrips.ts)
      const pose = motion.finish(replayPose(p, frame.time, vel, frame.actors));
      op.setPose(pose);
      // shipped third-person grips JSON with the recorded move state, as live play applies it
      op.setGripAdjustment(p.weapon && hasWeaponArt(p.weapon) ? op.withOffset(blendGrip(THIRD_PERSON_GRIPS, pose, p.grip), p.weapon, pose.aim) : null);
      op.update(step, this.camera, intro);
    });
  }
  private announce(text: string): void {
    const { master, voice } = shell.settings.audio;
    if (typeof window.speechSynthesis === "undefined" || master * voice === 0) return;
    if (this.voice) window.speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance(text);
    line.volume = master * voice;
    line.onend = line.onerror = () => { if (this.voice === line) this.voice = null; };
    this.voice = line;
    window.speechSynthesis.speak(line);
  }

  stop(): void {
    this.quip = null; // a skipped replay drops the quip too
    if (this.shark) this.shark.root.visible = false;
    if (this.voice) { window.speechSynthesis.cancel(); this.voice = null; }
    if (this.killGun) this.killGun.root.visible = false;
    this.clip = null; this.killcamElapsed = null; this.root.visible = false; this.overlay.style.display = "none";
    const done = this.done; this.done = null; done?.();
  }
  dispose(): void { this.done = null; this.stop(); this.overlay.remove(); this.shark?.dispose(); this.root.removeFromParent(); this.killGun?.root.removeFromParent(); this.killGun?.dispose(); for (const op of this.actors) op.dispose(); }
}
