// ---------------------------------------------------------------------------
// menuVoice.ts
// Purpose : The announcer on the front end (docs/audio/ANNOUNCER_SCRIPT.md section 1): "Welcome to YEETPOWDER!"
//           on the title card, "Let's go!" on Play, "Strap in." on the loading screen.
// Usage   : main.ts sets shell.voice = (id) => menuVoice.say(id) (the shell imports no game code); screens call
//           shell.voice("title_card" | "menu_play" | "loading").
// Notes   : Its own YeetSound, so it plays before any world exists; the decoded files are shared (preloadSounds).
//           Browsers keep audio off until a click or key press: a title card shown before one waits for the first
//           press and plays then, so the welcome is never lost. One line at a time; a line asked for while another
//           plays queues behind it (Play then loading), at most two waiting.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { pickVariant } from "../../core/announcerCues";
import { shell } from "../../shell/app";
import { YeetSound } from "./sound";

/** Seconds of silence between lines said in a row. */
const LINE_GAP = 0.25;
/** "Yeet... POWDER!" replaces the welcome this often (the script: 1 in 4). */
const TITLE_ALT_CHANCE = 0.25;
/** Seconds after a loading line in which another loading screen stays quiet. */
const LOADING_ONCE = 20;

class MenuVoice {
  private sound: YeetSound | null = null;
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
    if (cue === "loading") {
      // one loading line per load: clicking through the spectator match into a match shows two loading screens
      const now = performance.now();
      if (now - this.loadingAt < LOADING_ONCE * 1000) return;
      this.loadingAt = now;
    }
    void this.ready().then(() => this.queue(cue));
  }

  private titleCard(): void {
    void this.ready().then(() => {
      if (this.running()) { this.titleLines(); return; }
      if (this.titlePending) return;
      this.titlePending = true; // audio is still locked: say it on the first press
      const unlock = () => {
        window.removeEventListener("pointerdown", unlock, true);
        window.removeEventListener("keydown", unlock, true);
        this.sound?.resume(false);
        window.setTimeout(() => { this.titlePending = false; this.titleLines(); }, 60);
      };
      window.addEventListener("pointerdown", unlock, true);
      window.addEventListener("keydown", unlock, true);
    });
  }

  private titleLines(): void {
    this.queue(Math.random() < TITLE_ALT_CHANCE ? "title_alt" : "welcome"); // no tagline (BAMF69 2026-11-30)
  }

  private running(): boolean {
    this.sound?.resume(false);
    return this.sound?.isRunning() ?? false;
  }

  private queue(id: string): void {
    const s = this.sound;
    if (!s) return;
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
    window.setTimeout(() => { this.waiting--; this.play(pick); }, at - now);
  }

  private play(pick: string): void {
    const s = this.sound;
    if (!s || shell.volume("voice") <= 0) return;
    s.update(shell.settings.audio);
    s.play(`vo_${pick}`);
    shell.subtitles.say(`announcer.${pick}`, { typewriter: false });
  }

  private ready(): Promise<void> {
    if (!this.loading) {
      const s = new YeetSound();
      this.loading = s.load().then(() => { this.sound = s; }, () => {});
    }
    return this.loading;
  }
}

export const menuVoice = new MenuVoice();
