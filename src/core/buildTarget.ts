// ---------------------------------------------------------------------------
// buildTarget.ts
// Purpose : Which site this build is for. `python tools/dev.py build --target opengame` (opengame.json's build
//           command) sets VITE_TARGET=opengame; GitHub Pages and dev builds have no target. Vite replaces the value at
//           build time, so a branch for the other target is dropped from the bundle.
// Usage   : import { OPENGAME, pageFullscreen } from "../core/buildTarget";
//           if (OPENGAME) { ...OpenGame-only behaviour... }
// Notes   : OpenGame frames the game and has its own fullscreen button, so the game's own fullscreen controls are
//           hidden there (2026-12-08 playtest: they did nothing inside the frame).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

/** True in the build uploaded to OpenGame (opengame.json). */
export const OPENGAME = import.meta.env.VITE_TARGET === "opengame";

/** Whether the game offers its own fullscreen controls: the browser allows it and the host site has none of its own. */
export function pageFullscreen(enabled: boolean): boolean {
  return enabled && !OPENGAME;
}
