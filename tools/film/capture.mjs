// ---------------------------------------------------------------------------
// capture.mjs
// Purpose : Frame-exact capture of the sizzle reel's takes (tools/film/shots.mjs, hook: src/game/yeet/filmHook.ts).
// Usage   : node tools/film/capture.mjs <id,id|all> [--dry] [--every N] [--out captures/film/v3] [--size 1920x1080]
//           Each take writes <out>/<id>/f_00000.jpg ... (stamp-only takes: .png) and sounds.json ([frame, event, dB]).
//           First-person takes also write h_00000.png: the HUD alone on transparency, for edit.py to lay on top.
//           --shots FILE films another take list (tools/film/socialShots.mjs); --scale 2 renders supersampled.
//           --dry steps without screenshots and prints events; --every N saves one frame in N (for a quick look).
// Notes   : Starts its own Vite dev server (the hook exists only in dev). Headed Chromium on the real GPU; the game
//           clock is stepped by this script. A take whose move never fired is shot again; one whose sim did not
//           advance a whole step every frame is reported (it would read as a stutter).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5); multi-take staging with Claude (Sonnet 5.5)
// ---------------------------------------------------------------------------
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "vite";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outRoot = opt("--out", "captures/film/v3");
const [W, H] = opt("--size", "1920x1080").split("x").map(Number);
const SHOT_FILE = opt("--shots", "/tools/film/shots.mjs");
const SCALE = Number(opt("--scale", "1")); // device scale: 2 renders supersampled stills
const FPS = 60, DRY = args.includes("--dry"), EVERY = Number(opt("--every", "1"));

const server = await createServer({ root: process.cwd(), server: { port: 5233, strictPort: false, hmr: false, watch: null }, logLevel: "error" });
await server.listen();
const base = `http://localhost:${server.config.server.port}/`;
const { SHOTS } = await server.ssrLoadModule(SHOT_FILE);
const ids = !args[0] || args[0] === "all" ? Object.keys(SHOTS) : args[0].split(",");
const browser = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--enable-gpu", "--autoplay-policy=no-user-gesture-required",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });

/** Clean feed: of all the HTML over the canvas only the game's stamps and the sniper scope are filmed. Their CSS fades
 *  run on the wall clock, which would flicker under frame stepping, so they are off. */
const css = (shot) => `
  body * { visibility: hidden !important; }
  canvas, .yh-stamps, .yh-stamps *, .yh-scope, .yh-scope * { visibility: visible !important; }
  .yh-stamp b { transform: scale(2.1); }
  .yh-stamp.land { animation: none !important; } .yh-stamp.gone { transition: none !important; }
  ${shot.stampOnly ? "html, body, body div { background: transparent !important; } canvas, .yh-scope { visibility: hidden !important; }" : ""}`;

/** The HUD of a first-person take, alone on transparency and a size up so it reads in a video. A layer of its own, so
 *  the edit's punch-ins and shake move the world under it and never crop it. */
const HUD = [".yh-hp", ".yh-wp", ".yh-strip", ".yh-cross", ".yh-hit", ".yh-heat", ".yh-extra", ".yh-speed", ".yh-feed"];
const hudCss = `
  html, body { background: transparent !important; }
  html:root { --ui-scale: 1.6 !important; }
  body *, body canvas, .yh .yh-stamps, .yh .yh-stamps *, .yh .yh-scope, .yh .yh-scope * { visibility: hidden !important; }
  ${HUD.map((c) => `.yh ${c}, .yh ${c} *`).join(", ")} { visibility: visible !important; transition: none !important; animation: none !important; }`;

