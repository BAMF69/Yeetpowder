// ---------------------------------------------------------------------------
// main.ts
// Purpose : Entry point: creates the WebGL renderer and the host that runs the worlds (src/game/threeHost.ts),
//           then hands the host to the shell (title, menus, settings, pause, subtitles: src/shell/).
// Usage   : Loaded by index.html (<script type="module" src="/src/main.ts">).
// Notes   : The shell is imported first: its crash hook (crash file + Log.error, which `dev.py smoke` fails on) is
//           in place before anything else runs, a renderer that cannot start included. The shell starts after the
//           FIRST RENDERED FRAME and logs BOOT_OK once the title screen is up, so smoke proves the renderer really
//           draws, not just that the script loaded. Worlds: "main" (Play, src/game/YeetWorld.ts: the Yeetpowder toy) and "juice" (the juice
//           demo, src/game/JuiceWorld.ts); the Backdrop is the still picture behind the menus. The shell's input
//           layer (src/shell/input.ts) reads keyboard and pads for menus and worlds alike. Under automation the
//           Dotwork check (src/game/dotwork/boot.ts) loads every asset manifest before the shell starts.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// Updated : 2026-11-11 with Claude (Opus 5.5, claude-opus-5-5): the shell runs over the renderer (#175)
// Updated : 2026-11-11 with Claude (Opus 5.5, claude-opus-5-5): the Dotwork load check before the shell (#56)
// ---------------------------------------------------------------------------
import type { LevelId } from "./core/yeet/levels";
import { menuVoice } from "./game/yeet/menuVoice";
import { shell } from "./shell/app";
import * as THREE from "three";
import { Backdrop } from "./game/Backdrop";
import { dotworkCheck } from "./game/dotwork/boot";
import { YeetWorld } from "./game/YeetWorld";
import { JuiceWorld } from "./game/JuiceWorld";
import { ThreeHost } from "./game/threeHost";
import { ArenaWorld } from "./game/ArenaWorld";
import { takeCouch, takeTv } from "./game/couchSetup";
import { PadWorld, hasPad, takePad } from "./game/PadWorld";
import { decodeTvOptions } from "./net/tvCouch";
import { peekParty, takeParty } from "./game/net/partySession";
import { roomOptions } from "./net/roomOptions";
import { cleanDetail, hdAllowed } from "./core/operatorDetail";
import { setOperatorHdSource } from "./game/yeet/operatorArt";
import { cleanTextures, highTextures } from "./core/textureDetail";
import { setSurfaceSource } from "./game/yeet/surfaceTextures";
import { gpuClass, isTvAgent, pickQuality, renderBudget } from "./core/quality";
import { useCheapShading } from "./core/cheapShading";
import { Log } from "./core/log";
import { mountFullscreenButton } from "./game/fullscreen";
import { cancelWarm, canDropIn, dropIn, prefetchWarm, startWarm } from "./game/warmStart";

// ?shadercheck=1 (python tools/dev.py smoke --shaders): render every kit shader recipe for the golden-image check
if (new URLSearchParams(location.search).has("shadercheck")) {
  void import("./shaders/shaderCheck").then((m) => m.runShaderCheck());
}

const host = document.getElementById("game")!;
const plateArt = new URL("assets/ui/dark_metal.webp", document.baseURI);
document.documentElement.style.setProperty("--bz-metal", `url("${plateArt.href}")`);
// The saved preset chooses the startup renderer. Auto uses the device defaults or the ?quality override.
/** The graphics chip's name from a throwaway WebGL context (released at once); "" where WebGL or the name is hidden. */
function gpuRenderer(): string {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return "";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  } catch { return ""; }
}
const nav = navigator as Navigator & { deviceMemory?: number };
const device = { dpr: window.devicePixelRatio || 1, cores: nav.hardwareConcurrency || 4, memoryGb: nav.deviceMemory,
  touch: matchMedia("(pointer: coarse)").matches, tv: isTvAgent(navigator.userAgent), cssHeight: host.clientHeight,
  gpu: gpuClass(gpuRenderer()) };
const qualityOverride = shell.params.get("quality");
const quality = pickQuality(device, shell.settings.display.preset === "auto" ? qualityOverride : shell.settings.display.preset);
// room textures (core/textureDetail.ts): Auto = High on ultra, and on high below 3 split views; ?textures=high|performance overrides
setSurfaceSource((views) => highTextures(cleanTextures(shell.params.get("textures") ?? shell.settings.display.textures), renderBudget.tier, views));
// HD operators (core/operatorDetail.ts): Auto = HD on the high and ultra tiers; ?operator-detail=hd|standard overrides the setting
setOperatorHdSource(() => hdAllowed(cleanDetail(shell.params.get("operator-detail") ?? shell.settings.display.operator_detail), renderBudget.tier));
renderBudget.autoTier = pickQuality(device, qualityOverride).tier;
renderBudget.tier = quality.tier; renderBudget.lowDetail = quality.tier === "low"; // as ThreeHost.setQuality
if (quality.tier === "tv") useCheapShading(); // Fire TV and similar: Lambert everywhere (core/cheapShading.ts)
Log.info("render", `QUALITY ${quality.tier} gpu=${device.gpu} cores=${device.cores} memory=${device.memoryGb ?? "?"} touch=${device.touch} ratio=${quality.pixelRatio} antialias=${quality.antialias} shadows=${quality.shadows}`);
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: quality.antialias, powerPreference: quality.tier === "high" ? "default" : "high-performance" });
} catch (err) {
  host.textContent = "This game needs WebGL, which this browser or machine does not provide.";
  throw new Error(`WebGL renderer could not start: ${String(err)}`);
}
renderer.setPixelRatio(quality.pixelRatio);
renderer.setSize(host.clientWidth, host.clientHeight, false);
renderer.shadowMap.enabled = quality.shadows;
host.appendChild(renderer.domElement);

