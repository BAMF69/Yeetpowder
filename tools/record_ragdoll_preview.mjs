// ---------------------------------------------------------------------------
// record_ragdoll_preview.mjs
// Purpose : Frame-exact PNG frames of ragdoll-preview.html (stiff vs ragdoll-lite launch) for a GIF.
// Usage   : node tools/record_ragdoll_preview.mjs [outDir] [seconds]   (starts its own Vite server in this checkout)
//           then python tools/art/frames_to_gif.py <outDir> captures/progress/<NN>-ragdoll.gif
// Notes   : Steps the page's own clock at 30 fps (window.ragdollPreview.step), so slow software rendering
//           does not drop frames.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { createServer } from "vite";

const out = process.argv[2] ?? "captures/frames-ragdoll";
const seconds = Number(process.argv[3] ?? 3.6);
const server = await createServer({ root: process.cwd(), server: { port: 5199, strictPort: false, hmr: false }, logLevel: "error" });
await server.listen();
const url = `http://localhost:${server.config.server.port}/ragdoll-preview.html?manual`;
const FPS = 30;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(url);
await page.waitForFunction(() => window.ragdollPreview?.ready === true, null, { timeout: 60000 });
for (let i = 0; i < seconds * FPS; i++) {
  await page.evaluate((dt) => window.ragdollPreview.step(dt), 1 / FPS);
  await page.screenshot({ path: `${out}/frame_${String(i).padStart(4, "0")}.png` });
}
await browser.close();
await server.close();
if (errors.length) { console.error("page errors:\n" + errors.join("\n")); process.exit(1); }
console.log(`recorded ${seconds * FPS} frames to ${out}`);
