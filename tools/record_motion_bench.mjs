// ---------------------------------------------------------------------------
// record_motion_bench.mjs
// Purpose : Frame-exact PNG frames of motion-bench.html scenes, for GIFs and contact sheets.
// Usage   : node tools/record_motion_bench.mjs <outDir> <scene>[,scene...] [query]     (starts its own Vite server;
//           --url http://localhost:5191 uses a running one). One folder of frames per scene, 20 a second.
//           then python tools/art/frames_to_gif.py <outDir>/<scene> captures/progress/<NN>-<scene>.gif --fps 20
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const args = process.argv.slice(2);
const u = args.indexOf("--url");
let base = u >= 0 ? args.splice(u, 2)[1] : null, server = null;
const [out = "captures/motion", scenes = "ko-blast", query = ""] = args;
if (!base) {
  const { createServer } = await import("vite");
  server = await createServer({ root: process.cwd(), server: { port: 5199, strictPort: false, hmr: false }, logLevel: "error" });
  await server.listen();
  base = `http://localhost:${server.config.server.port}`;
}
const FPS = 20, SUB = 3; // three game frames per picture, so springs and easing run at 60 fps
const browser = await chromium.launch();
let failed = false;
for (const scene of scenes.split(",")) {
  const page = await browser.newPage({ viewport: { width: 720, height: 360 } });
  page.on("pageerror", (e) => { failed = true; console.error(`${scene}: ${e}`); });
  await page.goto(`${base}/motion-bench.html?manual&scene=${scene}${query ? `&${query}` : ""}`);
  await page.waitForFunction(() => window.motionBench?.ready === true, null, { timeout: 60000 });
  mkdirSync(`${out}/${scene}`, { recursive: true });
  const seconds = await page.evaluate(() => window.motionBench.seconds);
  for (let i = 0; i < seconds * FPS; i++) {
    await page.evaluate(([dt, n]) => { for (let k = 0; k < n; k++) window.motionBench.step(dt); }, [1 / FPS / SUB, SUB]);
    await page.screenshot({ path: `${out}/${scene}/frame_${String(i).padStart(4, "0")}.png` });
  }
  console.log(scene, (await page.evaluate(() => window.motionBench.events)).join(", "));
  await page.close();
}
await browser.close();
await server?.close();
if (failed) process.exit(1);
