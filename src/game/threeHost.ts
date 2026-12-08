// ---------------------------------------------------------------------------
// threeHost.ts
// Purpose : The shell's GameHost (src/shell/host.ts) on Three.js: the frame loop, the world that runs ("main" =
//           Play, "juice" = the juice demo) or the still backdrop behind the menus, pause, the frame cap, the
//           screenshot for F8, and errors in a world's update routed to the shell's crash screen.
// Usage   : const host = new ThreeHost(renderer, backdrop, { main: (a) => new Game(a), juice: (a) => new JuiceWorld(a) },
//                                      (err) => shell.crash(err));
//           host.onFirstFrame = () => shell.start(host);   host.run();   (src/main.ts)
// Notes   : A world is anything with a scene, a camera, update(dt) and resize(aspect); load(progress) is optional
//           (fetch models there: the loading screen shows its progress) and so is dispose(). Each start builds a
//           fresh world from its factory, so Play always begins from scratch, like a Phaser scene's create().
//           dt is real seconds, clamped to MAX_DT (a background tab does not teleport the world); game_speed and
//           hitstop are the world's business. THREE.Timer, not THREE.Clock (deprecated since r183); connect()
//           pauses time while the tab is hidden. The frame cap skips animation frames and hands their time to the
//           next drawn one. Three.js has no sound of its own: audio() keeps the master volume and mono setting and
//           applies them to a THREE.AudioListener once the game gives one (setListener).
//
// Pseudocode (per animation frame):
//   time += timer delta ; capped and too early -> return
//   world loaded and not paused -> world.update(dt)   (a throw -> onError, the shell shows its crash screen)
//   draw the world, else the backdrop ; first frame -> onFirstFrame ; a world's first frame -> its ready()
//   screenshots asked for -> canvas.toDataURL right after the draw (no preserveDrawingBuffer needed)
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { AdaptiveScale, QUALITY, renderBudget, type Quality, type VideoPreset } from "../core/quality";
import * as THREE from "three";
import { Log } from "../core/log";
import type { GameHost, GameKey } from "../shell/host";

// ---- Tunables ----------------------------------------------------------------
const MAX_DT = 0.1; // s
const CAP_SLACK_S = 0.002; // a capped frame may come this early (rAF timestamps jitter)

export interface World {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  /** One step of real time in seconds (clamped). */
  update(dt: number, menuOpen?: boolean): void;
  readonly liveWhilePaused?: boolean;
  onlineMenu?(): import("../shell/host").OnlineMenu | null;
  onPause?(): void;
  /** Split screen: player 1's view (fractions of the window, top left 0,0); the pause menu opens over it only. */
  menuRect?(): { x: number; y: number; w: number; h: number } | null;
  resize(aspect: number): void;
  /** Optional split-screen or cinematic rendering, on the same renderer and canvas. */
  render?(renderer: THREE.WebGLRenderer): void;
  /** Optional: fetch what the world needs; progress(0..1) feeds the loading screen. */
  load?(progress: (v: number) => void): Promise<void>;
  /** Release local input when the shell pauses a networked world. */
  suspend?(): void;
  /** Optional: free what the world made beyond its scene's meshes (disposeScene does those). */
  dispose?(): void;
}

export type WorldFactory = (aspect: number) => World;

/**
 * Split screen pause (playtest 2026-12-08): the menu covers player 1's view only, so the others play on unhidden.
 * Sets body.split-menu and the --menu-* rectangle that shell.css places the menu screens in; null clears it.
 */
function splitMenu(rect: { x: number; y: number; w: number; h: number } | null): void {
  const body = document.body;
  body.classList.toggle("split-menu", !!rect);
  for (const [k, v] of Object.entries({ x: rect?.x, y: rect?.y, w: rect?.w, h: rect?.h })) {
    if (v === undefined) body.style.removeProperty(`--menu-${k}`);
    else body.style.setProperty(`--menu-${k}`, `${v * 100}%`);
  }
}

const retainedArt = new WeakSet<object>();

/** Cached models share resources across worlds, including weapon art used for hands and pickups. */
export function retainSharedArt(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    retainedArt.add(object.geometry);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      retainedArt.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) retainedArt.add(value);
    }
  });
}

/** Frees world-owned geometry, materials and textures. */
export function disposeScene(scene: THREE.Object3D): void {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !retainedArt.has(mesh.geometry)) mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      if (retainedArt.has(m)) continue;
      for (const v of Object.values(m)) if (v instanceof THREE.Texture && !retainedArt.has(v)) v.dispose();
      m.dispose();
    }
  });
}

