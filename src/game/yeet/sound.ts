// ---------------------------------------------------------------------------
// sound.ts
// Purpose : Yeetpowder's sound: loads every file named in data/audio_events.json (rendered in code by
//           tools/audio/yeet_sounds.py and crowd.py) and plays events through the kit's AudioPlayer, which picks
//           takes, pitch, volume, voice limits and cooldowns (src/core/audioDirector.ts) and applies the player's
//           volume sliders; and the match music (data/music.json, tools/audio/yeet_music.py) through the kit's
//           MusicPlayer on the music bus, so the music slider and dialogue ducking apply to it.
// Usage   : const snd = new YeetSound(); await snd.load(progress) in the world's load(); snd.resume() from a click;
//           snd.play("boom") (also plays its layers from data/audio_layers.json); each frame snd.update(shell.settings.audio); snd.dispose() when the world closes.
//           The music starts with the first resume() (a click) and loops.
// Notes   : Browsers keep audio suspended until a click or key press, so nothing plays before the first click
//           (plays while suspended are dropped, not queued: they would all fire at once on the click).
//           A missing or broken file fails the load loudly (the crash screen; dev.py smoke fails on it).
//           music.json declares its WAV's own rate (22050, for the validator); decoding resamples to the context, so
//           the player is given the context's rate: bar points come from the tempo and are right at any rate.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { inBatches, withRetry } from "./assetFetch";
import eventsJson from "../../../data/audio_events.json";
import type { AudioSliders } from "../../core/audioAccess";
import { Log } from "../../core/log";
import layersJson from "../../../data/audio_layers.json";
import musicJson from "../../../data/music.json";
import type { MusicFile } from "../../core/musicDirector";
import { AudioPlayer, type EventsFile } from "../../shell/audioPlayer";
import { MusicPlayer } from "../../shell/musicPlayer";
import { shell } from "../../shell/app";

const EVENTS = eventsJson as unknown as EventsFile;
const MUSIC = musicJson as unknown as MusicFile;
/** Events that play together (data/audio_layers.json): the real gunshots under the cartoon shots (A-0027). */
const LAYERS: Record<string, readonly string[]> = layersJson.layers;
const AUDIO_ROOT = "assets/audio/"; // relative: works under itch.io and GitHub Pages subfolders

/** Every file decoded once per page (AudioBuffers are not tied to a context): the landing page's warm start
 *  (warmStart.ts) decodes them before any world exists, and each world's own AudioContext reuses them. */
let decoded: Promise<Record<string, AudioBuffer>> | null = null;
/** Fetches and decodes every sound file once (a suspended context decodes before any key press). */
export function preloadSounds(progress: (v: number) => void = () => {}): Promise<Record<string, AudioBuffer>> {
  if (decoded) { void decoded.then(() => progress(1), () => {}); return decoded; }
  const musicFiles = Object.values(MUSIC.tracks).flatMap((t) => Object.values(t.stems));
  const files = [...new Set([...Object.values(EVENTS.events).flatMap((e) => e.files), ...musicFiles])];
  const work = (async () => {
    const decoder = new AudioContext({ latencyHint: 0 });
    void decoder.suspend().catch(() => {}); // it never plays: only decodes
    const buffers: Record<string, AudioBuffer> = {};
    let done = 0;
    try {
      // six at a time, three tries each; a sound that still fails is silence, not a crash (playtest 2026-11-29:
      // downloads failed on a phone over GitHub Pages and one missing file stopped the whole game)
      await inBatches(files, 6, async (f) => {
        try {
          buffers[f] = await withRetry(async () => {
            const res = await fetch(AUDIO_ROOT + f);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return decoder.decodeAudioData(await res.arrayBuffer());
          });
        } catch (err) {
          Log.warn("audio", `sound ${AUDIO_ROOT + f} did not load, it stays silent (${String(err)})`);
          buffers[f] = decoder.createBuffer(1, Math.max(1, Math.round(decoder.sampleRate * 0.05)), decoder.sampleRate);
        }
        progress(++done / files.length);
      });
    } finally {
      void decoder.close().catch(() => {});
    }
    return buffers;
  })();
  decoded = work;
  work.catch(() => { if (decoded === work) decoded = null; }); // a failed load is tried again by the next world
  return work;
}
/** A sound's caption ("[BOOM]") shows at most this often (s): a Gatling burst would flood the bar otherwise. */
const CAPTION_EVERY = 1.2;
/** Seconds the match sound takes to fade in when audio starts (playtest 2026-11-30: gunfire stepped on the welcome). */
const FADE_IN = 2;

