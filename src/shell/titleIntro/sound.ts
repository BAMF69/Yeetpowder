// ---------------------------------------------------------------------------
// sound.ts
// Purpose : The intro's soundtrack, built from the game's own sound effects and Rex's welcome line (already in
//           public/assets/audio, see docs/ASSET_LOG.md) plus a synthesized fire roar. cueSheet() is the list of what plays when;
//           schedule() puts it on any audio context, live or offline (the video export).
// ---------------------------------------------------------------------------
import type { Impact } from "./ragdoll";
import { rng, STING, T } from "./timeline";

export interface Cue {
  at: number;
  file: string;
  gain: number;
  rate: number;
  /** Seconds into the file to start from. */
  from?: number;
  /** Drop to this share of gain from this time on, so a voice can be heard over the tail. */
  duck?: { at: number; to: number };
}

const ROOT = "assets/audio/";

/** Rex's 2.1 s "Welcome to YEETPOWDER!" (A-0030) ends as the gun fires. Nothing else plays loud under it. */
export const WELCOME = { at: 2.12, file: "vo/announcer_welcome.mp3" };

/** Kept sparse on purpose (playtest note: the first mix was chaotic): fuse, blast, a few flops, Rex, click, bang. */
export function cueSheet(impacts: readonly Impact[]): Cue[] {
  const cues: Cue[] = [];
  const add = (at: number, file: string, gain: number, rate = 1) => cues.push({ at, file, gain, rate });
  add(0, "sfx/fizz_1.wav", 0.5, 0.8);
  add(T.boom, "sfx/vinish/explosion_grenade.ogg", 1, 0.85);
  let last = -1;
  let flops = 0;
  for (const hit of impacts) { // the first few letters hitting the floor, well apart
    if (flops === 3 || hit.kind !== "thud" || hit.t < T.boom + 0.6 || hit.t > WELCOME.at - 0.15 || hit.t - last < 0.22) continue;
    add(hit.t, "sfx/thud_1.wav", 0.45 - flops * 0.08, 0.9);
    last = hit.t;
    flops++;
  }
  add(WELCOME.at, WELCOME.file, 1);
  add(T.barrel + 0.1, "sfx/loaded.wav", 0.35);
  add(T.shot, "sfx/snake/shotgun_20g.ogg", 1);
  add(T.shot, "sfx/boom_1.wav", 0.55, 0.9);
  return cues;
}

/** "Yeetpowder!" alone: where the word starts inside the welcome line, and how long it lasts. */
export const NAME = { from: 1.03, length: 1.05 };

/** The 1.5 s cut: the gunshot, then Rex says the name over its tail. */
export function stingCues(): Cue[] {
  const duck = { at: NAME_AT, to: 0.3 };
  return [
    { at: STING.shot, file: "sfx/snake/shotgun_20g.ogg", gain: 1, rate: 1, duck },
    { at: STING.shot, file: "sfx/boom_1.wav", gain: 0.55, rate: 0.9, duck },
    { at: NAME_AT, file: WELCOME.file, gain: 1, rate: 1, from: NAME.from },
  ];
}

const NAME_AT = STING.shot + 0.12;

export async function loadSounds(ctx: BaseAudioContext, cues: readonly Cue[]): Promise<Map<string, AudioBuffer>> {
  const files = [...new Set(cues.map((c) => c.file))];
  const loaded = await Promise.all(files.map(async (file) => {
    try {
      const res = await fetch(new URL(ROOT + file, document.baseURI));
      if (!res.ok) throw new Error("HTTP " + res.status);
      return [file, await ctx.decodeAudioData(await res.arrayBuffer())] as const;
    } catch (err) {
      console.warn("title intro: sound " + file + " did not load", err);
      return null;
    }
  }));
  return new Map(loaded.filter((e) => e !== null));
}

/** Filtered noise: the rolling roar behind the fireball. */
function roar(ctx: BaseAudioContext, out: AudioNode, start: number): AudioBufferSourceNode {
  const length = 1.6; // gone before Rex speaks
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rand = rng(23);
  let brown = 0;
  for (let i = 0; i < data.length; i++) {
    brown = (brown + (rand() * 2 - 1) * 0.06) * 0.996;
    data[i] = brown * (0.75 + 0.25 * Math.sin((i / ctx.sampleRate) * 31));
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(1400, start);
  filter.frequency.exponentialRampToValueAtTime(180, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.6, start + 0.06);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  src.connect(filter).connect(gain).connect(out);
  src.start(start);
  return src;
}

/** Schedule the whole soundtrack from now; returns a stop function. */
export function schedule(ctx: BaseAudioContext, cues: readonly Cue[], sounds: Map<string, AudioBuffer>, volume: number,
  fire = true): () => void {
  const start = ctx.currentTime;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8;
  limiter.knee.value = 4;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.18;
  const master = ctx.createGain();
  master.gain.value = volume * 0.75;
  limiter.connect(master).connect(ctx.destination);
  const sources: AudioBufferSourceNode[] = [];
  for (const cue of cues) {
    const buffer = sounds.get(cue.file);
    if (!buffer) continue;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = cue.rate;
    const gain = ctx.createGain();
    gain.gain.value = cue.gain;
    if (cue.from) { // cutting into a file mid-sound: a 15 ms fade-in hides the edge
      gain.gain.setValueAtTime(0, start + cue.at);
      gain.gain.linearRampToValueAtTime(cue.gain, start + cue.at + 0.015);
    }
    if (cue.duck) {
      gain.gain.setValueAtTime(cue.gain, start + cue.duck.at);
      gain.gain.linearRampToValueAtTime(cue.gain * cue.duck.to, start + cue.duck.at + 0.08);
    }
    src.connect(gain).connect(limiter);
    src.start(start + cue.at, cue.from ?? 0);
    sources.push(src);
  }
  if (fire) sources.push(roar(ctx, limiter, start + T.boom));
  return () => {
    for (const s of sources) s.stop();
    master.disconnect();
  };
}
