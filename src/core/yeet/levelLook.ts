// ---------------------------------------------------------------------------
// levelLook.ts
// Purpose : The light, haze and sky of each outdoor level, as data: one place to tune a level's time of day.
//           Both worlds (YeetWorld for solo and rooms, ArenaWorld for couch and spectators) read it.
// Usage   : const look = levelLookFor(level.id); look.sun.colour, look.fog.colour ... (no three import: strings and numbers)
// Notes   : Levels not listed get DEFAULT_OUTDOOR, which is exactly what every outdoor level used before 2026-12-12,
//           so adding a level here changes only that level. `sky` null keeps the flat sky colour; with a spec, surroundings.ts
//           draws a gradient dome whose horizon colour equals the fog colour (so the haze melts into the sky) and a warm glow
//           round the sun. Targets are written from BAMF69's mood boards (docs/concept/level-moodboards/).
//           Shark Island: low golden sun, long shadows, deep blue sky fading to a pale teal haze (board 05).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-12
// ---------------------------------------------------------------------------

export interface LevelLook {
  /** Flat sky colour behind everything (also what shows if the sky dome is off). */
  background: string;
  fog: { colour: string; near: number; far: number };
  hemi: { sky: string; ground: string; intensity: number };
  /** `position` is where the sun stands (the world's lighting aims it at the origin): lower is a longer shadow. */
  sun: { colour: string; intensity: number; position: [number, number, number] };
  /** A gradient dome (top, middle, horizon, and the sun's glow), or null for the flat sky. */
  sky: { top: string; mid: string; horizon: string; glow: string; cloud: string } | null;
}

export const DEFAULT_OUTDOOR: LevelLook = {
  background: "#8ec5e8",
  fog: { colour: "#b8d8ec", near: 70, far: 260 },
  hemi: { sky: "#d6e2ef", ground: "#4a3f33", intensity: 1.05 },
  sun: { colour: "#f3f1e6", intensity: 2.3, position: [30, 60, 18] },
  sky: null,
};

const LOOKS: Record<string, Partial<LevelLook>> = {
  island: {
    background: "#6fc0d8",
    fog: { colour: "#cfe6df", near: 90, far: 300 },
    hemi: { sky: "#8fcfe0", ground: "#7a6544", intensity: 1.05 },
    sun: { colour: "#ffcf94", intensity: 2.6, position: [72, 36, 40] },
    sky: { top: "#2a7fb5", mid: "#6fc0d8", horizon: "#cfe6df", glow: "#ffd89a", cloud: "#fff3e0" },
  },
};
LOOKS["island-party"] = LOOKS.island;

/** The look for a level id; anything unlisted gets the default outdoor look. */
export function levelLookFor(id: string): LevelLook {
  return { ...DEFAULT_OUTDOOR, ...LOOKS[id] };
}