export class YeetSound {
  private ctx: AudioContext | null = null;
  private player: AudioPlayer | null = null;
  private music: MusicPlayer | null = null;
  private musicStarted = false;
  private healthWarningIn = 0;
  private buffers: Record<string, AudioBuffer> = {};
  /** When the match sound started fading in (performance.now ms); see FADE_IN. */
  private fadeFrom = -1e9;

  /** Gain in dB for the match fade-in: -40 dB rising to 0 over FADE_IN s (equal steps in dB sound even). */
  private fadeDb(): number {
    const k = (performance.now() - this.fadeFrom) / (FADE_IN * 1000);
    return k >= 1 ? 0 : -40 * (1 - Math.max(0, k));
  }
  /** When each event last showed its caption (performance.now ms). */
  private readonly captionAt = new Map<string, number>();

  /** Fetches and decodes every sound file; progress(0..1) feeds the loading screen. */
  async load(progress: (v: number) => void = () => {}): Promise<void> {
    try {
      // the lowest output delay the browser allows (gunshots must land with the muzzle flash, playtest 4)
      this.ctx = new AudioContext({ latencyHint: 0 });
    } catch (err) {
      Log.warn("audio", `no Web Audio here, the game runs silent: ${String(err)}`);
      return;
    }
    const ctx = this.ctx;
    const buffers = await preloadSounds(progress);
    if (this.ctx !== ctx) return; // disposed while loading
    this.buffers = buffers;
    // a context made after a click can start already running (the title's drop-in): resume() never runs then,
    // so the fade starts here too (playtest 2026-11-30: gunfire right after the title click)
    this.fadeFrom = performance.now();
    this.player = new AudioPlayer(ctx, EVENTS, buffers);
    this.music = new MusicPlayer(ctx, { ...MUSIC, sample_rate: ctx.sampleRate }, buffers, this.player.bus("music"));
    Log.info("audio", `${Object.keys(buffers).length} sound files loaded, ${Object.keys(EVENTS.events).length} events`);
  }

  /** Call from a click or key press: browsers only start audio after one. */
  resume(music = true): void {
    if (this.ctx?.state === "running") {
      if (music) this.startMusic();
    } else if (this.ctx) {
      const ctx = this.ctx;
      void ctx.resume().then(() => {
        if (music) this.startMusic();
        this.fadeFrom = performance.now(); // fade the match in, so it does not step on the announcer's welcome
        const out = (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0;
        Log.info("audio", `latency: base ${(ctx.baseLatency * 1000).toFixed(1)} ms, output ${(out * 1000).toFixed(1)} ms`);
      });
    }
  }

  /** The match music, once (it loops on its own). */
  private startMusic(): void {
    if (this.musicStarted || !this.music || !MUSIC.start) return;
    this.musicStarted = true;
    this.music.start(MUSIC.start);
    Log.info("audio", `music: ${MUSIC.start}`);
  }

  /** offsetDb: extra gain (e.g. falloffDb(distance) for a sound far from the listener); -Infinity skips it. */
  play(name: string, offsetDb = 0): void {
    if (!this.player || this.ctx?.state !== "running" || offsetDb === -Infinity) return;
    if (!name.startsWith("vo_")) offsetDb += this.fadeDb(); // the match fades in; the announcer never does
    this.player.play(name, undefined, offsetDb);
    for (const layer of LAYERS[name] ?? []) this.player.play(layer, undefined, offsetDb); // no caption: the key's covers it
    // sound captions (Settings: access.captions_sfx, off by default; SOP-20), throttled per sound
    const now = performance.now();
    if (now - (this.captionAt.get(name) ?? -1e9) >= CAPTION_EVERY * 1000) {
      this.captionAt.set(name, now);
      shell.subtitles.caption(name);
    }
  }

  /** Seconds the event's first file lasts (0 if unknown): voice lines said in a row wait for each other. */
  duration(name: string): number {
    const f = EVENTS.events[name]?.files[0];
    return f ? this.buffers[f]?.duration ?? 0 : 0;
  }

  /** True once the browser lets this context play (after a click or key press). */
  isRunning(): boolean {
    return this.ctx?.state === "running";
  }

  /** True if the events file has this sound (voice lines exist only once they are recorded or generated). */
  has(name: string): boolean {
    return name in EVENTS.events;
  }

  warnLowHealth(dt: number, low: boolean): void {
    if (!low) {
      this.healthWarningIn = 0;
      return;
    }
    this.healthWarningIn -= dt;
    if (this.healthWarningIn > 0) return;
    this.play("low_health");
    this.healthWarningIn = 1.25;
  }

  update(sliders: AudioSliders): void {
    if (!this.player) return;
    this.player.applySettings(sliders);
    this.player.update();
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
    this.player = null;
  }
}
