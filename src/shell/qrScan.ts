// ---------------------------------------------------------------------------
// qrScan.ts
// Purpose : Scan the TV's join QR code from inside the game (ADR 0010 addendum): on an iPhone the home-screen web
//           app cannot be opened by the camera app (scanned links open in Safari), so the Couch menu's Join screen
//           has a Scan button that reads the code with the camera right here.
// Usage   : const stop = scanQr(host, (code) => join(code), (why) => show(why));   stop() closes the camera
//           tvCodeFrom(text) -> "ABCD" from a join link (?pad=ABCD) or a bare code, else ""
// Notes   : Pinch (or + / -) zooms the camera, never the page (2026-11-29: pinching zoomed the whole app): the
//           camera's own zoom where getCapabilities offers it, else a digital zoom that decodes the picture's centre.
//           Decoded in the page with jsQR 1.4.0 (Apache-2.0, no dependencies; nothing is sent anywhere). The back
//           camera is asked for (facingMode "environment"); the browser asks permission the first time. A frame
//           is decoded about 8 times a second on a downscaled copy (phones stay cool). getUserMedia needs a secure
//           page (https or localhost). Not verified on a real iPhone home-screen app (iOS 13.4+ allows the camera
//           there); headless tests check tvCodeFrom only.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import jsQR from "jsqr";
import { cleanCode } from "../net/protocol";
import { Log } from "../core/log";

/** Decodes per second and the longest side of the copy decoded (px): plenty for a QR on a TV across a room. */
const SCAN_HZ = 8;
const SCAN_SIZE = 640;
/** Zoom range and the + / - step (pinch zooms smoothly in between). */
const ZOOM_MAX = 5, ZOOM_STEP = 0.5;

/** The TV code a scanned text holds: a join link's ?pad=, or a bare 4-letter code; "" if neither. */
export function tvCodeFrom(text: string): string {
  const t = text.trim();
  try {
    const pad = new URL(t).searchParams.get("pad");
    if (pad) return cleanCode(pad).length === 4 ? cleanCode(pad) : "";
  } catch { /* not a link */ }
  return /^[A-Za-z]{4}$/.test(t) ? cleanCode(t) : "";
}

const CSS = `
.qs { position: fixed; inset: 0; z-index: 40; background: #0b0b0c; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 14px; color: #e8dcc4; font: 500 18px/1.2 Teko, sans-serif; letter-spacing: .05em; text-transform: uppercase; }
.qs { touch-action: none; }
.qs .qv { width: min(92vw, 62vh); height: min(92vw, 62vh); overflow: hidden; outline: 3px solid #ff2e88; background: #000; }
.qs video { width: 100%; height: 100%; object-fit: cover; transform-origin: 50% 50%; }
.qs .row { display: flex; gap: 10px; align-items: center; }
.qs .z { min-width: 3.2em; text-align: center; font-size: 22px; }
.qs button { font: 400 20px/1 "Saira Stencil One", Impact, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #141416;
  background: #e8dcc4; border: 0; padding: 12px 24px 9px; clip-path: polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px); }
`;

/**
 * Opens the camera full screen and calls `found` with the first TV code it reads, pseudocode:
 *   ask for the back camera -> every 1/SCAN_HZ s copy a downscaled frame -> jsQR -> a TV code? close, found(code)
 *   no camera / refused / not a secure page -> close, failed(why in words)
 * Returns a function that closes it (Cancel does the same).
 */
type ScanRoomKind = "local" | "lan" | "online";

