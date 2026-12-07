// ---------------------------------------------------------------------------
// titleIntro/index.ts
// Purpose : The animated title card: play it on a canvas that covers its parent, with sound.
// Usage   : const intro = await createTitleIntro(host);  await intro.play({ volume: 1 });  intro.remove();
//           seek(t) draws one moment without sound (previews, tests, the video export).
// Notes   : Browsers only allow sound after a click or key press: call play() from one.
// ---------------------------------------------------------------------------
import { TALL, WIDE } from "./layout";
import { loadScene } from "./render";
import { cueSheet, loadSounds, schedule, stingCues } from "./sound";
import { createStamp } from "./stamp";
import { STING, T } from "./timeline";

export interface TitleIntro {
  canvas: HTMLCanvasElement;
  /** Length in seconds. */
  end: number;
  /** Resolves when it has played, or when skip() ends it early. */
  play(opts?: { volume?: number }): Promise<void>;
  /** Jump to the finished title card. */
  skip(): void;
  seek(t: number): void;
  /** The soundtrack alone, rendered faster than real time (the video export). */
  renderAudio(): Promise<AudioBuffer>;
  remove(): void;
}

/** full: the 5 s card. sting: the 1.5 s promo cut. site: the sting with the web address shot into the screen. */
export type Cut = "full" | "sting" | "site";

/** tall: the 9:16 layout for phone-shaped promo videos. */
export async function createTitleIntro(host: HTMLElement, { cut = "full" as Cut, tall = false } = {}): Promise<TitleIntro> {
  const stage = tall ? TALL : WIDE;
  const scene = await loadScene(stage);
  const sting = cut !== "full";
  const stamp = cut === "site" ? await createStamp(stage.site) : undefined;
  const end = sting ? STING.end : T.end;
  const draw = !sting ? scene.draw : (c: CanvasRenderingContext2D, t: number) => {
    scene.drawSting(c, t);
    stamp?.(c, t - STING.shot);
  };
  const canvas = document.createElement("canvas");
  canvas.width = stage.w;
  canvas.height = stage.h;
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:" + (tall ? "contain" : "cover") + ";background:#0e0c0a";
  host.append(canvas);
  const ctx = canvas.getContext("2d")!;
  const cues = sting ? stingCues() : cueSheet(scene.run.impacts);
  let audio: AudioContext | undefined;
  let sounds: Map<string, AudioBuffer> | undefined;
  let stopSound = () => {};
  let frame = 0;
  let finish = () => {};
  let turn = 0; // a newer play() or skip() cancels one still waiting for its sounds
  draw(ctx, 0);

  const halt = () => {
    turn++;
    cancelAnimationFrame(frame);
    stopSound();
    stopSound = () => {};
    finish();
    finish = () => {};
  };

  return {
    canvas,
    end,
    async play(opts = {}) {
      halt();
      const mine = turn;
      const volume = opts.volume ?? 1;
      if (volume > 0) {
        audio ??= new AudioContext();
        const resumed = audio.resume(); // first, while the click that called us still counts
        sounds ??= await loadSounds(audio, cues);
        await resumed;
        if (mine !== turn) return;
        stopSound = schedule(audio, cues, sounds, volume, !sting);
      }
      const began = performance.now();
      await new Promise<void>((resolve) => {
        finish = resolve;
        const tick = () => {
          const t = (performance.now() - began) / 1000;
          draw(ctx, t);
          if (t < end) frame = requestAnimationFrame(tick);
          else resolve(); // the sound's tail rings on
        };
        tick();
      });
    },
    skip() {
      halt();
      draw(ctx, end);
    },
    seek(t) {
      draw(ctx, t);
    },
    async renderAudio() {
      const offline = new OfflineAudioContext(2, Math.ceil(48000 * end), 48000);
      schedule(offline, cues, await loadSounds(offline, cues), 1, !sting);
      return offline.startRendering();
    },
    remove() {
      halt();
      void audio?.close();
      canvas.remove();
    },
  };
}