export class ThreeHost implements GameHost {
  /** Called once, after the first frame is on screen (main.ts starts the shell there: BOOT_OK means it draws). */
  onFirstFrame: (() => void) | null = null;
  /** The player's master volume and mono setting (settings.audio), for the game's own sound code. */
  readonly sound = { master: 1, mono: false };

  private readonly timer = new THREE.Timer();
  private world: World | null = null;

  onlineMenu() { return this.world?.onlineMenu?.() ?? null; }
  private key: GameKey | null = null;
  private loaded = false;
  private paused = false;
  private showBackdrop = true;
  private cap = 0;
  private pending = 0;
  private drawn = false;
  private ready: (() => void) | null = null;
  private shots: ((png: string) => void)[] = [];
  private listener: THREE.AudioListener | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly backdropWorld: World,
    private readonly factories: Record<GameKey, WorldFactory>,
    private readonly onError: (err: unknown) => void,
  ) {
    this.timer.connect(document);
  }

  /** Starts the frame loop. */
  run(): void {
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  /** The canvas width / height. */
  get aspect(): number {
    const size = this.renderer.getSize(new THREE.Vector2());
    return size.x / Math.max(size.y, 1);
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (width === size.x && height === size.y) return;
    this.renderer.setSize(width, height, false);
    this.backdropWorld.resize(this.aspect);
    this.world?.resize(this.aspect);
  }

  // ---- GameHost ----------------------------------------------------------------
  start(key: GameKey, progress: (v: number) => void, ready: () => void): void {
    this.holdFrame = false;
    if (this.key) this.stop(this.key);
    const world = this.factories[key](this.aspect);
    this.world = world;
    this.key = key;
    this.loaded = false;
    this.paused = false;
    const go = () => {
      if (this.world !== world) return; // stopped while it loaded
      progress(1);
      this.loaded = true;
      this.ready = ready;
    };
    if (!world.load) go();
    else world.load(progress).then(go, (err: unknown) => {
      if (this.world === world) this.onError(err);
    });
  }

  /**
   * Replaces the running world without a loading screen (Quick Play -> Add local player, playtest 2026-12-06: the
   * full loading screen felt like leaving the match). The old world stops first (its dispose frees page caches
   * such as painted textures, so it cannot outlive the new one's build), then nothing is drawn until the new one is
   * loaded: the canvas keeps showing the old world's last frame. Shared art is page-cached, so the gap is short.
   */
  swap(key: GameKey, ready: () => void): void {
    if (!this.key || !this.world || !this.loaded) { this.start(key, () => {}, ready); return; }
    this.start(key, () => {}, () => { this.holdFrame = false; ready(); });
    this.holdFrame = true;
    Log.info("core", `WORLD_SWAP ${key}`);
  }
  /** True while a swapped-in world loads: draw nothing, so the last frame stays on screen. */
  private holdFrame = false;

  pause(key: GameKey): void {
    if (this.key !== key) return;
    this.paused = true;
    if (this.world?.liveWhilePaused) document.body.classList.add("live-match-menu");
    splitMenu(this.world?.menuRect?.() ?? null);
    this.world?.onPause?.();
  }

  resume(key: GameKey): void {
    if (this.key !== key) return;
    this.paused = false;
    document.body.classList.remove("live-match-menu");
    splitMenu(null);
  }

  stop(key: GameKey): void {
    if (this.key !== key || !this.world) return;
    const world = this.world;
    this.world = null;
    document.body.classList.remove("live-match-menu");
    splitMenu(null);
    this.key = null;
    this.ready = null;
    try {
      world.dispose?.();
      disposeScene(world.scene);
    } catch (err) {
      Log.debug("core", `world ${key} not fully disposed: ${String(err)}`);
    }
  }

  backdrop(show: boolean): void {
    this.showBackdrop = show;
  }

  frameCap(fps: number): void {
    // "no cap" on the TV tier means a steady 30: smoother on a stick than a rate that swings between 20 and 40
    this.cap = fps > 0 ? fps : renderBudget.tier === "tv" ? QUALITY.tvFps : 0;
  }

  audio(master: number, mono: boolean): void {
    this.sound.master = master;
    this.sound.mono = mono;
    const l = this.listener;
    if (!l) return;
    l.setMasterVolume(master);
    try {
      const out = l.context.destination;
      out.channelCountMode = "explicit";
      out.channelInterpretation = "speakers";
      out.channelCount = mono ? 1 : Math.max(1, Math.min(2, out.maxChannelCount));
    } catch (err) {
      Log.debug("core", `mono audio not applied: ${String(err)}`);
    }
  }

  /** Hands the host the game's THREE.AudioListener, so the player's volume and mono setting reach it. */
  setListener(listener: THREE.AudioListener | null): void {
    this.listener = listener;
    this.audio(this.sound.master, this.sound.mono);
  }

  snapshot(done: (png: string) => void): void {
    this.shots.push(done);
  }

  // ---- the frame loop --------------------------------------------------------------
  /** Adaptive resolution while playing in Auto (core/quality.ts). */
  private scaler: AdaptiveScale | null = null;
  private qualityKey = "";
  videoPreset?: (preset: VideoPreset) => void;
  private perf: HTMLDivElement | null = null;
  private perfTime = 0;
  private perfFrames = 0;

  setQuality(quality: Quality, adaptive: boolean): void {
    const key = `${quality.tier}/${quality.pixelRatio}/${adaptive}`;
    if (this.qualityKey === key) return;
    this.qualityKey = key;
    renderBudget.tier = quality.tier;
    renderBudget.lowDetail = quality.tier === "low";
    this.baseRatio = quality.pixelRatio;
    this.scaler = adaptive ? new AdaptiveScale(quality.pixelRatio, quality.tier === "tv" ? quality.pixelRatio * QUALITY.tvFloorFraction : undefined) : null;
    this.renderer.shadowMap.enabled = quality.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    Log.info("render", `QUALITY_APPLIED ${quality.tier} ratio=${quality.pixelRatio} shadows=${quality.shadows}`);
  }

  showPerformance(): void {
    if (this.perf) return;
    this.perf = document.createElement("div");
    this.perf.dataset.performance = "";
    this.perf.style.cssText = "position:fixed;right:8px;top:8px;z-index:1000;padding:4px 8px;background:#111d;color:white;font:12px monospace;pointer-events:none";
    this.perf.textContent = "Measuring FPS…";
    document.body.append(this.perf);
    this.renderer.info.autoReset = false;
  }
  /** The pixel ratio the renderer started with (used when there is no adaptive scaler: automation). */
  private baseRatio: number | null = null;

  private frame(timestamp: number): void {
    this.timer.update(timestamp);
    this.pending += this.timer.getDelta();
    if (this.cap > 0 && this.drawn && this.pending < 1 / this.cap - CAP_SLACK_S) return;
    const realDt = this.pending;
    const dt = Math.min(realDt, MAX_DT);
    this.pending = 0;

    const world = this.world && this.loaded ? this.world : null;
    // adaptive resolution (core/quality.ts): only while a world is actually playing
    const ticking = world && (!this.paused || world.liveWhilePaused);
    if (ticking && this.scaler) {
      const ratio = this.scaler.frame(dt);
      if (ratio !== null) Log.info("render", `QUALITY_SCALE ${ratio}`);
    }
    // the adaptive ratio times the split-screen factor (core/quality.ts renderBudget.split; 1 outside split screen)
    this.baseRatio ??= this.renderer.getPixelRatio();
    const want = Math.round((this.scaler?.ratio ?? this.baseRatio) * (world ? renderBudget.split : 1) * 100) / 100;
    if (want !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(want);
    if (world && ticking) {
      try {
        world.update(dt, this.paused);
      } catch (err) {
        this.onError(err); // the shell's crash screen; it stops this world
      }
    }
    const view = this.world && this.loaded ? this.world : this.showBackdrop ? this.backdropWorld : null;
    if (this.holdFrame && view !== this.world) return; // a swap is loading: keep the old frame on screen
    if (this.perf) this.renderer.info.reset();
    if (view?.render) view.render(this.renderer);
    else if (view) this.renderer.render(view.scene, view.camera);
    else this.renderer.clear();

    if (this.perf && realDt > 0) {
      this.perfTime += realDt;
      this.perfFrames++;
      if (this.perfTime >= 0.5) {
        const fps = Math.round(this.perfFrames / this.perfTime);
        const tris = (this.renderer.info.render.triangles / 1e6).toFixed(2);
        this.perf.textContent = `${fps} FPS · ${tris}M tris · ×${this.renderer.getPixelRatio()}`;
        this.perfTime = this.perfFrames = 0;
      }
    }

    if (this.shots.length) {
      const png = this.renderer.domElement.toDataURL("image/png");
      for (const done of this.shots.splice(0)) done(png);
    }
    if (!this.drawn) {
      this.drawn = true;
      this.onFirstFrame?.();
    }
    if (view && view === this.world && this.ready) {
      const ready = this.ready;
      this.ready = null;
      ready();
    }
  }
}
