// ---------------------------------------------------------------------------
// sound.ts
// Purpose : Yeetpowder's sound: loads every file named in data/audio_events.json (rendered in code by
//           tools/audio/yeet_sounds.py and crowd.py) and plays events through the kit's AudioPlayer, which picks
//           takes, pitch, volume, voice limits and cooldowns (src/core/audioDirector.ts) and applies the player's
//           volume sliders and the title and arena music (data/music.json) through the kit's
//           MusicPlayer on the music bus, so the music slider and dialogue ducking apply to it.
// Usage   : const snd = new YeetSound(); await snd.load(progress) in the world's load(); snd.resume() from a click;
//           snd.play("boom") (also plays its layers from data/audio_layers.json); each frame snd.update(shell.settings.audio); snd.dispose() when the world closes.
//           The music starts with the first resume() (a click) and loops.
// Notes   : Browsers keep audio suspended until a click or key press, so nothing plays before the first click
//           (plays while suspended are dropped, not queued: they would all fire at once on the click).
//           A missing or broken file plays silence and writes a warning. The browser decodes the MP3s gaplessly.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { inBatches, withRetry } from "./assetFetch";
import { launchEvent, launchEvents } from "./launchSounds";
import { barkEvents, barkFiles, barkVoiceOf, BARKS } from "./barkData";
import eventsJson from "../../../data/audio_events.json";
import type { AudioSliders } from "../../core/audioAccess";
import { pickVariant } from "../../core/announcerCues";
import { AnnouncerDesk } from "../../core/announcerDesk";
import priorityJson from "../../../data/announcer_priority.json";
import { Log } from "../../core/log";
import layersJson from "../../../data/audio_layers.json";
import musicJson from "../../../data/music.json";
import ambienceJson from "../../../data/ambience.json";
import tutorialVoice from "../../../data/tutorial_voice.json";
import type { VoiceDevice } from "../../core/yeet/tutorialVoice";
import type { MusicFile } from "../../core/musicDirector";
import { AudioPlayer, dbToGain, type EventsFile } from "../../shell/audioPlayer";
import type { PlayResult } from "../../core/audioDirector";
import { MusicPlayer } from "../../shell/musicPlayer";
import { shell } from "../../shell/app";

const EVENTS = eventsJson as unknown as EventsFile;
const LAUNCH_EVENTS = launchEvents();
const tutorialEvents: EventsFile["events"] = Object.fromEntries(tutorialVoice.map((id) => [
  // lazy: only the plain takes and the player's own device's are loaded with the world (loadTutorialVoices)
  `vo_tutorial_${id}`, { bus: "dialogue", files: [`vo/tutorial/${id}.mp3`], max_voices: 1, lazy: true },
]));
const MUSIC = musicJson as unknown as MusicFile;
/** Events that play together (data/audio_layers.json): the real gunshots under the cartoon shots (A-0027). */
const LAYERS: Record<string, readonly string[]> = layersJson.layers;
const AUDIO_ROOT = "assets/audio/"; // relative: works under itch.io and GitHub Pages subfolders

const TITLE_TRACK = "theme";
const introEvents = Object.fromEntries(Object.entries(EVENTS.events).filter(([name]) =>
  /^vo_(welcome|title_alt)(_[a-h])?$/.test(name)));
const menuEvents = Object.fromEntries(Object.entries(EVENTS.events).filter(([name]) =>
  /^vo_(menu_play|loading)(_[a-h])?$/.test(name)));
const eventFiles = (events: EventsFile["events"]) => [...new Set(Object.values(events).flatMap((event) => event.files))];
/** The operator picker needs only the spawn lines. */
const greetingEvents: EventsFile["events"] = Object.fromEntries(Object.entries(barkEvents).filter(([name]) => name.endsWith("_spawn")));
const menuFiles = eventFiles(menuEvents);
const frontEndFiles = new Set([...eventFiles(introEvents), ...menuFiles]);
const matchFiles = eventFiles(EVENTS.events).filter((file) => !frontEndFiles.has(file))
  .concat(Object.values(LAUNCH_EVENTS).flatMap((event) => event.files));

/** Cache batches across worlds and the menu, including their decoded audio. */
const decoded = new Map<string, Promise<Record<string, AudioBuffer>>>();

