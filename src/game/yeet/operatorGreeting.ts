// ---------------------------------------------------------------------------
// operatorGreeting.ts
// Purpose : Picking an operator in the menu plays one of that operator's spawn lines, in their voice and pitch.
// Usage   : shell.voice(`operator:${id}`) from the operator pickers; menuVoice.ts passes it on to here.
// Notes   : Browsing is fast: a new pick cuts the last greeting, and only the newest pick is said once the clips
//           have loaded. One of the two takes plays. ?barks=off mutes it like every other bark.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { Log } from "../../core/log";
import type { OperatorId } from "../../net/profile";
import { shell } from "../../shell/app";
import { barkEvent, barkPitch, voiceOf } from "./barkData";
import { YeetSound } from "./sound";

const sound = new YeetSound();
let loading: Promise<void> | null = null;
let latest = 0;

export function greet(operator: OperatorId): void {
  const voice = voiceOf(operator);
  const pick = ++latest;
  if (!voice || shell.params.get("barks") === "off" || shell.volume("voice") <= 0) return;
  loading ??= sound.loadGreetings();
  // resume now, inside the click or key press, not after the download
  void Promise.all([loading, sound.resume(false)])
    .then(() => {
      if (pick !== latest) return; // the player has already moved on
      sound.update(shell.settings.audio);
      sound.greet(barkEvent(voice, "spawn"), barkPitch(voice, operator));
      Log.debug("bark", `greeting ${operator}`);
    })
    .catch((err) => Log.warn("audio", `operator greeting did not load: ${String(err)}`));
}

// ---------------------------------------------------------------------------
// End of operatorGreeting.ts
// ---------------------------------------------------------------------------
