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
    case "shieldBash": return [s.hit ? "bonk" : "swish"];
    case "yeet": return ["whistle"];
    case "explode": return [s.how === "door" ? "door_smash" : "kaboom"];
    case "crash": case "yeetreap": return ["kaboom"];
    case "slash": case "ultraslash": case "grenadeSlash": return ["swish"];
    case "pvpDown": return ["ko", "crowd_cheer"];
    default: return [];
  }
}

export function replayReaction(s: ReplaySound): { stamp: string; cue?: string; impact?: boolean; priority?: number } | undefined {
  switch (s.type) {
    case "headshot": return { stamp: "HEADSHOT", cue: "headshot", priority: 2 };
    case "bonk": return s.how === "player" ? { stamp: "BONK!", cue: "bonked", impact: true, priority: 2 } : undefined;
    case "shieldBash": return s.charged ? { stamp: "BASHED!", cue: "bashed", priority: 3 } : undefined;
    case "yeet": return { stamp: "YEET!", cue: "big_air" };
    case "crash": return { stamp: "KABOOM!", cue: "kaboom" };
    case "heroLanding": return { stamp: "HERO LANDING!", cue: "hero_landing" };
    case "yeetSlam": return { stamp: "YEET SLAM!", cue: "yeet_slam" };
    case "overheat": return { stamp: "OVERYEATED!", cue: "overyeated" };
    case "finisher": return { stamp: "FINISHER!", cue: "finisher" };
    case "ultraslash": return { stamp: "ULTRASLASH!", cue: "ultraslash" };
    case "grenadeSlash": return { stamp: "GRENADE SLASH!", cue: "grenade_slash" };
    case "yeetreap": return { stamp: "YEETREAP!", cue: "yeetreap", priority: 3 };
    case "pvpDown": case "environmentDown":
      if (s.how === "bonk") return { stamp: "BONK!", cue: "bonked", impact: true, priority: 2 };
      if (s.how === "yeetreap") return { stamp: "YEETREAP!", cue: "yeetreap", priority: 3 };
      if (s.how === "shark") return { stamp: "SHARK ATTACK!", cue: "shark", priority: 2 };
      return { stamp: "KNOCKOUT!", cue: "knockout" };
    case "down": case "playerDown": return { stamp: "KNOCKOUT!", cue: "knockout" };
    default: return undefined;
  }
}
