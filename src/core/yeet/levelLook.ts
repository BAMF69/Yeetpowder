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
// Junkyard: a hazy, dusty late afternoon (board 01): a warm amber sun, pale dusty sky, tan haze that thickens the distance.
LOOKS.junkyard = {
  background: "#bfc4bf",
  fog: { colour: "#d6c6a6", near: 55, far: 230 },
  hemi: { sky: "#d8d4c4", ground: "#5a4634", intensity: 1.05 },
  sun: { colour: "#ffdca8", intensity: 2.5, position: [48, 44, 30] },
  sky: { top: "#6d9bc0", mid: "#b8c6c8", horizon: "#d6c6a6", glow: "#ffe0b0", cloud: "#f2e6d2" },
};
LOOKS["junkyard-party"] = LOOKS.junkyard;
// Coliseum: hot, bleached midday (board 02): a high white-gold sun (short, hard shadows), a pale washed-out sky and a
// sandy haze at the horizon.
// Industrial yard (no board of its own, Claude's pick): a cool, hazy overcast day over concrete and steel, a softer sun
// and more sky light so the shadows stay shallow and the steel reads blue-grey.
LOOKS.industrial = {
  background: "#aab6bf",
  fog: { colour: "#c0c7c9", near: 60, far: 250 },
  hemi: { sky: "#cfd8e0", ground: "#4e4a44", intensity: 1.2 },
  sun: { colour: "#eef0f2", intensity: 2.3, position: [38, 56, -22] },
  sky: { top: "#7d92a6", mid: "#aab7c0", horizon: "#c0c7c9", glow: "#f4f0e4", cloud: "#e8ecf0" },
};
LOOKS["industrial-party"] = LOOKS.industrial;
LOOKS.coliseum = {
  background: "#cfe0ea",
  fog: { colour: "#e4d6b8", near: 70, far: 280 },
  hemi: { sky: "#e6e2d2", ground: "#6b5640", intensity: 1.0 },
  sun: { colour: "#fff0d0", intensity: 2.8, position: [22, 72, 16] },
  sky: { top: "#7fb0d4", mid: "#c4d8e2", horizon: "#e4d6b8", glow: "#fff0c8", cloud: "#fff8ec" },
};

// Dusk Compound (key art "dusk compound"): the sun just above the mountains, a violet sky going orange at the horizon.
// The violet sky light keeps shadows readable; the lamps (dressing.ts) do the rest.
LOOKS.compound = {
  background: "#7a5480",
  fog: { colour: "#d98f6c", near: 75, far: 420 },
  hemi: { sky: "#b3a9da", ground: "#86706a", intensity: 2.5 },
  sun: { colour: "#ff9a5a", intensity: 2.4, position: [62, 24, -34] },
  sky: { top: "#2b2a58", mid: "#8d5a88", horizon: "#d98f6c", glow: "#ffc583", cloud: "#f3a78e" },
};

/** The look for a level id; anything unlisted gets the default outdoor look. */
export function levelLookFor(id: string): LevelLook {
  return { ...DEFAULT_OUTDOOR, ...LOOKS[id] };
}

/**
 * True when `pos` is under a roof: inside a ceiling box's footprint and below it (the industrial hall). There the haze and
 * the sky are switched off (BAMF69, 2026-12-12: the clouds and fog showed inside the building).
 */
export function underRoof(boxes: readonly { kind: string; min: { x: number; y: number; z: number }; max: { x: number; z: number } }[], pos: { x: number; y: number; z: number }): boolean {
  return boxes.some((b) => b.kind === "ceiling" && pos.x >= b.min.x && pos.x <= b.max.x && pos.z >= b.min.z && pos.z <= b.max.z && pos.y < b.min.y);
}
