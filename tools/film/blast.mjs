// ---------------------------------------------------------------------------
// blast.mjs
// Purpose : The sizzle reel's opening explosion as transparent stills: the title card's pink blast
//           (src/shell/titleIntro/fire.ts, original game art) drawn on its own, for edit.py to lay over the first shot.
// Usage   : node tools/film/blast.mjs [--out captures/film/v3/blast]   writes b_00000.png ... (1920x1080, alpha)
//           and s_00000.png ...: the title card's gunshot at twice its size, centred (keyart.py's opening).
// Notes   : Every particle is a formula of its age, so the frames repeat exactly. Starts its own Vite dev server.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "vite";

const args = process.argv.slice(2);
const out = args[0] === "--out" ? args[1] : "captures/film/v3/blast";
const FRAMES = 60, SHOT = 40;

const server = await createServer({ root: process.cwd(), server: { port: 5234, strictPort: false, hmr: false, watch: null }, logLevel: "error" });
await server.listen();
const base = `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`${base}intro.html`);
  await page.evaluate(async () => {
    const { createFire } = await import("/src/shell/titleIntro/fire.ts");
    const { T, CARD } = await import("/src/shell/titleIntro/timeline.ts");
    const canvas = Object.assign(document.createElement("canvas"), { width: 1920, height: 1080 });
    const g = canvas.getContext("2d");
    const fire = createFire();
    window.__blast = (k) => {
      const t = T.boom + 0.05 + k / 60; // a few hundredths in: the first frame is already a fireball
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, 1920, 1080);
      g.setTransform(1920 / CARD.w, 0, 0, 1080 / CARD.h, 0, 0);
      fire.draw(g, t, true);
      fire.draw(g, t, false);
      fire.embers(g, t);
      return canvas.toDataURL("image/png").split(",")[1];
    };
    window.__shot = (k) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, 1920, 1080);
      g.setTransform(2.3, 0, 0, 2.3, 960 - 2.3 * CARD.w / 2, 540 - 2.3 * CARD.h / 2);
      fire.muzzle(g, T.shot + (k + 1) / 60, CARD.w / 2, CARD.h / 2);
      return canvas.toDataURL("image/png").split(",")[1];
    };
  });
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (let k = 0; k < FRAMES; k++) writeFileSync(`${out}/b_${String(k).padStart(5, "0")}.png`, Buffer.from(await page.evaluate((k) => window.__blast(k), k), "base64"));
  for (let k = 0; k < SHOT; k++) writeFileSync(`${out}/s_${String(k).padStart(5, "0")}.png`, Buffer.from(await page.evaluate((k) => window.__shot(k), k), "base64"));
  console.log(`${out}: ${FRAMES} blast frames, ${SHOT} gunshot frames`);
} finally {
  await browser.close();
  await server.close();
}

// ---------------------------------------------------------------------------
// end of blast.mjs
// ---------------------------------------------------------------------------
