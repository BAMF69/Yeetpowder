// ---------------------------------------------------------------------------
// replaySounds.ts
// Purpose : The sounds of a "Yeet of the match" replay: each recorded moment (src/net/highlight.ts ReplaySound)
//           to the sound events the live game plays for it, so the replay sounds like the match did.
// Usage   : cinema.onSound = (s, at) => { for (const name of replaySoundNames(s)) sound.play(name, db) }
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import type { ReplaySound } from "../../net/highlight";
import type { WeaponId } from "../../core/yeet/tuning";

const SHOT: Record<WeaponId, string> = {
  shield: "bonk", pistol: "pea", shotgun: "boom", sniper: "krak", copter: "brrt", reaper: "krak", sakura: "revolver",
  rocket: "lob", grenade: "lob", axe: "lob",
};

/** Sound event names for one recorded moment (empty: it makes no sound). */
export function replaySoundNames(s: ReplaySound): string[] {
  switch (s.type) {
    case "fire": return s.weapon ? [SHOT[s.weapon]] : [];
    case "bonk": return ["bonk"];
    case "yeet": return ["whistle"];
    case "crash": case "yeetreap": case "explode": return ["kaboom"];
    case "slash": case "ultraslash": case "grenadeSlash": return ["swish"];
    case "pvpDown": return ["ko", "crowd_cheer"];
    default: return [];
  }
}
