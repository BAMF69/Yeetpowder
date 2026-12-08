// ---------------------------------------------------------------------------
// filmHook.ts
// Purpose : Capture-only hooks for trailer and sizzle-reel footage (opengame-capture): a host-stepped clock, a
//           scripted input/aim per fixed step, a director camera, and a log of every sound with its frame.
// Usage   : Dev server only, page opened with ?play&film. A capture script (tools/film/capture.mjs) sets
//           window.__film.script / .camera, then calls window.__film.step(dt) once per output frame and
//           screenshots after each step. window.__film.sounds lists [frame, eventName, offsetDb].
// Notes   : `film` is null in production builds (import.meta.env.DEV) and without ?film, so every hook is a
//           single null check and changes nothing for players.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import type * as THREE from "three";
import type { YeetInput, YeetSim } from "../../core/yeet/sim";

export interface FilmScriptStep {
  input?: Partial<YeetInput>;
  /** Absolute aim to set before this step. */
  aim?: { yaw: number; pitch: number };
}

export interface FilmControl {
  ready: boolean;
  /** True once the capture script owns the clock (the animation loop then draws nothing). */
  manual: boolean;
  /** Output frames stepped so far. */
  frame: number;
  /** Called once per fixed sim step while set; its input replaces the player's. */
  script: ((sim: YeetSim, t: number) => FilmScriptStep | null) | null;
  /** "first": the game's own view; "third": the body drawn and the camera handed to `camera`. */
  view: "first" | "third";
  /** Director camera, called after the game places its own (third view, or first to add moves). */
  camera: ((camera: THREE.PerspectiveCamera, sim: YeetSim, t: number) => void) | null;
  /** Stamp words to hold back, so a move's own name is not buried under the plain ones (screenshots). */
  mute: string[];
  /** Hide the HUD for a clean feed. */
  clean: boolean;
  sounds: [number, string, number][];
  /** Sim events in bot matches: [frame, type, who], for checking a take did what it was scripted to. */
  events: [number, string, string][];
  /** ?players=N: that many seats in the offline sim; seats 1.. are driven by `others` (a staged match). */
  players: number;
  /** ?nodummies: drop the level's target dummies from the set. */
  noDummies: boolean;
  /** Input and aim for seat j (1..) each fixed step. */
  others: ((sim: YeetSim, t: number, j: number) => FilmScriptStep | null) | null;
  /** Operator id per seat. */
  operators: string[];
  /** Set by the host: advance one output frame of dt seconds and draw it. */
  step: (dt: number) => void;
  /** Set by the world: the live sim, for setup from the capture script. */
  sim: YeetSim | null;
  /** Set by the world: helpers the capture script may call (give a weapon, show a viewmodel). */
  world: Record<string, (...args: never[]) => unknown>;
}

const params = import.meta.env.DEV && typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
const wanted = !!params?.has("film");

export const film: FilmControl | null = wanted
  ? {
    players: Number(params!.get("players") ?? 1), noDummies: params!.has("nodummies"), others: null, operators: [],
    ready: false, manual: false, frame: 0, script: null, view: "first", camera: null, clean: true, mute: [], sounds: [], events: [],
    step: () => { throw new Error("film: host not running yet"); }, sim: null, world: {},
  }
  : null;

if (film) (window as unknown as { __film: FilmControl }).__film = film;

// ---------------------------------------------------------------------------
// end of filmHook.ts
// ---------------------------------------------------------------------------
