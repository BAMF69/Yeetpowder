// ---------------------------------------------------------------------------
// fullscreen.ts
// Purpose : Fullscreen from a tap on touch devices (the ⛶ button on the touch bar): an Android tablet's browser
//           tab or home-screen shortcut kept the browser's bars (BAMF69, 2026-11-24). Also turns the screen to
//           landscape where the browser allows it (Android, while fullscreen).
// Usage   : if (canFullscreen()) button.onpointerup = () => toggleFullscreen();
// Notes   : Browsers only allow it from a tap or click, and on touch that is the finger lifting (pointerup), not
//           pointerdown. iPhone Safari has no page fullscreen at all (canFullscreen() is false: the button is not
//           shown); there the home-screen app (manifest.webmanifest, display "fullscreen") is the way.
//           The installed app (Add to Home screen / Install app) opens fullscreen through the manifest.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { pageFullscreen } from "../core/buildTarget";
import { Log } from "../core/log";

type WebkitDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type WebkitEl = HTMLElement & { webkitRequestFullscreen?: () => void };
type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

/** True where a page may go fullscreen (Android, iPad, desktop; not iPhone) and the host has no button of its own (OpenGame). */
export function canFullscreen(): boolean {
  const d = document as WebkitDoc;
  return pageFullscreen(Boolean(d.fullscreenEnabled || d.webkitFullscreenEnabled));
}

/** Already fullscreen: in the page (the API) or as an installed app (the manifest's display mode). */
export function isFullscreen(): boolean {
  const d = document as WebkitDoc;
  return Boolean(d.fullscreenElement || d.webkitFullscreenElement) || matchMedia("(display-mode: fullscreen)").matches;
}

/** Into fullscreen (and landscape where allowed), or back out. Call from a tap's pointerup or a click. */
export function toggleFullscreen(): void {
  const d = document as WebkitDoc;
  const root = document.documentElement as WebkitEl;
  try {
    if (d.fullscreenElement || d.webkitFullscreenElement) {
      if (d.exitFullscreen) void d.exitFullscreen().catch(() => {});
      else d.webkitExitFullscreen?.();
      return;
    }
    const entered = root.requestFullscreen ? root.requestFullscreen({ navigationUI: "hide" }) : (root.webkitRequestFullscreen?.(), Promise.resolve());
    void entered
      .then(() => (screen.orientation as LockableOrientation | undefined)?.lock?.("landscape"))
      .catch((err: unknown) => Log.debug("touch", `fullscreen or landscape lock refused: ${String(err)}`));
  } catch (err) {
    Log.warn("touch", `fullscreen failed: ${String(err)}`);
  }
}

/**
 * A fullscreen button on every screen for touch devices: title, menus and loading (playtest 2026-11-29). Hidden in
 * play, where the touch bar has its own, once fullscreen, and where the page cannot go fullscreen (iPhone).
 * `inPlay` says whether a gameplay screen is up. Debug: ?touch shows it with a mouse.
 */
export function mountFullscreenButton(inPlay: () => boolean, forced = false): void {
  const touch = forced || (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
  if (!touch || !canFullscreen()) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "yp-fs"; b.setAttribute("aria-label", "Fullscreen");
  b.innerHTML = `<svg viewBox="0 0 16 16" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M1 1h5v2H3v3H1zM10 1h5v5h-2V3h-3zM1 10h2v3h3v2H1zM13 10h2v5h-5v-2h3z"/></svg>`;
  Object.assign(b.style, { position: "fixed", top: "max(10px, env(safe-area-inset-top))", right: "max(10px, env(safe-area-inset-right))",
    zIndex: "200", width: "44px", height: "44px", display: "none", alignItems: "center", justifyContent: "center",
    background: "rgba(20, 17, 15, 0.82)", color: "#f1e4c8", border: "2px solid #6b5a48", borderRadius: "6px", padding: "0" });
  b.addEventListener("click", (e) => { e.stopPropagation(); toggleFullscreen(); });
  for (const ev of ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown"]) b.addEventListener(ev, (e) => e.stopPropagation()); // a tap here is not "press any key" on the title
  document.body.append(b);
  // while it shows, the menu header keeps its corner free (it covered the setup screens' GO button: 2026-11-29)
  const sync = () => { const on = !(inPlay() || isFullscreen()); b.style.display = on ? "flex" : "none"; document.body.classList.toggle("yp-has-fs", on); };
  sync(); setInterval(sync, 400);
  Log.debug("ui", "FULLSCREEN_BUTTON mounted");
}
