// ---------------------------------------------------------------------------
// onTitle.ts
// Purpose : The animated title card on the game's title screen: silent (the version with sound is for video
//           promos, BAMF69 2026-12-07), once per page load, skippable.
// Usage   : const run = titleIntroRun(wanted, { visible, done });
//           run.mount(root) on every render of the title screen; run.skip() on a press; run.stop() on leave.
// Pseudocode: bare metal -> load pieces -> play -> finished card; a press, a screen opened on top or a load
//             failure jumps straight to the finished card.
// ---------------------------------------------------------------------------
import { Log } from "../../core/log";
import { createTitleIntro, type TitleIntro } from "./index";

export const PLATE_ART = "assets/ui/intro/plate.webp";

/** No intro for scripted runs (screenshots must hold still) or for players who asked for less motion. */
export function introWanted(drive: unknown, reduceMotion: boolean, systemReduceMotion: boolean): boolean {
  return !drive && !reduceMotion && !systemReduceMotion;
}

export interface TitleIntroRun {
  /** True until the finished card is up. */
  readonly running: boolean;
  /** Puts the intro's layer behind the screen's content (again after a re-render). */
  mount(root: HTMLElement): void;
  /** Jumps to the finished card; true when there was something to skip. */
  skip(): boolean;
  stop(): void;
}

export interface TitleIntroHooks {
  /** Is the title still the screen in front? (Deep links open another screen on top at once.) */
  visible(): boolean;
  /** The finished card should be shown: art, prompt. */
  done(): void;
}

export function titleIntroRun(wanted: boolean, hooks: TitleIntroHooks): TitleIntroRun {
  const layer = document.createElement("div");
  layer.style.cssText = "position:absolute;inset:0;overflow:hidden";
  let running = wanted;
  let started = false;
  let intro: TitleIntro | undefined;

  const end = (): void => {
    if (!running) return;
    running = false;
    intro?.remove();
    intro = undefined;
    layer.remove();
    hooks.done();
  };

  const start = async (): Promise<void> => {
    try {
      const made = await createTitleIntro(layer);
      if (!running || !hooks.visible()) { made.remove(); end(); return; }
      intro = made;
      await made.play({ volume: 0 });
    } catch (err) {
      Log.warn("core", `title intro skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
    end();
  };

  return {
    get running() { return running; },
    mount(root) {
      if (!running) return;
      root.append(layer);
      if (!started) { started = true; void start(); }
    },
    skip() {
      if (!running) return false;
      end();
      return true;
    },
    stop() { end(); },
  };
}
