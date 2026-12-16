// ---------------------------------------------------------------------------
// launchSounds.ts
// Purpose : The yeet sound: a small or a large set of takes by launch speed. The takes include ElevenLabs audio,
//           which cannot sit as loose files in this public repo, so they are gitignored and listed by a manifest
//           that exists only on machines that have them. No manifest: no events, and the old whistle plays.
// Usage   : merge launchEvents() into the match's events and launchFiles into its files; play launchEvent(speed, has).
// ---------------------------------------------------------------------------
import json from "../../../data/launch_sounds.json";
import type { EventsFile } from "../../shell/audioPlayer";

type Size = "small" | "large";
type Manifest = Partial<Record<Size, string[]>>;

// a glob, not an import: a missing file is an empty result at build time, with no 404 at run time
const found = import.meta.glob<Manifest>("/public/assets/audio/sfx/private/yeet/manifest.json", { eager: true, import: "default" });

export function launchEvents(manifest: Manifest | undefined = Object.values(found)[0]): EventsFile["events"] {
  const out: EventsFile["events"] = {};
  for (const size of ["small", "large"] as const) {
    const files = manifest?.[size];
    if (files?.length) out[`yeet_${size}`] = { ...json.events[size], files } as EventsFile["events"][string];
  }
  return out;
}

export function launchEvent(speed: number, has: (name: string) => boolean): string {
  const name = speed >= json.large_from ? "yeet_large" : "yeet_small";
  return has(name) ? name : "whistle";
}