const aspect = host.clientWidth / Math.max(host.clientHeight, 1);
export const game = new ThreeHost(
  renderer,
  new Backdrop(aspect),
  { main: (a) => {
    const couch = takeCouch();
    if (couch) return new ArenaWorld(a, couch);
    const tv = takeTv();
    if (tv) return new ArenaWorld(a, tv);
    if (hasPad()) return new PadWorld(takePad()); // a phone as a TV controller (?pad=CODE, ADR 0010)
    if (shell.params.has("tv") && shell.params.has("o")) return new ArenaWorld(a, { tv: true, options: decodeTvOptions(shell.params.get("o")) });
    if (peekParty()?.slot === -1 || peekParty()?.split) return new ArenaWorld(a, takeParty()!);
    const party = peekParty();
    if (party && (party.watching || party.sharedOutput)) return new ArenaWorld(a, takeParty()!);
    if (shell.params.has("couch")) return new ArenaWorld(a, { options: roomOptions({ level: (shell.params.get("level") ?? "coliseum") as LevelId }),
      players: Math.max(2, Math.min(4, Number(shell.params.get("couch")) || 2)), keyboard: true });
    return new YeetWorld(a);
  }, tutorial: (a) => new YeetWorld(a), juice: (a) => new JuiceWorld(a) },
  (err) => shell.crash(err),
);
// adaptive resolution while playing; never under Playwright (smoke screenshots compare at fixed sizes)
const viewport = window.visualViewport;
const touchViewport = matchMedia("(any-pointer: coarse)").matches || shell.params.has("touch")
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const syncViewport = () => {
  const css = document.documentElement.style;
  if (touchViewport && viewport && viewport.width > 0 && viewport.height > 0 && viewport.scale === 1) {
    css.setProperty("--play-top", `${viewport.offsetTop}px`);
    css.setProperty("--play-left", `${viewport.offsetLeft}px`);
    css.setProperty("--play-width", `${viewport.width}px`);
    css.setProperty("--play-height", `${viewport.height}px`);
    css.setProperty("--play-vmin", `${Math.min(viewport.width, viewport.height) / 100}px`);
  }
  game.resize(host.clientWidth, host.clientHeight);
};
let viewportFrame = 0;
const scheduleViewportSync = () => {
  if (viewportFrame) return;
  viewportFrame = requestAnimationFrame(() => { viewportFrame = 0; syncViewport(); });
};
window.addEventListener("resize", scheduleViewportSync);
window.addEventListener("pageshow", scheduleViewportSync);
document.addEventListener("visibilitychange", scheduleViewportSync);
document.addEventListener("fullscreenchange", scheduleViewportSync);
viewport?.addEventListener("resize", scheduleViewportSync);
viewport?.addEventListener("scroll", scheduleViewportSync);
new ResizeObserver(scheduleViewportSync).observe(host);
syncViewport();
game.videoPreset = (preset) => {
  const requested = preset === "auto" ? qualityOverride : preset;
  const next = pickQuality(device, requested);
  game.setQuality(next, preset === "auto" && !qualityOverride && !navigator.webdriver);
};
game.videoPreset(shell.settings.display.preset);
if (shell.params.has("fps")) game.showPerformance();
// smoke (an automated browser) loads every Dotwork manifest first: a missing image or broken asset fails the boot
// the landing page's warm start: load and watch a Quick Play match behind the title (src/game/warmStart.ts)
// the Blast Zone plates' metal (public/assets/ui/dark_metal.webp, a crop of title_metal, A-0023): set from code as an
// absolute URL, since a url() in a custom property resolves against the stylesheet, not the page
document.documentElement.style.setProperty("--bz-metal", `url("${new URL("assets/ui/dark_metal.webp", document.baseURI).href}")`);
mountFullscreenButton(() => !!shell.top?.gameplay, shell.params.has("touch"));
shell.warm = { prefetch: () => prefetchWarm(shell), start: (explicit) => startWarm(shell, explicit), canDropIn, dropIn: (waiting, fallback) => dropIn(shell, waiting, fallback), cancel: cancelWarm };
shell.voice = (cue) => menuVoice.say(cue); // the announcer on the title, Play and loading screens
shell.updateMenuAudio = () => menuVoice.update();
game.onFirstFrame = () => void dotworkCheck().finally(() => { shell.start(game); document.body.classList.add("yp-started"); });
game.run();
