// ---------------------------------------------------------------------------
// qrScan.ts
// Purpose : Scan the TV's join QR code from inside the game (ADR 0010 addendum): on an iPhone the home-screen web
//           app cannot be opened by the camera app (scanned links open in Safari), so the Couch menu's Join screen
//           has a Scan button that reads the code with the camera right here.
// Usage   : const stop = scanQr(host, (code) => join(code), (why) => show(why));   stop() closes the camera
//           tvCodeFrom(text) -> "ABCD" from a join link (?pad=ABCD) or a bare code, else ""
// Notes   : Decoded in the page with jsQR 1.4.0 (Apache-2.0, no dependencies; nothing is sent anywhere). The back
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
.qs video { width: min(92vw, 70vh); height: min(92vw, 70vh); object-fit: cover; outline: 3px solid #ff2e88; background: #000; }
.qs button { font: 400 20px/1 "Saira Stencil One", Impact, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #141416;
  background: #e8dcc4; border: 0; padding: 12px 24px 9px; clip-path: polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px); }
`;

/**
 * Opens the camera full screen and calls `found` with the first TV code it reads, pseudocode:
 *   ask for the back camera -> every 1/SCAN_HZ s copy a downscaled frame -> jsQR -> a TV code? close, found(code)
 *   no camera / refused / not a secure page -> close, failed(why in words)
 * Returns a function that closes it (Cancel does the same).
 */
export function scanQr(found: (code: string) => void, failed: (why: string) => void): () => void {
  const style = document.createElement("style"); style.textContent = CSS;
  const root = document.createElement("div"); root.className = "qs"; root.dataset.screen = "qr-scan";
  const video = document.createElement("video"); video.muted = true; video.playsInline = true; video.setAttribute("playsinline", "");
  const hint = document.createElement("div"); hint.textContent = "Point the camera at the code on the TV";
  const cancel = document.createElement("button"); cancel.textContent = "Cancel";
  root.append(video, hint, cancel); document.head.append(style); document.body.append(root);
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  let stream: MediaStream | null = null, timer = 0, closed = false;
  const close = () => {
    if (closed) return; closed = true;
    window.clearInterval(timer); stream?.getTracks().forEach((t) => t.stop());
    root.remove(); style.remove();
  };
  cancel.onclick = close;
  if (!navigator.mediaDevices?.getUserMedia) { close(); failed("This browser cannot use the camera here (it needs a secure https page)."); return close; }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then((s) => {
    if (closed) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s; video.srcObject = s; void video.play();
    timer = window.setInterval(() => {
      if (!ctx || video.readyState < 2 || !video.videoWidth) return;
      const k = Math.min(1, SCAN_SIZE / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
      const code = qr ? tvCodeFrom(qr.data) : "";
      if (qr && !code) hint.textContent = "That is not a Yeetpowder TV code";
      if (code) { Log.info("net", `QR_SCANNED ${code}`); close(); found(code); }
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