async function take(id, shot) {
  const dir = `${outRoot}/${id}`;
  if (!DRY) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); }
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript((name) => {
    try {
      localStorage.setItem("telemetry_consent", "no");
      if (name) localStorage.setItem("yeetpowder.playerProfile", JSON.stringify({ name, operator: "navy" }));
    } catch { /* blocked */ }
  }, shot.names?.[0]);
  await page.goto(`${base}?play&film&nomusic&quality=ultra&operator-detail=hd&${shot.query}${shot.aim ? "&aim" : ""}`);
  await page.waitForFunction(() => window.__film?.ready === true, null, { timeout: 120000 });
  await page.evaluate(async ([id, file]) => {
    const m = await import(file), base = await import("/tools/film/shots.mjs");
    window.__take = base.install(window.__film, id, m.SHOTS);
  }, [id, SHOT_FILE]);
  await page.waitForTimeout(shot.warm ?? 6000); // operator and weapon art streams in on the real clock
  await page.addStyleTag({ content: shot.fullHud ? shot.fullHud : css(shot) });
  await page.evaluate(() => window.__take.start());
  for (let i = 0; i < (shot.preroll ?? 30); i++) await page.evaluate(() => window.__film.step(1 / 60));
  await page.evaluate(() => window.__take.roll());
  const uneven = []; // frames that did not advance exactly 2 sim steps (1 in slow motion)
  let stamped = false;
  for (let i = 0; i < shot.frames; i++) {
    const [ran, due] = await page.evaluate((i) => {
      const f = window.__film, speed = window.__take.speed(i), before = f.sim.time;
      f.step(speed / 60);
      return [Math.round((f.sim.time - before) * 120), Math.round(2 * speed)];
    }, i);
    if (ran !== due) uneven.push([i, ran, due]);
    // moves the game only announces get their stamp from the same renderer, on the same cue
    if (shot.stamp && !stamped) {
      stamped = await page.evaluate(({ stamp, i }) => {
        const f = window.__film;
        const due = stamp.on ? f.sounds.some((s) => s[1].startsWith(stamp.on)) : i >= stamp.at;
        if (due) f.world.stamp(stamp.text);
        return due;
      }, { stamp: shot.stamp, i });
    }
    // a small stamp still fading under the headline is taken off, so the two never print through each other
    if (shot.under) await page.evaluate(({ hide, when }) => {
      const all = [...document.querySelectorAll(".yh-stamp")];
      if (all.some((e) => e.textContent.includes(when))) for (const e of all) if (e.textContent.includes(hide)) e.style.display = "none";
    }, shot.under);
    const name = `${dir}/f_${String(i).padStart(5, "0")}`;
    if (!DRY && i % EVERY === 0) {
      await page.screenshot(shot.stampOnly ? { path: `${name}.png`, omitBackground: true } : { path: `${name}.jpg`, type: "jpeg", quality: 95 });
      if (!shot.stampOnly && !shot.fullHud && shot.view !== "third") await page.screenshot({ path: `${dir}/h_${String(i).padStart(5, "0")}.png`, omitBackground: true, style: hudCss });
    }
  }
  const { sounds, events } = await page.evaluate(() => ({ sounds: window.__film.sounds, events: window.__film.events }));
  if (!DRY) writeFileSync(`${dir}/sounds.json`, JSON.stringify({ fps: FPS, sounds, events }));
  await page.close();
  console.log(`${id}: ${shot.frames} frames, ${sounds.length} sounds`);
  if (DRY) {
    console.log("  voice/hits " + sounds.filter((s) => /^(vo_|boom|kaboom|grenade|bonk|krak)/.test(s[1])).slice(0, 16).map((s) => `${s[0]}:${s[1]}`).join(" "));
    console.log("  events " + events.filter((e) => !/reload|dry|land|getUp|recover/.test(e[1])).slice(0, 24).map((e) => e.join(":")).join(" "));
  }
  if (uneven.length) console.error(`${id}: ${uneven.length} uneven sim frames ${JSON.stringify(uneven.slice(0, 8))}`);
  if (errors.length) console.error(`${id} page errors:\n  ${errors.slice(0, 6).join("\n  ")}`);
  const fired = !shot.expect || [...sounds, ...events].some((s) => s[1].startsWith(shot.expect));
  return { fired, clean: !errors.length && !uneven.length };
}

let failed = 0;
for (const id of ids) {
  const shot = SHOTS[id];
  if (!shot) { console.error(`no take "${id}" (have: ${Object.keys(SHOTS).join(", ")})`); failed++; continue; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { fired, clean } = await take(id, shot);
    if (!fired) console.error(`${id}: no ${shot.expect} (attempt ${attempt})`);
    if (fired || attempt === 3) { if (!fired || !clean) failed++; break; }
  }
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);

// ---------------------------------------------------------------------------
// end of capture.mjs
// ---------------------------------------------------------------------------