function loadSounds(key: string, files: string[], progress = (_v: number) => {}, priority: RequestPriority = "auto"): Promise<Record<string, AudioBuffer>> {
  const cached = decoded.get(key);
  if (cached) { void cached.then(() => progress(1), () => {}); return cached; }
  const work = (async () => {
    const decoder = new AudioContext({ latencyHint: 0 });
    void decoder.suspend().catch(() => {});
    const buffers: Record<string, AudioBuffer> = {};
    let done = 0;
    try {
      await inBatches(files, 6, async (file) => {
        try {
          buffers[file] = await withRetry(async () => {
            const res = await fetch(AUDIO_ROOT + file, { priority });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return decoder.decodeAudioData(await res.arrayBuffer());
          });
        } catch (err) {
          Log.warn("audio", `sound ${AUDIO_ROOT + file} did not load, it stays silent (${String(err)})`);
          buffers[file] = decoder.createBuffer(1, Math.round(decoder.sampleRate * 0.05), decoder.sampleRate);
        }
        progress(++done / files.length);
      });
    } finally {
      void decoder.close().catch(() => {});
    }
    return buffers;
  })();
  decoded.set(key, work);
  void work.catch(() => decoded.delete(key));
  return work;
}

/** The files a match waits for (preloadSounds), for prefetch.ts. */
export function matchSoundUrls(): string[] {
  return [...eventFiles(introEvents), ...menuFiles, ...matchFiles].map((file) => AUDIO_ROOT + file);
}

function loadMusic(track: string) {
  return loadSounds(`music:${track}`, Object.values(MUSIC.tracks[track].stems), undefined, track === TITLE_TRACK ? "high" : "auto");
}

function loadIntro() {
  return loadSounds("title-intro", eventFiles(introEvents), undefined, "high");
}

function loadMenuCues() {
  return loadSounds("menu-voices", menuFiles);
}

function preloadTitleAudio() {
  return Promise.all([loadIntro(), loadMusic(TITLE_TRACK)]);
}

/** Start title audio first. Arena music is fetched when its world loads. */
export async function preloadSounds(progress: (v: number) => void = () => {}): Promise<Record<string, AudioBuffer>> {
  // a match waits only for its sounds and a few short voice lines (Rex's welcome and "play" lines, which it plays
  // too); the title theme follows afterwards, so it never shares the connection with the match's start
  const [intro, menu, match] = await Promise.all([loadIntro(), loadMenuCues(), loadSounds("match-sounds", matchFiles, (v) => progress(v * 0.95))]);
  progress(1);
  if (!shell.params.has("nomusic")) void loadMusic(TITLE_TRACK).catch(() => {});
  return { ...intro, ...menu, ...match };
}

/*
 * Rex's tutorial lines come in a plain take (names no button) and one take per device (tutorialVoice.ts). Only the
 * plain takes and the player's own device's are fetched: at high priority when the Tutorial is picked, otherwise at
 * low priority after everything else (warmStart.ts), so the other modes never wait on them. A device switch mid-
 * tutorial fetches that device's set (YeetSound.wantTutorialVoices); the plain take plays until it lands.
 */
const TUTORIAL_SUFFIXES: Record<VoiceDevice, readonly string[]> = {
  kbm: ["kbm"], touch: ["touch"], xbox: ["pad"], playstation: ["ps", "pad"], pad: ["pad"],
};
const tutorialFiles = (suffix: string | null) => tutorialVoice
  .filter((id) => suffix === null ? !id.includes(".") : id.endsWith(`.${suffix}`)).map((id) => `vo/tutorial/${id}.mp3`);

/** True when Rex recorded this take (whether or not it is loaded yet). */
export function tutorialTakeExists(id: string): boolean {
  return (tutorialVoice as string[]).includes(id);
}

/** The plain tutorial takes and one device's, cached per group across worlds. */
export function loadTutorialVoices(device: VoiceDevice, priority: RequestPriority = "low",
  progress: (v: number) => void = () => {}): Promise<Record<string, AudioBuffer>> {
  const groups = [null, ...TUTORIAL_SUFFIXES[device]];
  const parts = groups.map(() => 0);
  return Promise.all(groups.map((suffix, i) => loadSounds(`tutorial:${suffix ?? "plain"}`, tutorialFiles(suffix), (v) => {
    parts[i] = v; progress(parts.reduce((a, b) => a + b, 0) / groups.length);
  }, priority))).then((all) => Object.assign({}, ...all) as Record<string, AudioBuffer>);
}

