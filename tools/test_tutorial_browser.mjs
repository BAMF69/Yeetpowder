import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({ logLevel: "silent", server: { host: "127.0.0.1", hmr: false } });
await server.listen();
let browser;
const errors = [];
const base = new URL(server.resolvedUrls.local[0]);
base.search = "nowarm&offline&quality=low";
const visible = (page, id) => page.locator(`.screen:not(.hidden) [data-item="${id}"]`).last();
const prompt = (page, pattern) => page.getByRole("status").filter({ hasText: pattern }).waitFor();
const action = (page, id) => visible(page, `tutorial.${id}`).click();
const menu = (page) => page.getByRole("button", { name: "Menu", exact: true }).click();
const world = (page, read) => page.evaluate(async (source) => {
  const { game } = await import("/src/main.ts");
  return new Function("world", source)(game.world);
}, read);

async function enter(page, url = base) {
  page.setDefaultTimeout(45_000);
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(url.href);
  await page.locator('[data-screen="title"]:not(.hidden)').click();
  await visible(page, "play").waitFor();
  await visible(page, "solo").click();
  await visible(page, "tutorial").click();
  await prompt(page, /violent repercussions/);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await prompt(page, /Pea Pistol/);
  assert.equal(await world(page, "return world.link"), null);
  assert.equal(await world(page, 'return world.sim.player.owned.includes("shotgun")'), true);
}

async function tapTouch(page, control, event, pointerId = 7) {
  await page.locator(`.yt-${control}`).dispatchEvent(event, { pointerId, pointerType: "touch" });
}

