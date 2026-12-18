// ---------------------------------------------------------------------------
// warmStart.ts
// Purpose : The landing page's warm start (BAMF69 2026-11-28): while the title screen waits for a key, the game
//           loads its shared art, sounds and textures and joins a Quick Play match as a SPECTATOR (no seat, so no
//           idle player in anyone's match). The first key or tap drops you into that match, watching, with the
//           join screen (the respawn screen's join mode, respawnScreen.ts); SPAWN there takes a real seat
//           (PartySession.claim), and the world reloads as a player in the same room.
// Usage   : startWarm(shell) once the title is up (app.ts); the title's first press: dropIn(shell)
// Notes   : Skipped for deep links and automation drives (they expect the plain menus), ?nowarm, and Save-Data /
//           2G connections (no background downloads for visitors who may only look). A visitor who opens the menu
//           instead of pressing on the title keeps the cached art, so every menu path starts faster too; the
//           spectator connection is closed then (cancelWarm). Debug: WARM_* lines on the "net" log channel.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import { Log } from "../core/log";
import { roomLevel } from "../net/roomOptions";
import type { Shell } from "../shell/app";
import { loadMeshyArt } from "./yeet/meshyArt";
import { loadOperatorArt } from "./yeet/operatorArt";
import { sceneryFiles } from "./yeet/scenery";
import { loadTutorialVoices, preloadSounds } from "./yeet/sound";
import { voiceDevice } from "../core/yeet/tutorialVoice";
import { TouchControls } from "./touchControls";
import { loadTerrainTextures } from "./yeet/terrainMaterials";
import { loadVinishVfx } from "./yeet/vinishVfx";
import { localProfile } from "./playerProfile";
import { prepareParty, watchQuick, type PartySession } from "./net/partySession";
import { warmWanted, type WarmEnv } from "../core/warmRules";
import { prefetchFiles, warmFileUrls } from "./prefetch";

interface Warm {
  controller: AbortController;
  session: Promise<PartySession | null>;
  taken: boolean;
  started: number;
}
let warm: Warm | null = null;
/** True once the title's first press has been used for a drop-in (later visits to the title open the menu). */
let used = false;

function env(shell: Shell): WarmEnv {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return { params: shell.params, saveData: c?.saveData, effectiveType: c?.effectiveType, automated: navigator.webdriver };
}

let prefetched = false;

/**
 * The title intro has started: download the warm start's files into the HTTP cache now, without decoding them
 * (prefetch.ts), so startWarm (after the intro) finds them there. Same rules as the warm start itself.
 */
export function prefetchWarm(shell: Shell): void {
  if (prefetched || warm || used || shell.params.has("noart") || !warmWanted(env(shell), false)) return;
  prefetched = true;
  void prefetchFiles(warmFileUrls(localProfile().operator));
}

/** Starts loading and joining as a spectator behind the title (once per page; no-op when not wanted). */
export function startWarm(shell: Shell, explicit = false): void {
  if (warm || used || !warmWanted(env(shell), explicit)) return;
  const controller = new AbortController();
  const started = performance.now();
  const noart = shell.params.has("noart");
  Log.info("net", "WARM_START");
  // the shared art first: it is most of the wait, and the menus' own paths reuse it
  void Promise.allSettled([
    loadMeshyArt(() => {}, noart, shell.params.get("art-preview")).then(() => { if (!noart) return loadOperatorArt(localProfile().operator); }),
    preloadSounds(), loadVinishVfx(), loadTerrainTextures(),
  ]).then((r) => {
    const failed = r.filter((x) => x.status === "rejected").length;
    Log.info("net", `WARM_ASSETS ${Math.round(performance.now() - started)} ms${failed ? ` (${failed} failed: the world tries again)` : ""}`);
    // last of all, at low priority: Rex's tutorial lines for this player's controls only (sound.ts)
    void loadTutorialVoices(voiceDevice(TouchControls.wanted(shell.params), shell.input.lastDevice, shell.settings.input.glyphs));
  });
  const session = watchQuick(controller.signal, shell.params.has("offline"), shell.params.has("lan")).then((s) => {
    s.dropIn = true;
    s.lan = shell.params.has("lan");
    Log.info("net", `WARM_WATCHING ${s.code} ${s.options.level}${s.offline ? " offline" : ""} ${Math.round(performance.now() - started)} ms`);
    // the match's map: fetch its models into the HTTP cache now, the world parses them when it opens
    if (!noart) for (const url of sceneryFiles(roomLevel(s.options))) void fetch(url).catch(() => {});
    return s;
  }, (err: unknown) => {
    if (!controller.signal.aborted) Log.warn("net", `WARM_FAILED ${err instanceof Error ? err.message : String(err)}`);
    return null;
  });
  warm = { controller, session, taken: false, started };
}

/** Whether the title's press should drop in (a warm start is running and has not been used). */
export function canDropIn(): boolean { return !!warm && !warm.taken && !used; }

/**
 * The title's first press: into the watched match with the join screen. Falls back to `fallback` (the menu) when
 * the spectator connection failed. `waiting` shows while the connection is still on its way.
 */
export function dropIn(shell: Shell, waiting: () => void, fallback: () => void): void {
  const w = warm;
  if (!w || w.taken) { fallback(); return; }
  w.taken = true; used = true;
  waiting();
  void w.session.then((session) => {
    warm = null;
    if (!session || session.transport.status === "closed") { session?.close(); fallback(); return; }
    Log.info("net", `WARM_DROP_IN ${session.code} after ${Math.round(performance.now() - w.started)} ms`);
    prepareParty(session);
    shell.worldOption = session.options.level;
    shell.startGame("main");
  });
}

/** The visitor went to the menu instead: close the spectator connection (the cached art stays). */
export function cancelWarm(): void {
  const w = warm;
  if (!w || w.taken) return;
  warm = null; used = true;
  w.controller.abort();
  void w.session.then((s) => s?.close());
  Log.info("net", "WARM_CANCELLED (menu)");
}

// ---------------------------------------------------------------------------
// End of warmStart.ts
// ---------------------------------------------------------------------------