/** A near-empty buffer for every bark clip, so the player knows the events before any voice is loaded. */
function silentBarks(): Record<string, AudioBuffer> {
  return Object.fromEntries(eventFiles(barkEvents).map((file) => [file, new AudioBuffer({ length: 1, sampleRate: 24000 })]));
}

/** The arena's ambience loop (data/ambience.json), fetched with its world like the music. */
function ambienceFor(level: string): string | undefined {
  return (ambienceJson.levels as Record<string, string>)[level.replace(/-party$/, "")];
}

/** Arenas without a soundtrack of their own borrow another's. */
const BORROWED_TRACK: Record<string, string> = { compound: "industrial" };
function trackForLevel(level: string): string {
  const base = level.replace(/-party$/, ""), track = BORROWED_TRACK[base] ?? base;
  return Object.hasOwn(MUSIC.tracks, track) ? track : TITLE_TRACK;
}

/** A sound's caption ("[BOOM]") shows at most this often (s): a Gatling burst would flood the bar otherwise. */
const CAPTION_EVERY = 1.2;
/** Seconds the match sound takes to fade in when audio starts (playtest 2026-11-30: gunfire stepped on the welcome). */
const FADE_IN = 2;

export class YeetSound {
  private ctx: AudioContext | null = null;
  private openingGain: GainNode | null = null;
  private openingFadeStarted = false;

  constructor(private readonly openingSpectator = false) {}

  startOpeningFade(): void {
    const ctx = this.ctx, gate = this.openingGain;
    if (!ctx || !gate || this.openingFadeStarted) return;
    this.openingFadeStarted = true;
    const now = ctx.currentTime;
    gate.gain.setValueAtTime(0, now);
    gate.gain.linearRampToValueAtTime(0.5, now + 10);
  }
  private player: AudioPlayer | null = null;
  private music: MusicPlayer | null = null;
  private musicStarted = false;
  private musicWanted = false;
  private musicAudible = true;
  private track = TITLE_TRACK;
  private musicGate: GainNode | null = null;
  private healthWarningIn = 0;
  /** Looping sounds that are on (swim, wind, heartbeat, ambience): their source and level. */
  private readonly loops = new Map<string, { src: AudioBufferSourceNode; gain: GainNode }>();
  private ambience: AudioBuffer | null = null;
  /** The arena whose intro Rex still owes ("Welcome to Shark Island!"), said once the sound is running. */
  private introLevel: string | null = null;
  private healthCritical = false;
  private buffers: Record<string, AudioBuffer> = {};
  /** Bark voices asked for: true once their clips are in this.buffers. */
  private readonly voices = new Map<string, boolean>();
  /** When the match sound started fading in (performance.now ms); see FADE_IN. */
  private fadeFrom = -1e9;

  /** Gain in dB for the match fade-in: -40 dB rising to 0 over FADE_IN s (equal steps in dB sound even). */
  private fadeDb(): number {
    const k = (performance.now() - this.fadeFrom) / (FADE_IN * 1000);
    return k >= 1 ? 0 : -40 * (1 - Math.max(0, k));
  }
  /** Rex's one voice: what he says next (core/announcerDesk.ts), and the clip he is on. */
  private readonly desk = new AnnouncerDesk(priorityJson);
  private readonly deskPicks = new Map<string, string>();
  private rexVoice: number | null = null;
  private greetingVoice: number | null = null;
  /** When each event last showed its caption (performance.now ms). */
  private readonly captionAt = new Map<string, number>();

