// ---------------------------------------------------------------------------
// screens.mjs
// Purpose : The social media pack's app screens, from the running game: 4-player split screen mid-fight, the TV with a
//           phone controller, and the Yeet of the Match replay.
// Usage   : node tools/film/screens.mjs <couch,tv,replay|all>   writes captures/social/screens/
// Notes   : Own Vite dev server (test hooks reach the live world through /src/main.ts, as the browser tests do); headed
//           Chromium on the real GPU. ?local-link stands in for PeerJS between the TV and phone pages.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "captures/social/screens";
mkdirSync(OUT, { recursive: true });
const CAST = [["YeetMastah", "navy"], ["EXPLOSIONGOD", "samurai-titan"], ["BonkLord", "alien-t-pose"], ["SirYeetsalot", "t-pose-robot"]];
/** Page chrome that is not part of the picture: the pause bar, the fullscreen chip, hints. */
const CLEAN = ".hudbar, .yt-top, .yh-debugtag, .yh-click, .yh-hint, .yd { display: none !important; }";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 5236, strictPort: false, open: false, hmr: false, watch: null } });
await server.listen();
const base = server.resolvedUrls.local[0];
const ARGS = ["--use-angle=d3d11", "--enable-gpu", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"];
const browser = await chromium.launch({ headless: false, args: ARGS });
// TV and phones are several pages at once: headed, the TV is a background tab and stops; headless runs them all
const hidden = await chromium.launch({ headless: true, args: ARGS });
const errors = [];

async function context(viewport, dirs, scale = 1.5, host = browser) {
  const c = await host.newContext({ viewport, deviceScaleFactor: scale });
  await c.addInitScript((dirs) => {
    for (const dir of dirs) localStorage.setItem(`${dir}/settings.json`, JSON.stringify({ version: 1, telemetry: { consent: "no" } }));
    localStorage.setItem("telemetry_consent", "no");
    localStorage.setItem("yeetpowder.playerProfile", JSON.stringify({ name: "YeetMastah", operator: "navy" }));
    window.__pads = Array.from({ length: 4 }, (_, i) => ({ id: `pad ${i}`, index: i, connected: true, mapping: "standard", axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }));
    Object.defineProperty(navigator, "getGamepads", { value: () => window.__pads });
  }, dirs);
  return c;
}
function watch(page, name) {
  page.setDefaultTimeout(120000);
  page.on("pageerror", (e) => errors.push(`${name}: ${e}`));
  return page;
}
const world = (page, source, arg) => page.evaluate(async ([src, a]) => { const { game } = await import("/src/main.ts"); return new Function("world", "arg", src)(game.world, a); }, [source, arg]);
const ready = (page) => page.waitForFunction(async () => { const { game } = await import("/src/main.ts"); return !!(game.loaded && game.world); }, null, { polling: 250 });

/** Four of them in a huddle, facing each other, with guns that throw people about. */
const HUDDLE = `
  const r = world.room, names = arg;
  names.forEach(([name, operator], i) => r.setProfile(i, { name, operator }));
  const guns = ["shotgun", "rocket", "copter", "shotgun"];
  r.sim.players.slice(0, 4).forEach((p, i) => {
    const a = i * Math.PI / 2 + 0.5, d = 4.2;
    p.pos = { x: Math.sin(a) * d, y: 0, z: Math.cos(a) * d }; p.vel = { x: 0, y: 0, z: 0 };
    p.yaw = a; p.pitch = -0.08; p.hp = 100; p.dead = 0;
    if (!p.owned.includes(guns[i])) p.owned.push(guns[i]);
    p.weapon = guns[i]; p.mag[guns[i]] = 30;
  });
  return true;`;

async function couch() {
  const c = await context({ width: 1280, height: 720 }, ["social"]);
  const page = watch(await c.newPage(), "couch");
  await page.goto(`${base}?data-dir=social&play&couch=4&level=coliseum`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-screen="loading"]').waitFor({ state: "detached" });
  await page.locator('[data-player="4"]').waitFor();
  await ready(page);
  await page.addStyleTag({ content: CLEAN });
  await world(page, "world.controls.keyboard = false; return true;"); // every seat on a (stand-in) controller
  await page.waitForTimeout(8000); // operator art streams in
  await world(page, HUDDLE, CAST);
  await page.waitForTimeout(1200);
  await world(page, HUDDLE, CAST);
  const trigger = (i, down) => page.evaluate(([i, down]) => { window.__pads[i].buttons[7] = { pressed: down, value: down ? 1 : 0 }; }, [i, down]);
  await page.screenshot({ path: `${OUT}/couch_0.png` });
  for (const i of [1, 2]) await trigger(i, true);
  for (let n = 1; n <= 14; n++) {
    if (n === 3) await trigger(0, true);
    if (n === 6) await trigger(3, true);
    if (n === 5) await trigger(1, false);
    await page.screenshot({ path: `${OUT}/couch_${n}.png` });
  }
  await c.close();
}

async function tv() {
  const c = await context({ width: 1280, height: 720 }, ["social", "pad1", "pad2", "pad3", "pad4"], 1.5, hidden);
  const screen = watch(await c.newPage(), "tv");
  await screen.goto(`${base}?data-dir=social`, { waitUntil: "domcontentloaded" });
  const o = await screen.evaluate(async () => { const m = await import("/src/net/tvCouch.ts"); return m.encodeTvOptions(m.tvOptions({ level: "coliseum", scoreLimit: 10 })); });
  await screen.goto(`${base}?data-dir=social&tv&o=${o}&local-link`, { waitUntil: "domcontentloaded" });
  await screen.locator('[data-screen="loading"]').waitFor({ state: "detached" });
  await ready(screen);
  await screen.locator(".ya-join.big.on .qr svg").waitFor();
  const code = (await screen.locator(".ya-join .code").innerText()).trim();
  await screen.addStyleTag({ content: CLEAN });
  await screen.waitForTimeout(4000);
  await screen.screenshot({ path: `${OUT}/tv_lobby.png` });
  const phones = [];
  for (let n = 1; n <= 2; n++) {
    const pc = watch(await c.newPage(), `pad${n}`);
    await pc.setViewportSize({ width: 844, height: 390 });
    await pc.goto(`${base}?data-dir=pad${n}&pad=${code}&local-link&touch`, { waitUntil: "domcontentloaded" });
    await ready(pc);
    await pc.locator(".pw .seat").waitFor();
    phones.push(pc);
  }
  await phones[0].getByRole("button", { name: "START MATCH" }).dispatchEvent("pointerdown");
  await phones[0].getByText("Look at the shared screen").waitFor();
  await screen.waitForTimeout(5000);
  await world(screen, `const r = world.room; arg.slice(0, 2).forEach(([name, operator], i) => r.setProfile(i, { name, operator }));
    r.sim.players.slice(0, 2).forEach((p, i) => { p.pos = { x: 0, y: 0, z: i ? -3.5 : 3.5 }; p.vel = { x: 0, y: 0, z: 0 }; p.yaw = i ? Math.PI : 0; p.pitch = -0.05;
      if (!p.owned.includes("shotgun")) p.owned.push("shotgun"); p.weapon = "shotgun"; p.mag.shotgun = 2; }); return true;`, CAST);
  await screen.waitForTimeout(2500);
  // the join card is hidden here: its QR points at this dev server, which nobody scanning a post could reach
  await screen.addStyleTag({ content: ".ya-join { display: none !important; }" });
  await phones[0].screenshot({ path: `${OUT}/phone.png` });
  await phones[1].getByText("FIRE", { exact: true }).dispatchEvent("pointerdown");
  await screen.waitForTimeout(60);
  await phones[0].getByText("FIRE", { exact: true }).dispatchEvent("pointerdown");
  for (let n = 0; n < 6; n++) await screen.screenshot({ path: `${OUT}/tv_match_${n}.png` });
  await c.close();
}

async function replay() {
  const c = await context({ width: 1280, height: 720 }, ["social"]);
  const page = watch(await c.newPage(), "replay");
  await page.goto(`${base}?data-dir=social&play&couch=2&level=coliseum`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-screen="loading"]').waitFor({ state: "detached" });
  await page.locator('[data-player="2"]').waitFor();
  await ready(page);
  await page.addStyleTag({ content: CLEAN });
  await page.waitForTimeout(8000);
  await world(page, HUDDLE.replace("slice(0, 4)", "slice(0, 2)").replace("names.forEach", "names.slice(0, 2).forEach"), CAST);
  await page.waitForTimeout(1500);
  // the winner takes the match's biggest flight (the highlight follows whoever was yeeted and shows their speed)
  await world(page, "world.room.sim.players.forEach(p => { p.hp = 1000; }); world.room.sim.players[0].vel = { x: 12, y: 36, z: 9 }; return true;");
  await page.waitForTimeout(120);
  await world(page, "const r=world.room,ev=[]; r.sim.cur=1; r.sim.hitTarget(1000,{x:0,y:0,z:1},1e6,0,r.sim.players[1].pos,ev); r.recorder.record(r.sim.time,r.sim.players,r.active,ev); r.sim.kos[0]=r.options.scoreLimit; return true;");
  const skip = page.getByRole("button", { name: "Skip replay", exact: true }), cont = page.getByRole("button", { name: "Continue", exact: true });
  await skip.or(cont).first().waitFor();
  // The winner card can come up without its replay ("Continue") when the match ends on a forced frame like this one:
  // hand the world the room's own clip and play it with the game's own function.
  if (await cont.isVisible()) {
    console.log("replay: card had no replay, playing the room's clip");
    await world(page, "world.cinema.stop(); world.replay = world.room.snapshot(false).replay; world.playReplay(); return true;");
  }
  await skip.waitFor({ timeout: 8000 });
  await page.addStyleTag({ content: ".bz-btn { display: none !important; }" });
  const start = Date.now();
  await page.waitForTimeout(1500);
  // the spoken line names the seat ("Player one wins!") under the gamertag banner: leave the caption off this one
  await page.screenshot({ path: `${OUT}/replay_wins.png`, style: "#subtitles { display: none !important; }" });
  let kept = false;
  // winner card 5 s, then the kill and victim cams (9 s), then the flight with the name and speed
  for (let n = 0; Date.now() - start < 24000; n++) {
    const title = await page.evaluate(() => document.querySelector(".bz-title")?.textContent ?? "");
    // the still for the pack: the flight with the name, speed and the KNOCKOUT stamp up
    if (!kept && /y\/s/.test(title) && await page.evaluate(() => /KNOCKOUT/.test(document.querySelector(".replay-stamps")?.textContent ?? ""))) {
      await page.screenshot({ path: `${OUT}/yotm.png` });
      kept = true;
    }
    if (/y\/s|yeters/.test(title)) await page.screenshot({ path: `${OUT}/replay_${String(n).padStart(2, "0")}.png` });
    await page.waitForTimeout(120);
  }
  await c.close();
}

const want = !process.argv[2] || process.argv[2] === "all" ? ["couch", "tv", "replay"] : process.argv[2].split(",");
try {
  for (const w of want) { await { couch, tv, replay }[w](); console.log(`${w}: done`); }
} finally {
  if (errors.length) console.error(errors.slice(0, 8).join("\n"));
  await browser.close();
  await hidden.close();
  await server.close();
}

// ---------------------------------------------------------------------------
// end of screens.mjs
// ---------------------------------------------------------------------------
