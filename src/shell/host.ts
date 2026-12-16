// ---------------------------------------------------------------------------
// host.ts
// Purpose : What the shell needs from the renderer under it: start, pause, resume and stop a gameplay world, the
//           still picture behind the menus, the frame cap, the master volume and mono output, and a screenshot.
// Usage   : main.ts builds a host and hands it over:  shell.start(host)
//           web (Phaser 4): src/game/phaserHost.ts ; web-3d (Three.js): src/game/threeHost.ts
// Notes   : Every file of src/shell/ is the same in the web and web-3d overlays of the kit; only the host differs.
//           Keep the shell free of renderer imports, so a shell fix carries across by copying the file.
//           GameKey names the gameplay worlds the shell starts: "main" (Play) and "juice" (the juice demo).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

export type GameKey = "main" | "juice" | "tutorial";

export interface OnlineMenu {
  room: string;
  invite: string;
  preferences?: HTMLElement;
  openVoiceChat?: () => void;
  /** Text chat on or off for this player (chatPanel.ts); absent where there is no chat (offline, split screen). */
  chat?: { on: boolean; toggle: () => void; /** Players this one muted, each with a way to unmute. */ muted?: { name: string; unmute: () => void }[] };
  addLocal?: () => void;
  localPlayers?: { name: string; remove: () => void }[];
  /** The local split-screen join card (QR): shown now, and a toggle (a gamepad can hide it from the menu). */
  localQr?: { shown: boolean; toggle: () => void };
  /** Phone controllers on a shared screen (TvHost, couchGuard.ts): lock, waiting requests, and Kick (TV only). */
  couch?: CouchMenu;
}

/** The host's controls for phones joining a shared screen by its code (streamer protection). */
export interface CouchMenu {
  locked: boolean;
  toggleLock: () => void;
  requests: { id: number; name: string; allow: () => void; deny: () => void }[];
  /** Seated phones with Kick; absent where the screen already lists them with Remove (online split screen). */
  phones?: { name: string; kick: () => void }[];
}

export interface GameHost {
  onlineMenu?(): OnlineMenu | null;
  /** Starts world key: progress(0..1) while it loads, ready() once it is up and running. */
  start(key: GameKey, progress: (v: number) => void, ready: () => void): void;
  /** Optional: replaces the running world with key without a loading screen (the old one draws until the new is up). */
  swap?(key: GameKey, ready: () => void): void;
  /** Freezes world key on its last frame (pause menu, a screenshot). */
  pause(key: GameKey): void;
  resume(key: GameKey): void;
  /** Ends world key. Also called after a crash, so it must cope with a half-started world. */
  stop(key: GameKey): void;
  /** The still picture behind the title and menus: hidden while a world runs. */
  backdrop(show: boolean): void;
  /** Frames per second at most; 0 = as fast as the display refreshes. */
  frameCap(fps: number): void;
  videoPreset?(preset: import("../core/quality").VideoPreset): void;
  /** The renderer's own sound, if it has any: master volume 0..1 and mono output. */
  audio(master: number, mono: boolean): void;
  /** The frame on screen as a PNG data URL, or "" when the renderer cannot give one (F8 bug report). */
  snapshot(done: (png: string) => void): void;
}
