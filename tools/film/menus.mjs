// ---------------------------------------------------------------------------
// menus.mjs
// Purpose : The social media pack's menu screens: the title card's pink burst (still and video), the main menu, the
//           join screen over a live match, the operator picker and operator portraits.
// Usage   : node tools/film/menus.mjs   writes captures/social/screens/
// Notes   : Own Vite dev server, headed Chromium. ?offline keeps the warm start's match local (bots, no public rooms);
//           navigator.webdriver is reported false so the warm start runs as it does for a visitor (core/warmRules).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdirSync, rmSync } from "node:fs";

const OUT = "captures/social/screens";
mkdirSync(OUT, { recursive: true });
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 5238, strictPort: false, open: false, hmr: false, watch: null } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--enable-gpu", "--mute-audio"] });
const errors = [];
const TIDY = ".sh-version, .version, .hudbar, .yd { display: none !important; }";

async function open(video) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1280, height: 720 } } } : { deviceScaleFactor: 1.5 }) });
  await context.addInitScript(() => {
    localStorage.setItem("telemetry_consent", "no");
    localStorage.setItem("yeetpowder.playerProfile", JSON.stringify({ name: "YeetMastah", operator: "navy" }));
    Object.defineProperty(navigator, "webdriver", { get: () => false });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on("pageerror", (e) => errors.push(String(e)));
  return { context, page };
}
const shot = async (page, name) => { await page.screenshot({ path: `${OUT}/${name}.png`, style: TIDY }); };
/** The "Version 0.1.0" corner line has no class of its own: hide whatever holds that text. */
const noVersion = (page) => page.evaluate(() => {
  for (const e of document.querySelectorAll("body *")) if (!e.children.length && /^Version /.test(e.textContent ?? "")) e.style.visibility = "hidden";
});

try {
  { // the title: a video of the burst, and stills along it
    const { context, page } = await open(true);
    await page.goto(`${base}?offline`);
    await page.locator('[data-screen="title"]').waitFor();
    await noVersion(page);
    await page.waitForTimeout(5000);
    const video = page.video();
    await context.close();
    rmSync(`${OUT}/title.webm`, { force: true });
    await video.saveAs(`${OUT}/title.webm`);
  }
  {
    const { context, page } = await open(false);
    await page.goto(`${base}?offline`);
    await page.locator('[data-screen="title"]').waitFor();
    await noVersion(page);
    for (let i = 0; i < 8; i++) await shot(page, `burst_${i}`);
    await page.waitForTimeout(9000); // the warm start joins its match behind the title
    await noVersion(page);
    await shot(page, "title_press");
    await page.keyboard.press("Space");
    await page.waitForTimeout(6000);
    // the offline match's bots, renamed so the scoreboard reads like a lobby of players
    console.log("renamed:", await page.evaluate(async () => {
      const { game } = await import("/src/main.ts");
      const room = game.world?.session?.transport?.room;
      const names = ["EXPLOSIONGOD", "BonkLord", "SharkSnack", "SirYeetsalot", "BoomstickBetty", "AirTimeAndy", "RecoilRita", "GatlingGoose"];
      room?.profiles.forEach((p, i) => { p.name = names[i % names.length]; });
      return !!room;
    }));
    await page.waitForTimeout(4000);
    // the camera follows one fighter after another, so the match is on screen behind the card
    for (let i = 0; i < 40; i++) {
      if (i % 5 === 0) {
        await page.evaluate(async (n) => { const { game } = await import("/src/main.ts"); game.world.overview = false; game.world.target = n; }, i / 5);
        await page.waitForTimeout(900);
      }
      await shot(page, `join_${i}`);
      await page.waitForTimeout(500);
    }
    console.log("join:", await page.evaluate(() => document.body.innerText.slice(0, 200).split("\n").join(" | ")));
    await context.close();
  }
  { // main menu, then the operator picker
    const { context, page } = await open(false);
    await page.goto(`${base}?nowarm`);
    await page.locator('[data-screen="title"]').waitFor();
    await page.waitForTimeout(3000);
    await page.mouse.click(640, 360);
    await page.waitForTimeout(1000);
    await page.keyboard.press("Space");
    await page.locator('[data-item="operator"]').waitFor();
    await page.waitForTimeout(6000);
    await noVersion(page);
    await shot(page, "menu");
    await page.locator('[data-item="operator"]').click();
    await page.locator('[data-screen="player-profile"]').waitFor();
    await page.waitForTimeout(4000);
    await noVersion(page);
    await shot(page, "picker");
    for (const op of ["samurai-titan", "alien-t-pose", "t-pose-robot", "ninja", "samurai-warrior", "camo-soldier"]) {
      const choice = page.locator(`.mk-opchoice[data-op="${op}"]`);
      if (!(await choice.count())) { console.log(`no operator ${op}`); continue; }
      await choice.click();
      await page.waitForTimeout(4000);
      await noVersion(page);
      await shot(page, `op_${op}`);
    }
    await context.close();
  }
} finally {
  if (errors.length) console.error(errors.slice(0, 8).join("\n"));
  await browser.close();
  await server.close();
}

// ---------------------------------------------------------------------------
// end of menus.mjs
// ---------------------------------------------------------------------------
