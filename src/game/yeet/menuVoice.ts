// ---------------------------------------------------------------------------
// menuVoice.ts
// Purpose : The announcer on the front end (docs/audio/ANNOUNCER_SCRIPT.md section 1): "Welcome to YEETPOWDER!"
//           on the title card, "Let's go!" on Play, "Strap in." on the loading screen.
// Usage   : main.ts sets shell.voice = (id) => menuVoice.say(id) (the shell imports no game code); screens call
//           shell.voice("title_card" | "menu_play" | "loading"), and "operator:<id>" for the picked operator's
//           own greeting (operatorGreeting.ts).
// Notes   : Title audio and later menu cues load independently and share decoded assets with the world.
//           Browsers keep audio off until a click or key press: a title card shown before one waits for the first
//           press and plays then, so the welcome is never lost. One line at a time; a line asked for while another
//           plays queues behind it (Play then loading), at most two waiting.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { pickVariant } from "../../core/announcerCues";
import type { OperatorId } from "../../net/profile";
import { shell } from "../../shell/app";
import { greet } from "./operatorGreeting";
import { YeetSound } from "./sound";

/** Seconds of silence between lines said in a row. */
const LINE_GAP = 0.25;
/** "Yeet... POWDER!" replaces the welcome this often (the script: 1 in 4). */
const TITLE_ALT_CHANCE = 0.25;
/** Seconds after a loading line in which another loading screen stays quiet. */
const LOADING_ONCE = 20;

class MenuVoice {
  private readonly titleSound = new YeetSound();
  private readonly cueSound = new YeetSound();
  private titleLoading: Promise<void> | null = null;
  private loading: Promise<void> | null = null;
  private freeAt = 0;
  private waiting = 0;
  private titlePending = false;
  private loadingAt = -1e9;
  /** The variant each cue said last. */
  private readonly last = new Map<string, string>();

  /** A front-end cue: "title_card" plays the welcome; anything else is one line id. */
  say(cue: string): void {
    if (cue === "title_card") { this.titleCard(); return; }
    if (cue.startsWith("operator:")) { greet(cue.slice("operator:".length) as OperatorId); return; }
    if (cue === "loading") {
      // one loading line per load: clicking through the spectator match into a match shows two loading screens
      const now = performance.now();
      if (now - this.loadingAt < LOADING_ONCE * 1000) return;
      this.loadingAt = now;
    }
    this.loading ??= this.cueSound.loadMenu(false);
    void Promise.all([this.loading, this.cueSound.resume(false)])
      .then(() => this.queue(this.cueSound, cue))
      .catch((err) => console.warn("Menu cue did not load", err));
  }

  private titleCard(): void {
    if (this.titlePending) return;
    this.titlePending = true;
    const ready = this.titleLoading ??= this.titleSound.loadMenu(true);
    const unlock = () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      // Resume during the gesture even if the intro is still downloading.
      void Promise.all([ready, this.titleSound.resume()])
        .then(() => this.queue(this.titleSound, Math.random() < TITLE_ALT_CHANCE ? "title_alt" : "welcome"))
        .catch((err) => console.warn("Title audio did not load", err))
        .finally(() => { this.titlePending = false; });
    };
    if (this.titleSound.isRunning()) { unlock(); return; }
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
  }

  update(): void {
    if (!this.titleLoading) return;
    this.titleSound.setMusicAudible(!shell.scene && shell.topId !== "loading");
    this.titleSound.update(shell.settings.audio);
  }

  private queue(s: YeetSound, id: string): void {
    let pick = pickVariant(id, (v) => s.has(`vo_${v}`), Math.random());
    // never the same line twice in a row (loading screens come often); a few rolls find another
    for (let i = 0; i < 6 && pick && pick === this.last.get(id); i++) pick = pickVariant(id, (v) => s.has(`vo_${v}`), Math.random());
    if (!pick) return;
    this.last.set(id, pick);
    const now = performance.now();
    const at = Math.max(now, this.freeAt);
    if (at > now && this.waiting >= 2) return; // a pile-up of menu clicks: drop it
    this.freeAt = at + (s.duration(`vo_${pick}`) + LINE_GAP) * 1000; // the next line waits for this one to end
    this.waiting++;
    window.setTimeout(() => { this.waiting--; this.play(s, pick); }, at - now);
  }

  private play(s: YeetSound, pick: string): void {
    if (shell.volume("voice") <= 0) return;
    s.update(shell.settings.audio);
    s.play(`vo_${pick}`);
    shell.subtitles.say(`announcer.${pick}`, { typewriter: false });
  }

}

export const menuVoice = new MenuVoice();
