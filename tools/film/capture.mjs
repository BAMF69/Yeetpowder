// Frame-exact capture of the trailer takes in tools/film/stage.js (capture hook: src/game/yeet/filmHook.ts).
// node tools/film/capture.mjs <id,id|all> [--stage /tools/film/moments.js] [--dry] [--every N] [--size 1920x1080] [--out captures/trailer]
// --dry steps without screenshots and prints player tracks and events; --every N saves one frame in N (contact sheets).
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "vite";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outRoot = opt("--out", "captures/trailer");
const [W, H] = opt("--size", "1920x1080").split("x").map(Number);
const SCALE = Number(opt("--scale", "1")); // HUD size: 1.5 draws the interface as a 150 % desktop does
const FPS = 60, DRY = args.includes("--dry"), EVERY = Number(opt("--every", "1"));

const server = await createServer({ root: process.cwd(), server: { port: 5241, strictPort: false, hmr: false, watch: null }, logLevel: "error" });
await server.listen();
const base = `http://localhost:${server.config.server.port}/`;
const STAGE = opt("--stage", "/tools/film/stage.js");
const { SHOTS } = await server.ssrLoadModule(STAGE);
const ids = args[0] === "all" || !args[0] ? Object.keys(SHOTS) : args[0].split(",");
const browser = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--enable-gpu", "--autoplay-policy=no-user-gesture-required",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
let failed = 0;
for (const id of ids) {
  const shot = SHOTS[id];
  if (!shot) { console.error(`no shot ${id}; have ${Object.keys(SHOTS)}`); failed++; continue; }
  const dir = `${outRoot}/${id}`;
  if (!DRY) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); }
  const page = await browser.newPage({ viewport: { width: W / SCALE, height: H / SCALE }, deviceScaleFactor: SCALE });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); if (m.text().startsWith("yotm ")) console.log(m.text()); });
  await page.addInitScript(() => { try { localStorage.setItem("telemetry_consent", "no"); } catch { /* blocked */ } });
  await page.goto(`${base}?play&film&nomusic&quality=ultra&operator-detail=hd&${shot.query}`);
  await page.waitForFunction(() => window.__film?.ready === true, null, { timeout: 120000 });
  await page.evaluate(async ([id, stage]) => { const m = await import(stage); window.__take = m.install(window.__film, id); }, [id, STAGE]);
  await page.waitForTimeout(shot.warm ?? 6000); // operator and weapon art streams in on the real clock
  await page.evaluate(() => window.__take.start());
  for (let i = 0; i < (shot.preroll ?? 30); i++) await page.evaluate(() => window.__film.step(1 / 60));
  await page.evaluate(() => window.__take.roll());
  const track = [];
  for (let i = 0; i < shot.frames; i++) {
    const st = await page.evaluate(({ i, DRY }) => {
      window.__film.step((window.__take.speed(i)) / 60);
      if (!DRY || i % 12) return null;
      const s = window.__film.sim;
      return s.players.map((p) => `${p.pos.x.toFixed(1)},${p.pos.y.toFixed(1)},${p.pos.z.toFixed(1)}${p.dead ? "X" : p.tumbling > 0 ? "T" : ""}`).join(" | ");
    }, { i, DRY });
    if (st) track.push(`${i}: ${st}`);
    if (!DRY && i % EVERY === 0) await page.screenshot({ path: `${dir}/f_${String(i / EVERY).padStart(5, "0")}.jpg`, type: "jpeg", quality: 96 });
  }
  const { sounds, events } = await page.evaluate(() => ({ sounds: window.__film.sounds, events: window.__film.events }));
  if (DRY) console.log(track.join("\n") + "\nEVENTS " + events.filter((e) => !/reload|dry/.test(e[1])).slice(0, 80).map((e) => e.join(":")).join(" "));
  else writeFileSync(`${dir}/log.json`, JSON.stringify({ fps: FPS, sounds, events }));
  console.log(`${id}: ${shot.frames} frames, ${sounds.length} sounds`);
  if (errors.length) { failed++; console.error(`${id} page errors:\n  ${errors.slice(0, 6).join("\n  ")}`); }
  await page.close();
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
