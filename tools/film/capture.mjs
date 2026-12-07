// ---------------------------------------------------------------------------
// capture.mjs
// Purpose : Frame-exact capture of scripted gameplay shots for the sizzle reel (src/game/yeet/filmHook.ts).
// Usage   : node tools/film/capture.mjs <shotId|all> [--out captures/film] [--size 1920x1080] [--fps 60]
//           Shots live in tools/film/shots.mjs. Each shot writes <out>/<id>/f_00000.png ... and sounds.json
//           ([frame, event, offsetDb]) for tools/film/edit.py to rebuild the audio from.
// Notes   : Starts its own Vite dev server (the hook exists only in dev). Headed Chromium on the real GPU; the game
//           clock is stepped by the script, so slow screenshots never drop or rush a frame.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "vite";
import { SHOTS } from "./shots.mjs";

const args = process.argv.slice(2);
const want = args[0] ?? "all";
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outRoot = opt("--out", "captures/film");
const [W, H] = opt("--size", "1920x1080").split("x").map(Number);
const FPS = Number(opt("--fps", "60"));
const DRY = args.includes("--dry"); // step only: check the callouts fire before spending screenshots
const shots = want === "all" ? SHOTS : SHOTS.filter((s) => want.split(",").includes(s.id));
if (!shots.length) { console.error(`no shot "${want}" (have: ${SHOTS.map((s) => s.id).join(", ")})`); process.exit(2); }

const server = await createServer({ root: process.cwd(), server: { port: 5233, strictPort: false, hmr: false }, logLevel: "error" });
await server.listen();
const base = `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--enable-gpu", "--autoplay-policy=no-user-gesture-required", `--window-size=${W + 20},${H + 140}`] });
let failed = 0;
for (const shot of shots) for (let attempt = 1; attempt <= 4; attempt++) {
  const dir = `${outRoot}/${shot.id}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  // no first-run consent prompt or tutorial nags over the footage
  await page.addInitScript(() => { try { localStorage.setItem("telemetry_consent", "no"); } catch { /* blocked */ } });
  await page.goto(`${base}?play&film&nomusic&${shot.query}`);
  await page.waitForFunction(() => window.__film?.ready === true, null, { timeout: 120000 });
  // let art stream in on the real clock before the take, then hand the clock to the script
  await page.waitForTimeout(shot.warm ?? 4000);
  await page.evaluate(({ setup, script, camera, view, ctx }) => {
    const f = window.__film;
    const mk = (src) => (src ? new Function("ctx", `return (${src});`)(ctx) : null);
    f.manual = true;
    f.view = view ?? "first";
    f.script = mk(script);
    f.camera = mk(camera);
    if (setup) mk(setup)(f);
    f.sounds.length = 0;
    f.frame = 0;
  }, { setup: shot.setup?.toString(), script: shot.script?.toString(), camera: shot.camera?.toString(), view: shot.view, ctx: shot.ctx ?? {} });
  // clean feed: of all the HTML over the canvas, only the game's stamps (and the sniper scope) are filmed. Their
  // two CSS fades run on the wall clock, which would flicker under frame stepping, so they are switched off.
  await page.addStyleTag({ content: `
    body * { visibility: hidden !important; }
    canvas, .yh-stamps, .yh-stamps *, .yh-scope, .yh-scope * { visibility: visible !important; }
    .yh-stamp b { transform: scale(1.8); } /* readable at feed size; the stamps keep their own places */
    .yh-stamp.land { animation: none !important; } .yh-stamp.gone { transition: none !important; }
    ${shot.stampOnly ? "html, body, body div { background: transparent !important; } canvas, .yh-scope { visibility: hidden !important; }" : ""}
  ` });
  // pre-roll on the stepped clock (not saved), so the take starts settled
  for (let i = 0; i < (shot.preroll ?? 0); i++) await page.evaluate((dt) => window.__film.step(dt), 1 / FPS);
  await page.evaluate(() => { const f = window.__film; f.sounds.length = 0; f.events.length = 0; f.frame = 0; f.rolling?.(); });
  // real slow motion: after the payoff sound the sim advances one 120 Hz step per output frame (half speed).
  // Only whole steps per frame, so nothing stutters.
  let slowFrom = -1;
  let stamped = false;
  for (let i = 0; i < shot.frames; i++) {
    const slowed = slowFrom >= 0 && i - slowFrom < (shot.slowFrames ?? 48);
    const hit = await page.evaluate(({ dt, name }) => {
      const f = window.__film;
      f.step(dt);
      return !!name && f.sounds.some((s) => s[1].startsWith(name));
    }, { dt: slowed ? 1 / (FPS * 2) : 1 / FPS, name: shot.slow ?? "" });
    if (hit && slowFrom < 0) slowFrom = i + 3;
    // moves the game only announces get their stamp from the same renderer, on the same cue
    if (shot.stamp && !stamped) {
      stamped = await page.evaluate(({ stamp, i }) => {
        const f = window.__film;
        const due = stamp.on ? f.sounds.some((s) => s[1].startsWith(stamp.on)) : i >= stamp.at;
        if (due) f.world.stamp(stamp.text);
        return due;
      }, { stamp: shot.stamp, i });
    }
    const name = `${dir}/f_${String(i).padStart(5, "0")}`;
    if (!DRY) await page.screenshot(shot.stampOnly ? { path: `${name}.png`, omitBackground: true } : { path: `${name}.jpg`, type: "jpeg", quality: 95 });
  }
  const { sounds, events } = await page.evaluate(() => ({ sounds: window.__film.sounds, events: window.__film.events }));
  writeFileSync(`${dir}/sounds.json`, JSON.stringify({ fps: FPS, sounds, events }, null, 1));
  console.log(`${shot.id}: ${shot.frames} frames, ${sounds.length} sounds -> ${dir}`);
  if (errors.length) { failed++; console.error(`${shot.id} page errors:\n  ${errors.slice(0, 8).join("\n  ")}`); }
  await page.close();
  // a take whose callout never fired (the bot's randomness) is shot again
  if (shot.expect && !sounds.some((s) => s[1].startsWith(shot.expect))) {
    console.error(`${shot.id}: no ${shot.expect} (attempt ${attempt})${attempt < 4 ? ", retaking" : ", giving up"}`);
    if (attempt === 4) failed++;
    continue;
  }
  break;
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);

// ---------------------------------------------------------------------------
// end of capture.mjs
// ---------------------------------------------------------------------------
