// ---------------------------------------------------------------------------
// tutorialVoice.ts
// Purpose : Picks which of Rex's takes of a tutorial line to play, so the spoken buttons match the device in hand.
// Usage   : tutorialTake("heal", voiceDevice(touch, lastDevice, glyphs), has, rebound) -> "heal.ps"
// Notes   : Takes are <cue>.kbm / .pad (Xbox letters) / .ps / .touch; the plain <cue> names no button and is the
//           fallback. Wording per device: docs/audio/TUTORIAL_SCRIPT.md.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
export type VoiceDevice = "kbm" | "xbox" | "playstation" | "pad" | "touch";

/** lastDevice is input's ("keyboard", "mouse", "pad_xbox" ...); glyphs is the button-icon setting. */
export function voiceDevice(touch: boolean, lastDevice: string, glyphs: string): VoiceDevice {
  if (!lastDevice.startsWith("pad")) return touch ? "touch" : "kbm";
  const set = glyphs === "xbox" || glyphs === "playstation" || glyphs === "generic" ? glyphs : lastDevice.slice(4);
  return set === "xbox" || set === "playstation" ? set : "pad";
}

export function tutorialTake(cue: string, device: VoiceDevice, has: (id: string) => boolean, rebound = false): string {
  // The strafe keys are the only buttons Rex names that a player can change.
  if (cue === "reaper-cartwheel" && device === "kbm" && rebound) return cue;
  // A pad of unknown make: skip lines that name face-button letters (those are the ones with a .ps take).
  if (device === "pad" && has(`${cue}.ps`)) return cue;
  const suffix = device === "xbox" || device === "pad" ? "pad" : device === "playstation" ? "ps" : device;
  const takes = device === "playstation" ? [`${cue}.ps`, `${cue}.pad`] : [`${cue}.${suffix}`];
  return takes.find(has) ?? cue;
}