  /** Load shared effects and the selected arena cue. */
  /** tutorial: the device whose tutorial takes to load (null outside the Tutorial). */
  async load(progress: (v: number) => void = () => {}, level = "", tutorial: VoiceDevice | null = null): Promise<void> {
    // barks start as silent stand-ins; wantVoice() swaps in a voice's real clips once an operator using it shows up,
    // so a match decodes 1 or 2 of the 10 recorded voices instead of all of them (about 10 MB of audio memory each)
    const shared = preloadSounds(tutorial !== null ? (v) => progress(v * 0.85) : progress).then((base) => ({ ...base, ...silentBarks() }));
    const ready = tutorial !== null ? shared.then(async (buffers) => ({
      ...buffers,
      ...await loadTutorialVoices(tutorial, "high", (v) => progress(0.85 + v * 0.15)),
    })) : shared;
    this.track = trackForLevel(level);
    this.ambience = null;
    this.introLevel = tutorial !== null || this.openingSpectator ? null : level.replace(/-party$/, "");
    const amb = ambienceFor(level);
    if (amb && !shell.params.has("noambience")) {
      void loadSounds(`ambience:${amb}`, [amb]).then((b) => { if (b[amb]) this.ambience = b[amb]; }, () => {});
    }
    this.musicWanted = true;
    // the level's music is not waited for: it starts when it lands (loadPlayer's setup), after the sounds the match needs
    const soundtrack = shell.params.has("nomusic") ? undefined : ready.then(() => loadMusic(this.track));
    await this.loadPlayer({ ...EVENTS.events, ...LAUNCH_EVENTS, ...barkEvents, ...(tutorial !== null ? tutorialEvents : {}) }, ready, soundtrack, false);
  }

  async loadMenu(title: boolean): Promise<void> {
    if (title) {
      const intro = loadIntro();
      const theme = shell.params.has("nomusic") ? undefined : loadMusic(TITLE_TRACK);
      await this.loadPlayer(introEvents, intro, theme, false);
    } else {
      const cues = (shell.params.has("nomusic") ? loadIntro() : preloadTitleAudio()).then(loadMenuCues);
      await this.loadPlayer(menuEvents, cues);
    }
  }

  async loadGreetings(): Promise<void> {
    await this.loadPlayer(greetingEvents, loadSounds("greetings", eventFiles(greetingEvents)));
  }

  /** Plays an operator's greeting, cutting the one before it. */
  greet(name: string, rate: number): void {
    if (!this.player || this.ctx?.state !== "running") return;
    if (this.greetingVoice !== null) this.player.stop(this.greetingVoice);
    const played = this.player.play(name, undefined, 0, rate);
    this.greetingVoice = played.result === "played" ? played.voice : null;
  }

  private async loadPlayer(
    events: EventsFile["events"],
    ready: Promise<Record<string, AudioBuffer>>,
    soundtrack?: Promise<Record<string, AudioBuffer>>,
    waitForMusic = true,
  ): Promise<void> {
    try {
      // the lowest output delay the browser allows (gunshots must land with the muzzle flash, playtest 4)
      this.ctx = new AudioContext({ latencyHint: 0 });
    } catch (err) {
      Log.warn("audio", `no Web Audio here, the game runs silent: ${String(err)}`);
      return;
    }
    const ctx = this.ctx;
    const buffers = await ready;
    if (this.ctx !== ctx) return; // disposed while loading
    this.buffers = buffers;
    this.voices.clear(); // a fresh set of stand-ins: voices asked for before now load again into it
    // a context made after a click can start already running (the title's drop-in): resume() never runs then,
    // so the fade starts here too (playtest 2026-11-30: gunfire right after the title click)
    this.fadeFrom = performance.now();
    if (this.openingSpectator) {
      this.openingGain = ctx.createGain();
      this.openingGain.gain.value = 0;
      this.openingGain.connect(ctx.destination);
    }
    const buses = { ...EVENTS.buses, voice: { parent: "master", volume_db: BARKS.playback.bus_db } };
    this.player = new AudioPlayer(ctx, { ...EVENTS, buses, events }, buffers, this.openingGain ?? ctx.destination);
    this.update(shell.settings.audio);
    if (soundtrack) {
      const setup = soundtrack.then((musicBuffers) => {
        if (this.ctx !== ctx || !this.player) return;
        const track = MUSIC.tracks[this.track];
        const buffer = musicBuffers[Object.values(track.stems)[0]];
        // The approved MP3s are single mixed loops. Use the gapless decoded duration
        // for the grid so Web Audio wraps at the edited seam, even after resampling.
        const bpm = track.bars * (track.beats_per_bar ?? 4) * 60 / buffer.duration;
        this.musicGate = ctx.createGain();
        this.musicGate.gain.value = this.musicAudible ? 1 : 0;
        this.musicGate.connect(this.player.bus("music"));
        this.music = new MusicPlayer(ctx, {
          ...MUSIC, sample_rate: ctx.sampleRate,
          tracks: { [this.track]: { ...track, bpm } },
        }, musicBuffers, this.musicGate);
        if (this.musicWanted && ctx.state === "running") this.startMusic();
      });
      if (waitForMusic) await setup;
      else void setup.catch((err) => Log.warn("audio", `music did not load: ${String(err)}`));
    }
    Log.info("audio", `${Object.keys(buffers).length} sound files loaded, ${Object.keys(events).length} events`);
  }