try {
  await mkdir("captures/progress", { recursive: true });
  browser = await chromium.launch();
  const desktop = await browser.newPage({ viewport: { width: 960, height: 600 } });
  await desktop.addInitScript(() => {
    const pad = { connected: true, id: "Xbox Controller", axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.tutorialTestPad = (index, held) => { pad.buttons[index] = { pressed: held, value: Number(held) }; };
    Object.defineProperty(navigator, "getGamepads", { value: () => [pad] });
  });
  await enter(desktop);
  await prompt(desktop, /Left-click to hit a target/i);
  await desktop.locator("#game canvas").click({ position: { x: 480, y: 300 } });
  await desktop.waitForFunction(() => Boolean(document.pointerLockElement));
  await desktop.screenshot({ path: "captures/progress/01-tutorial-basics.png" });
  await desktop.mouse.click(480, 300);
  await prompt(desktop, /Hold right-click to aim and reduce kickback/i);
  await desktop.waitForFunction(async () => {
    const { game } = await import("/src/main.ts");
    return game.world.sim.player.cooldown === 0 && game.world.sim.player.onGround;
  });
  await desktop.mouse.down({ button: "right" });
  await desktop.mouse.click(480, 300);
  await prompt(desktop, /Look down with the mouse\. Left-click to launch backwards onto the ledge\./);
  await desktop.mouse.up({ button: "right" });
  await desktop.screenshot({ path: "captures/progress/03-tutorial-launch.png" });
  await desktop.keyboard.press("Backspace");
  await desktop.waitForFunction(async () => {
    const { game } = await import("/src/main.ts");
    const p = game.world.sim.player;
    return p.weapon === "shotgun" && p.cooldown === 0 && p.pos.y === 0;
  });
  await desktop.mouse.click(480, 300);
  await prompt(desktop, /Left-click to shoot the dummy off the ledge!/);
  await desktop.evaluate(() => window.tutorialTestPad(7, true));
  await desktop.waitForFunction(async () => {
    const { game } = await import("/src/main.ts");
    return game.world.sim.player.mag.shotgun === 1 || game.world.tutorial.step === "walls";
  });
  await desktop.evaluate(() => window.tutorialTestPad(7, false));
  await prompt(desktop, /hard wall bonk/i);
  assert.equal(await world(desktop, "return world.sim.player.pos.y"), 5);
  await desktop.screenshot({ path: "captures/progress/04-tutorial-bonk.png" });
  await desktop.keyboard.press("Enter");
  await prompt(desktop, /less likely to get yeeted off your feet/i);
  assert.equal(await world(desktop, "return world.sim.player.pos.y"), 5);
  await desktop.keyboard.press("Enter");
  await prompt(desktop, /strong (?:enemy )?hit or blast/i);
  await desktop.waitForFunction(async () => {
    const { game } = await import("/src/main.ts");
    return !game.world.sim.helpless;
  });
  await desktop.keyboard.press("Escape");
  await visible(desktop, "tutorial.demo").waitFor();
  await action(desktop, "demo");
  await prompt(desktop, /Watch the get-up/i);
  await prompt(desktop, /strong (?:enemy )?hit or blast/i);
  await desktop.keyboard.press("Enter");
  await prompt(desktop, /Sakura.*during the swing/i);
  await desktop.evaluate(() => window.tutorialTestPad(3, true));
  await prompt(desktop, /Sakura.*Y.*RT/i);
  await desktop.evaluate(() => window.tutorialTestPad(3, false));
  await menu(desktop);
  await action(desktop, "skip_station");
  await prompt(desktop, /Reaper.*big backflip/i);
  await menu(desktop);
  await action(desktop, "skip_station");
  await prompt(desktop, /Kaboomerax.*rocket jump/i);
  await menu(desktop);
  await action(desktop, "skip_station");
  await visible(desktop, "tutorial.quick").waitFor();
  await visible(desktop, "tutorial.solo").waitFor();
  await action(desktop, "retry");
  await prompt(desktop, /violent repercussions/);
  await menu(desktop);
  await action(desktop, "exit");
  await visible(desktop, "sandbox").click();
  await desktop.locator('[data-screen="play"]:not(.hidden)').waitFor();
  assert.equal(await world(desktop, "return world.sim.player.owned.length"), 10);
  assert.equal(await world(desktop, "return world.sim.dummies.length"), 5);
  await desktop.close();

  const touch = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
  await touch.addInitScript(() => {
    window.tutorialMotionRequests = 0;
    Object.defineProperty(DeviceMotionEvent, "requestPermission", { value: async () => {
      window.tutorialMotionRequests++;
      return "denied";
    } });
  });
  const touchUrl = new URL(base);
  touchUrl.searchParams.set("touch", "");
  await enter(touch, touchUrl);
  await prompt(touch, /Tap FIRE/);
  // The engine tests cover the preceding recoil drills. Start the touch-only sequence at Sakura's hold drill.
  await world(touch, 'world.tutorial.startOptional("sakura-ultra"); world.resetTutorialDrill();');
  await prompt(touch, /Hold SLASH/);
  await tapTouch(touch, "slash", "pointerdown");
  await prompt(touch, /Tap FIRE to dash/);
  await tapTouch(touch, "slash", "pointerup");
  await touch.getByText("LET GO", { exact: true }).waitFor();
  await tapTouch(touch, "fire", "pointerdown", 8);
  await prompt(touch, /Tap LET GO/);
  await touch.screenshot({ path: "captures/progress/02-tutorial-touch.png" });
  // Reset to avoid a slow screenshot letting the live dash end before the release.
  await tapTouch(touch, "fire", "pointerup", 8);
  await world(touch, 'world.tutorial.startOptional("sakura-practice"); world.resetTutorialDrill();');
  await prompt(touch, /Sakura complete/);
  await menu(touch);
  assert.equal(await touch.evaluate(() => window.tutorialMotionRequests), 0);
  await action(touch, "motion_settings");
  await touch.getByLabel("Shake moves", { exact: true }).uncheck();
  await touch.locator(".yt-panel [data-close]").click();
  await action(touch, "try_shake");
  await touch.getByText(/Shake moves are off/).waitFor();
  assert.equal(await touch.evaluate(() => window.tutorialMotionRequests), 0);
  await action(touch, "motion_settings");
  await touch.getByLabel("Shake moves", { exact: true }).check();
  await touch.locator(".yt-panel [data-close]").click();
  await action(touch, "try_shake");
  await touch.getByText(/Motion is unavailable/).waitFor();
  assert.equal(await touch.evaluate(() => window.tutorialMotionRequests), 1);
  await visible(touch, "pause.resume").click();
  await touch.locator(".yt-fire").waitFor();
  await tapTouch(touch, "fire", "pointerdown");
  await touch.waitForFunction(async () => {
    const { game } = await import("/src/main.ts");
    return game.world.sim.player.mag.sakura === 5;
  });
  await tapTouch(touch, "fire", "pointerup");
  await menu(touch);
  await action(touch, "continue");
  await prompt(touch, /Reaper.*FIRE/);
  for (let i = 0; i < 2; i++) {
    await menu(touch);
    await action(touch, "skip_station");
  }
  await action(touch, "quick");
  await touch.locator('[data-screen="play"]:not(.hidden)').waitFor();
  assert.equal(await world(touch, "return world.partySession.offline"), true);
  assert.deepEqual(errors, []);
  console.log("Tutorial routes, keyboard and controller play, touch latch and motion denial, Sandbox and Quick Play passed.");
} finally {
  await browser?.close();
  await server.close();
}
