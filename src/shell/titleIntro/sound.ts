// ---------------------------------------------------------------------------
// sound.ts
// Purpose : The intro's soundtrack, built from the game's own sound effects (already in public/assets/audio,
//           see docs/ASSET_LOG.md) plus a synthesized fire roar. cueSheet() is the list of what plays when;
//           schedule() puts it on any audio context, live or offline (the video export).
// ---------------------------------------------------------------------------
import type { Impact } from "./ragdoll";
import { rng, T } from "./timeline";

export interface Cue { at: number; file: string; gain: number; rate: number }

const ROOT = "assets/audio/sfx/";

export function cueSheet(impacts: readonly Impact[]): Cue[] {
  const cues: Cue[] = [];
  const add = (at: number, file: string, gain: number, rate = 1) => cues.push({ at, file, gain, rate });
  add(0, "fizz_1.wav", 0.7, 0.8);
  add(0.04, "whistle_1.wav", 0.35, 1.5);
  add(T.boom, "vinish/explosion_grenade.ogg", 1, 0.85);
  add(T.boom, "kaboom.wav", 0.9, 0.8);
  add(T.boom + 0.03, "vinish/explosion_cartoon.ogg", 0.7);
  add(T.boom + 0.12, "swish_1.wav", 0.6, 0.7);
  add(T.boom + 0.3, "ouch_1.wav", 0.5, 1.1);
  add(T.boom + 0.55, "ouch_2.wav", 0.4, 0.9);
  const thuds = ["thud_1.wav", "bonk_1.wav", "thud_2.wav", "vinish/body_fall.ogg", "bonk_2.wav"];
  let last = -1;
  let n = 0;
  for (const hit of impacts) {
    if (hit.kind === "thud" && hit.t - last > 0.07 && hit.t < T.getUp + 0.2) {
      add(hit.t, thuds[n % thuds.length]!, 0.25 + 0.45 * hit.power, 0.9 + (n % 3) * 0.12);
      last = hit.t;
      n++;
    } else if (hit.kind === "takeoff") {
      add(hit.t, hit.letter % 2 ? "wup_1.wav" : "wup_2.wav", 0.3, 0.85 + hit.letter * 0.05);
    } else if (hit.kind === "land") {
      add(hit.t, "popin.wav", 0.4, 0.8 + hit.letter * 0.07); // climbs like a scale as the word fills in
      add(hit.t, "thud_1.wav", 0.35, 1.2);
    }
  }
  add(T.barrel, "shotgun_break_close.wav", 0.9, 0.9);
  add(T.barrel + 0.17, "loaded.wav", 0.8);
  add(T.shot, "snake/shotgun_20g.ogg", 1);
  add(T.shot, "snake/sniper_308.ogg", 0.7, 0.85);
  add(T.shot, "boom_1.wav", 0.7, 0.9);
  return cues;
}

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
  const length = 2.2;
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
  gain.gain.exponentialRampToValueAtTime(0.9, start + 0.06);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  src.connect(filter).connect(gain).connect(out);
  src.start(start);
  return src;
}

/** Schedule the whole soundtrack from now; returns a stop function. */
export function schedule(ctx: BaseAudioContext, cues: readonly Cue[], sounds: Map<string, AudioBuffer>, volume: number): () => void {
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
    src.connect(gain).connect(limiter);
    src.start(start + cue.at);
    sources.push(src);
  }
  sources.push(roar(ctx, limiter, start + T.boom));
  return () => {
    for (const s of sources) s.stop();
    master.disconnect();
  };
}