  /** Call from a click or key press: browsers only start audio after one. */
  async resume(music = true): Promise<void> {
    if (music) this.musicWanted = true;
    if (this.ctx?.state === "running") {
      if (this.musicWanted) this.startMusic();
    } else if (this.ctx) {
      const ctx = this.ctx;
      await ctx.resume().then(() => {
        if (this.ctx !== ctx) return;
        if (this.musicWanted) this.startMusic();
        this.fadeFrom = performance.now(); // fade the match in, so it does not step on the announcer's welcome
        const out = (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0;
        Log.info("audio", `latency: base ${(ctx.baseLatency * 1000).toFixed(1)} ms, output ${(out * 1000).toFixed(1)} ms`);
      }).catch((err) => Log.warn("audio", `audio resume failed: ${String(err)}`));
    }
  }

  setMusicAudible(audible: boolean): void {
    if (this.musicAudible === audible) return;
    this.musicAudible = audible;
    if (this.musicGate) this.musicGate.gain.value = audible ? 1 : 0;
  }

  /** The match music, once (it loops on its own). */
  private startMusic(): void {
    if (this.musicStarted || !this.music) return;
    this.musicStarted = true;
    this.music.start(this.track);
    Log.info("audio", `music: ${this.track}`);
  }

  /** offsetDb: extra gain (e.g. falloffDb(distance) for a sound far from the listener); -Infinity skips it. */
  play(name: string, offsetDb = 0, caption = true, captionAs = name): PlayResult | undefined {
    if (!this.player || this.ctx?.state !== "running" || offsetDb === -Infinity) return;
    if (!this.openingSpectator && !name.startsWith("vo_")) offsetDb += this.fadeDb(); // the match fades in; the announcer never does
    const played = this.player.play(name, undefined, offsetDb);
    if (name.startsWith("vo_tutorial_")) this.desk.occupy(performance.now() / 1000, this.duration(name));
    for (const layer of LAYERS[name] ?? []) this.player.play(layer, undefined, offsetDb); // no caption: the key's covers it
    // sound captions (Settings: access.captions_sfx, off by default; SOP-20), throttled per sound
    const now = performance.now();
    if (caption && now - (this.captionAt.get(captionAs) ?? -1e9) >= CAPTION_EVERY * 1000) { // your own body needs none
      this.captionAt.set(captionAs, now);
      shell.subtitles.caption(captionAs);
    }
    return played;
  }

  /** A launch, small or large by its speed (m/s). Captioned as the whistle whichever takes play. */
  yeet(speed: number, offsetDb = 0): void {
    this.play(launchEvent(speed, (name) => name in LAUNCH_EVENTS), offsetDb, true, "whistle");
  }

  /**
   * Offers Rex a line ("knockout"; a recorded variant is picked). He says it when the pecking order lets him, which
   * may be never. Returns its length in seconds, or 0 if there is no such line or he said it too recently.
   */
  say(id: string): number {
    const pick = pickVariant(id, (variant) => this.has(`vo_${variant}`), Math.random());
    if (!pick || !this.desk.offer(id, performance.now() / 1000)) return 0;
    this.deskPicks.set(id, pick);
    return this.duration(`vo_${pick}`);
  }

  /** Starts the line that is due. update() does this; screens that skip update() (replays) call it themselves. */
  pumpAnnouncer(): void {
    const now = performance.now() / 1000;
    const next = this.desk.next(now);
    const pick = next && this.deskPicks.get(next.id);
    if (!next || !pick) return;
    if (next.cut && this.rexVoice !== null) this.player?.stop(this.rexVoice);
    const played = this.play(`vo_${pick}`);
    this.rexVoice = played?.result === "played" ? played.voice : null;
    this.desk.started(next.id, now, this.duration(`vo_${pick}`)); // timed even when muted: captions keep the order
    shell.subtitles.say(`announcer.${pick}`, { typewriter: false });
  }

  /** Takes back lines still waiting that no longer apply. */
  dropLines(match?: (id: string) => boolean): void {
    this.desk.drop(match);
  }

  /** Rex is talking or about to: barks wait for him. */
  announcing(): boolean {
    return this.desk.busy(performance.now() / 1000);
  }

  /** Plays an operator bark at the operator's pitch; returns its length in seconds (0: nothing played). */
  /** Starts loading a bark voice's clips (once); until they land, that voice's barks stay silent. */
  /** Loads another device's tutorial takes (the player switched device mid-tutorial). */
  wantTutorialVoices(device: VoiceDevice): void {
    if (this.tutorialDevices.has(device)) return;
    this.tutorialDevices.add(device);
    const buffers = this.buffers;
    void loadTutorialVoices(device, "high").then((clips) => {
      if (this.buffers === buffers) Object.assign(buffers, clips);
    }, () => this.tutorialDevices.delete(device));
  }
  private readonly tutorialDevices = new Set<VoiceDevice>();

  wantVoice(voice: string): void {
    if (this.voices.has(voice)) return;
    const buffers = this.buffers;
    this.voices.set(voice, false);
    void loadSounds(`barks:${voice}`, barkFiles(voice)).then((clips) => {
      if (this.buffers !== buffers) return; // the world moved on; the cache keeps the decode for the next one
      Object.assign(buffers, clips);
      this.voices.set(voice, true);
    }, () => this.voices.delete(voice));
  }

  bark(name: string, offsetDb: number, rate: number): number {
    const voice = barkVoiceOf(name);
    if (!voice || !this.voices.get(voice)) return 0;
    if (!this.player || this.ctx?.state !== "running" || offsetDb === -Infinity) return 0;
    const played = this.player.play(name, undefined, offsetDb, rate);
    if (played.result !== "played") return 0;
    return (this.buffers[barkEvents[name].files[played.variant]]?.duration ?? 0) / rate;
  }

  /** Seconds the event's first file lasts (0 if unknown): voice lines said in a row wait for each other. */
  duration(name: string): number {
    const f = (EVENTS.events[name] ?? tutorialEvents[name])?.files[0];
    return f ? this.buffers[f]?.duration ?? 0 : 0;
  }

  /** True once the browser lets this context play (after a click or key press). */
  isRunning(): boolean {
    return this.ctx?.state === "running";
  }

  /** A personal stamp's line. Headshot and Bashed fall back to the browser's speech if they were never recorded. */
  rex(id: "headshot" | "bashed" | "bonked"): void {
    if (this.say(id) > 0 || id === "bonked" || pickVariant(id, (variant) => this.has(`vo_${variant}`), 0)) return;
    shell.subtitles.say(`announcer.${id}`, { typewriter: false });
    if (typeof speechSynthesis !== "undefined" && !speechSynthesis.speaking && shell.volume("voice") > 0) {
      const line = new SpeechSynthesisUtterance(id === "headshot" ? "Headshot!" : "Bashed!");
      line.lang = "en";
      line.pitch = 0.8;
      line.volume = shell.volume("voice");
      speechSynthesis.speak(line);
    }
  }

  /** True if the events file has this sound (voice lines exist only once they are recorded or generated). */
  has(name: string): boolean {
    return name in EVENTS.events || name in tutorialEvents && Boolean(this.buffers[tutorialEvents[name].files[0]]);
  }

  private fuseStarted = false;
  private fusePulse = 0;
  private fuseNoise: AudioBuffer | null = null;
  private fuseTone(frequency: number, volume: number, length: number, type: OscillatorType): void {
    const ctx = this.ctx;
    if (ctx?.state !== "running") return;
    const { master, sfx } = shell.settings.audio;
    if (master * sfx === 0) return;
    const tone = ctx.createOscillator(), gain = ctx.createGain();
    const now = ctx.currentTime;
    tone.type = type;
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0001, volume * master * sfx), now + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, now + length);
    tone.connect(gain).connect(ctx.destination);
    tone.start(now);
    tone.stop(now + length);
    tone.onended = () => { tone.disconnect(); gain.disconnect(); };
  }

  private crackleFuse(progress: number): void {
    const ctx = this.ctx;
    if (ctx?.state !== "running") return;
    const { master, sfx } = shell.settings.audio;
    if (master * sfx === 0) return;
    if (!this.fuseNoise) {
      this.fuseNoise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .1), ctx.sampleRate);
      const samples = this.fuseNoise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const now = ctx.currentTime;
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.fuseNoise;
    filter.type = "bandpass";
    filter.frequency.value = 2600 + 1000 * progress;
    gain.gain.setValueAtTime(Math.max(.0001, (.025 + .15 * progress) * master * sfx), now);
    gain.gain.exponentialRampToValueAtTime(.0001, now + .1);
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }

  grenadeFuse(dt: number, progress?: number): void {
    if (progress === undefined) { this.fuseStarted = false; this.fusePulse = 0; return; }
    if (!this.fuseStarted) {
      this.fuseTone(510, .13, .055, "square");
      this.fuseStarted = true;
    }
    this.fusePulse -= dt;
    if (this.fusePulse <= 0) {
      const fizz = Math.min(1, progress);
      this.crackleFuse(fizz);
      this.fusePulse = .15 - .075 * fizz;
    }
  }

  /**
   * Holds a looping event (its first file) at db while it is wanted; -Infinity fades it out and stops it. Call it
   * every frame with the level you want: it glides there, so callers need not track whether it is on.
   */
  loop(name: string, db: number, bus?: string, buffer?: AudioBuffer): void {
    const ctx = this.ctx;
    if (!ctx || !this.player || ctx.state !== "running") return;
    let l = this.loops.get(name);
    if (!l) {
      if (db === -Infinity) return;
      const ev = (EVENTS.events as EventsFile["events"])[name];
      const buf = buffer ?? (ev && this.buffers[ev.files[0]]);
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.player.bus(bus ?? ev?.bus ?? "sfx"));
      src.start();
      l = { src, gain };
      this.loops.set(name, l);
    }
    const now = ctx.currentTime;
    if (db === -Infinity) {
      l.gain.gain.setTargetAtTime(0, now, 0.15);
      l.src.stop(now + 0.8);
      this.loops.delete(name);
      return;
    }
    l.gain.gain.setTargetAtTime(dbToGain(db + this.fadeDb()), now, name === "ambience" ? ambienceJson.fade_in_s / 3 : 0.12);
  }

  warnLowHealth(dt: number, health: number): void {
    // the heartbeat (a soundboard pick) runs under the warning beeps while you are hurt, louder when critical
    this.loop("heartbeat", health <= 0 || health > 0.5 ? -Infinity : health <= 0.25 ? -3 : -12);
    if (health <= 0 || health > 0.5) {
      this.healthWarningIn = 0;
      this.healthCritical = false;
      return;
    }
    const critical = health <= 0.25;
    const worsened = critical && !this.healthCritical;
    this.healthCritical = critical;
    this.healthWarningIn -= dt;
    if (this.healthWarningIn > 0 && !worsened) return;
    this.play("low_health", critical ? 0 : -8);
    this.healthWarningIn = critical ? 1.25 : 2.5;
  }

  update(sliders: AudioSliders): void {
    if (!this.player) return;
    this.player.applySettings(sliders);
    if (this.ambience) this.loop("ambience", ambienceJson.db, "ambience", this.ambience);
    if (this.introLevel && this.ctx?.state === "running") { this.say(`map_${this.introLevel}`); this.introLevel = null; }
    this.pumpAnnouncer();
    this.player.update();
  }

  dispose(): void {
    this.loops.clear();
    this.ambience = null;
    void this.ctx?.close();
    this.ctx = null;
    this.player = null;
    this.music = null;
    this.musicGate = null;
  }
}