export function scanQr(found: (code: string, kind?: ScanRoomKind) => void, failed: (why: string) => void, online = false): () => void {
  const style = document.createElement("style"); style.textContent = CSS;
  const root = document.createElement("div"); root.className = "qs"; root.dataset.screen = "qr-scan";
  const frame = document.createElement("div"); frame.className = "qv";
  const video = document.createElement("video"); video.muted = true; video.playsInline = true; video.setAttribute("playsinline", "");
  frame.append(video);
  const hint = document.createElement("div"); hint.textContent = "Point the camera at the code on the TV · pinch to zoom";
  const row = document.createElement("div"); row.className = "row";
  const out = document.createElement("button"); out.textContent = "−";
  const zoomText = document.createElement("div"); zoomText.className = "z";
  const into = document.createElement("button"); into.textContent = "+";
  const cancel = document.createElement("button"); cancel.textContent = "Cancel";
  row.append(out, zoomText, into, cancel);
  root.append(frame, hint, row); document.head.append(style); document.body.append(root);
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  let stream: MediaStream | null = null, timer = 0, closed = false, zoom = 1;
  let hardware: { min: number; max: number } | null = null; // the camera's own zoom, where the browser offers it

  /**
   * Zoom, pseudocode: the camera's own zoom when it has one (sharper); else a digital zoom: the picture scaled up
   * on screen and only its centre decoded, at full resolution (a small code across the room fills the decoder).
   */
  const setZoom = (z: number) => {
    zoom = Math.max(1, Math.min(ZOOM_MAX, z));
    zoomText.textContent = `${zoom.toFixed(1)}x`;
    const track = stream?.getVideoTracks()[0];
    if (hardware && track) {
      const v = Math.max(hardware.min, Math.min(hardware.max, zoom));
      void track.applyConstraints({ advanced: [{ zoom: v } as MediaTrackConstraintSet] }).catch(() => { hardware = null; setZoom(zoom); });
      video.style.transform = "";
    } else video.style.transform = `scale(${zoom})`;
  };
  setZoom(1);
  out.onclick = () => setZoom(zoom - ZOOM_STEP);
  into.onclick = () => setZoom(zoom + ZOOM_STEP);

  // pinch on the camera zooms the camera, never the page (iOS sends gesture events; others two-finger touches)
  let pinch0 = 0, zoom0 = 1;
  const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const onTouch = (e: TouchEvent) => {
    if (e.touches.length !== 2) { pinch0 = 0; return; }
    e.preventDefault();
    if (!pinch0) { pinch0 = spread(e.touches); zoom0 = zoom; return; }
    setZoom(zoom0 * spread(e.touches) / pinch0);
  };
  const noGesture = (e: Event) => e.preventDefault();
  root.addEventListener("touchstart", onTouch, { passive: false });
  root.addEventListener("touchmove", onTouch, { passive: false });
  root.addEventListener("touchend", onTouch);
  for (const g of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(g, noGesture, { passive: false });

  const close = () => {
    if (closed) return; closed = true;
    window.clearInterval(timer); stream?.getTracks().forEach((t) => t.stop());
    for (const g of ["gesturestart", "gesturechange", "gestureend"]) document.removeEventListener(g, noGesture);
    root.remove(); style.remove();
  };
  cancel.onclick = close;
  if (!navigator.mediaDevices?.getUserMedia) { close(); failed("This browser cannot use the camera here (it needs a secure https page)."); return close; }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then((s) => {
    if (closed) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s; video.srcObject = s; void video.play();
    const caps = s.getVideoTracks()[0]?.getCapabilities?.() as { zoom?: { min: number; max: number } } | undefined;
    if (caps?.zoom && caps.zoom.max > 1) hardware = { min: caps.zoom.min, max: caps.zoom.max };
    Log.info("net", `QR_CAMERA zoom=${hardware ? `camera ${hardware.min}-${hardware.max}` : "digital"}`);
    timer = window.setInterval(() => {
      if (!ctx || video.readyState < 2 || !video.videoWidth) return;
      // digital zoom decodes the centre 1/zoom of the picture; camera zoom (or 1x) decodes all of it
      const crop = hardware ? 1 : zoom;
      const sw = video.videoWidth / crop, sh = video.videoHeight / crop;
      const k = Math.min(1, SCAN_SIZE / Math.max(sw, sh));
      canvas.width = Math.round(sw * k); canvas.height = Math.round(sh * k);
      ctx.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
      let code = qr ? tvCodeFrom(qr.data) : "";
      let kind: ScanRoomKind | undefined;
      if (qr && online) {
        try {
          const params = new URL(qr.data).searchParams;
          if (code && params.has("pad")) kind = "local";
          else if (params.has("online")) {
            code = cleanCode(params.get("room") ?? "");
            if (code.length === 4) kind = params.has("lan") ? "lan" : "online";
            else code = "";
          }
        } catch { /* plain room code */ }
      }
      if (qr && !code) hint.textContent = "That is not a Yeetpowder TV code";
      if (code) { Log.info("net", `QR_SCANNED ${code}`); close(); found(code, kind); }
    }, 1000 / SCAN_HZ);
  }, (err: unknown) => {
    Log.warn("net", `camera: ${String(err)}`);
    close(); failed("No camera (permission refused?). Type the code from the TV instead.");
  });
  return close;
}

// ---------------------------------------------------------------------------
// End of qrScan.ts
// ---------------------------------------------------------------------------
