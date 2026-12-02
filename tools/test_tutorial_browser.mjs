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
async function menu(page) {
  if (await page.evaluate(() => Boolean(document.pointerLockElement))) await page.keyboard.press("Escape");
  else await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.locator('[data-screen="pause"]:not(.hidden)').waitFor();
}
const world = (page, read) => page.evaluate((source) => new Function("world", source)(window.tutorialTestGame.world), read);

async function enter(page, url = base) {
  page.setDefaultTimeout(45_000);
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(url.href);
  await page.locator('[data-screen="title"]:not(.hidden)').click();
  await visible(page, "play").waitFor();
  await visible(page, "solo").click();
  await visible(page, "tutorial").click();
  await prompt(page, /violent repercussions/);
  await page.evaluate(async () => { window.tutorialTestGame = (await import("/src/main.ts")).game; });
  await prompt(page, /\(Destroy me to move on\)/);
  assert.equal(await page.getByRole("button", { name: "Continue", exact: true }).count(), 0);
  assert.equal(await world(page, "return world.link"), null);
  assert.equal(await world(page, 'return world.sim.player.owned.includes("shotgun")'), false);
}

async function tapTouch(page, control, event, pointerId = 7) {
  await page.locator(`.yt-${control}`).dispatchEvent(event, { pointerId, pointerType: "touch" });
}

async function aimAtSign(page, target = "world.tutorial.board.center") {
  await page.waitForFunction(() => {
    const { sim } = window.tutorialTestGame.world, p = sim.player;
    return p.cooldown === 0 && p.reloading === 0 && p.onGround && !sim.helpless && Math.hypot(p.vel.x, p.vel.z) < 0.25;
  });
  await world(page, `
    const center = ${target}, eye = world.sim.eye();
    const x = center.x - eye.x, y = center.y - eye.y, z = center.z - eye.z;
    world.sim.player.yaw = Math.atan2(-x, -z);
    world.sim.player.pitch = Math.atan2(y, Math.hypot(x, z));
  `);
}

async function lockMouse(page) {
  if (await page.evaluate(() => Boolean(document.pointerLockElement))) return;
  await page.locator("#game canvas").click({ position: { x: 480, y: 300 } });
  await page.waitForFunction(() => Boolean(document.pointerLockElement));
}

async function shootSign(page) {
  await lockMouse(page);
  await aimAtSign(page);
  await fire(page);
}

// Avoid Playwright moving the synthetic cursor when the game has already locked it.
async function fire(page, aiming = false) {
  await world(page, `
    if (${aiming}) window.dispatchEvent(new MouseEvent("mousedown", { button: 2 }));
    window.dispatchEvent(new MouseEvent("mousedown", { button: 0 }));
    window.dispatchEvent(new MouseEvent("mouseup", { button: 0 }));
  `);
}

async function walkTo(page, x, z) {
  await page.keyboard.down("KeyW");
  try {
    await page.waitForFunction(({ x, z }) => {
      const p = window.tutorialTestGame.world.sim.player;
      const dx = x - p.pos.x, dz = z - p.pos.z;
      if (Math.hypot(dx, dz) < 0.35) return true;
      p.yaw = Math.atan2(-dx, -dz);
      p.pitch = 0;
      return false;
    }, { x, z });
  } finally {
    await page.keyboard.up("KeyW");
  }
}

// Stage the later shots on the marked spots. Real key movement is exercised on the opening route and on collection.
async function placeAt(page, x, y, z) {
  await world(page, `Object.assign(world.sim.player, { pos: { x: ${x}, y: ${y}, z: ${z} }, vel: { x: 0, y: 0, z: 0 }, onGround: true, spin: 0 });`);
}

async function checkBatchedMousePitch(page) {
  const pitch = await page.evaluate(() => {
    const world = window.tutorialTestGame.world;
    const player = world.sim.player;
    const original = player.pitch;
    const move = (movementY) => window.dispatchEvent(new MouseEvent("mousemove", { movementY }));
    const frame = () => { world.update(0.08); return player.pitch; };
    try {
      player.pitch = 0;
      move(-10);
      const small = frame();
      for (let i = 0; i < 8; i++) move(-65);
      const steps = Array.from({ length: 6 }, frame);
      move(-600);
      const beforeReverse = frame();
      move(10);
      const afterReverse = frame();
      const afterIdle = frame();
      return { small, steps, beforeReverse, afterReverse, afterIdle };
    } finally {
      player.pitch = original;
      world.placeCamera(0);
    }
  });
  assert(Math.abs(pitch.small - 0.022) < 0.0001, JSON.stringify(pitch));
  assert(pitch.steps.every((step, i) => step - (pitch.steps[i - 1] ?? pitch.small) <= Math.PI / 12 + 1e-6), JSON.stringify(pitch));
  assert(Math.abs(pitch.steps.at(-1) - 1.166) < 0.0001, JSON.stringify(pitch));
  assert(pitch.afterReverse < pitch.beforeReverse && pitch.afterReverse === pitch.afterIdle, JSON.stringify(pitch));
}

async function checkCrateCornerCamera(page) {
  await placeAt(page, 6.8, 0, -6.9);
  const pullback = await page.evaluate(async () => {
    const { NO_INPUT } = await import("/src/core/yeet/sim.ts");
    const world = window.tutorialTestGame.world;
    const sim = world.sim;
    Object.assign(sim.player, {
      weapon: "axe", yaw: -Math.PI / 2, pitch: 0, cooldown: 0, grenadeCd: 0, axeGrenades: 1,
    });
    Object.assign(world, { third: 0, flight: 0, aim: 0, kickT: 99, flipT: 99 });
    world.placeCamera(0);
    let previous = 0, maxIncrease = 0, furthest = 0;
    for (let tick = 0; tick < 65; tick++) {
      for (const event of sim.step({ ...NO_INPUT, moveZ: 1, slashHeld: tick < 5, firePressed: tick === 2 })) {
        world.onEvent(event);
      }
      world.placeCamera(sim.t.step);
      const eye = sim.eye(), camera = world.camera.position;
      const distance = Math.hypot(camera.x - eye.x, camera.y - eye.y, camera.z - eye.z);
      maxIncrease = Math.max(maxIncrease, distance - previous);
      furthest = Math.max(furthest, distance);
      previous = distance;
    }
    return { maxIncrease, furthest };
  });
  assert(pullback.furthest > 3, `grenade slash should still pull back: ${JSON.stringify(pullback)}`);
  assert(pullback.maxIncrease < 0.4, `camera jumped at the crate corner: ${JSON.stringify(pullback)}`);
}

try {
  await mkdir("captures/progress", { recursive: true });
  browser = await chromium.launch();
  const opening = await browser.newPage({ viewport: { width: 960, height: 600 } });
  opening.setDefaultTimeout(45_000);
  opening.on("pageerror", (error) => errors.push(String(error)));
  const warmUrl = new URL(base);
  warmUrl.search = "warm&offline&quality=low";
  await opening.goto(warmUrl.href);
  await opening.locator('[data-screen="title"]:not(.hidden)').click();
  const watching = opening.locator(".rs-join:not([hidden])");
  const join = watching.getByRole("button", { name: "Join", exact: true });
  const tutorial = watching.getByRole("button", { name: "Tutorial", exact: true });
  await join.focus();
  await opening.keyboard.press("Tab");
  assert.equal(await tutorial.evaluate((el) => document.activeElement === el), true);
  assert((await tutorial.boundingBox()).height >= 48);
  await opening.keyboard.press("Enter");
  await prompt(opening, /Destroy me to move on/);
  assert.equal(await watching.count(), 0);
  await opening.close();

  const desktop = await browser.newPage({ viewport: { width: 960, height: 600 } });
  await desktop.addInitScript(() => {
    localStorage.setItem("yeetpowder.autoSpawn", "1");
    const pad = { connected: true, id: "Xbox Controller", axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.tutorialTestPad = (index, held) => { pad.buttons[index] = { pressed: held, value: Number(held) }; };
    Object.defineProperty(navigator, "getGamepads", { value: () => [pad] });
  });
  await enter(desktop);
  await desktop.getByRole("button", { name: "Fullscreen", exact: true }).click();
  await desktop.waitForFunction(() => !!document.fullscreenElement);
  await desktop.evaluate(() => document.exitFullscreen());
  await desktop.keyboard.press("Enter");
  await prompt(desktop, /violent repercussions/);
  await lockMouse(desktop);
  await checkBatchedMousePitch(desktop);
  assert(await world(desktop, "return world.tutorialSign.face.visible && world.tutorialPistolSign.face.visible"));
  await desktop.screenshot({ path: "captures/progress/01-tutorial-basics.png" });
  await desktop.mouse.click(480, 300);
  await prompt(desktop, /Pea Pistol - Left click to fire\. Brace for the kick!/i);
  assert(await world(desktop, "return Number.isFinite(world.tutorialSign.age)"));
  await walkTo(desktop, 1.5, 12.4);
  await shootSign(desktop);
  await prompt(desktop, /Hold right-click to aim and reduce kickback/i);
  await placeAt(desktop, 7.3, 0, 8.3);
  await aimAtSign(desktop);
  await fire(desktop, true);
  await prompt(desktop, /yellow ring.*2 or the scroll wheel/i);
  await world(desktop, 'window.dispatchEvent(new MouseEvent("mouseup", { button: 2 }));');
  assert.equal(await world(desktop, "return world.sim.player.weapon"), "pistol");
  assert(await world(desktop, "return world.tutorialLaunchSign.face.visible"));
  await placeAt(desktop, -6, 0, -16);
  await desktop.mouse.wheel(0, 120);
  await desktop.waitForFunction(() => window.tutorialTestGame.world.sim.player.weapon === "shotgun");
  await aimAtSign(desktop);
  await desktop.screenshot({ path: "captures/progress/03-tutorial-launch.png" });
  await aimAtSign(desktop, "{ x: -5.59, y: 0.035, z: -16 }");
  await fire(desktop);
  await prompt(desktop, /Left-click to shoot the dummy off the ledge!/);
  assert.equal(await world(desktop, "return world.sim.player.pos.y"), 5);
  assert.equal(await world(desktop, "return world.tutorialLaunchSign.age"), Infinity);
  await placeAt(desktop, -12.8, 5, -15);
  await aimAtSign(desktop, "{ x: -9.4, y: 6, z: -15 }");
  await fire(desktop);
  await prompt(desktop, /hard wall bonk/i);
  assert(await world(desktop, "return !world.tutorialLaunchSign.face.visible && Number.isFinite(world.tutorialLaunchSign.age)"));
  assert.equal(await world(desktop, "return world.sim.player.weapon"), "shotgun");
  await desktop.keyboard.press("Digit1");
  await placeAt(desktop, -12, 5, -16.7);
  await shootSign(desktop);
  await prompt(desktop, /less likely to get yeeted off your feet/i);
  await placeAt(desktop, -16.1, 5, -16.5);
  await shootSign(desktop);
  await prompt(desktop, /A strong enemy hit or blast can knock you down even when still\./);
  await placeAt(desktop, -16.1, 5, -15.1);
  await shootSign(desktop);
  await prompt(desktop, /Stand still in the pink ring/);
  await placeAt(desktop, -14, 5, -15.5);
  await prompt(desktop, /Equip .*Sakura.*scroll wheel/i);
  await placeAt(desktop, 10.5, 0, 9.2);
  await desktop.keyboard.press("Digit6");
  await prompt(desktop, /Sakura.*Press F.*lunge/i);
  await desktop.evaluate(() => window.tutorialTestPad(3, true));
  await prompt(desktop, /Sakura.*Press Y.*lunge/i);
  await desktop.evaluate(() => window.tutorialTestPad(3, false));
  for (const label of [/Equip Reaper.*scroll wheel/i, /Equip Kaboomerax/i]) {
    await menu(desktop);
    await action(desktop, "skip_station");
    await prompt(desktop, label);
  }
  await menu(desktop);
  await action(desktop, "skip_station");
  await prompt(desktop, /COME CHECK THIS OUT/);
  await menu(desktop);
  await action(desktop, "reset");
  await prompt(desktop, /Walk over the green health pack/);
  assert.equal(await world(desktop, "return world.sim.explosives.length"), 1);
  await lockMouse(desktop);
  await placeAt(desktop, -9.65, 0, -8);
  await prompt(desktop, /Use V to heal/);
  assert.equal(await world(desktop, "return world.sim.player.hp"), 15);
  await desktop.keyboard.press("KeyV");
  await visible(desktop, "tutorial.free_practice").waitFor();
  const loadout = await world(desktop, "return { pos: world.sim.player.pos, weapon: world.sim.player.weapon }");
  await action(desktop, "free_practice");
  await prompt(desktop, /Walk over weapon pickups/);
  assert.deepEqual(await world(desktop, "return { pos: world.sim.player.pos, weapon: world.sim.player.weapon }"), loadout);
  assert(await world(desktop, "return world.sim.dummies.length > 1 && world.views.length === world.sim.dummies.length"));
  assert.equal(await world(desktop, 'return world.sim.pickups.filter((p) => p.weapon !== "health").length'), 5);
  await walkTo(desktop, 5.4, 4.5);
  assert(await world(desktop, 'return world.sim.player.owned.includes("sniper")'));
  assert.equal(await world(desktop, "return world.sim.player.weapon"), "sniper");
  await placeAt(desktop, 19.5, 0, 10);
  await world(desktop, "world.sim.player.hp = 1; world.sim.player.vel.x = 40;");
  await desktop.locator(".yh-banner.knockout").filter({ hasText: /Knocked out by\s+BONK/i }).waitFor();
  await desktop.keyboard.press("Space");
  const respawn = desktop.locator('[data-screen="respawn"]:not([hidden])');
  assert.equal(await respawn.count(), 0);
  await respawn.waitFor();
  assert(await world(desktop, "return world.sim.player.dead <= 25 && world.sim.player.dead > 24"));
  const spawn = respawn.locator('[data-item="spawn"]');
  assert(await spawn.isEnabled());
  assert.equal(await respawn.locator('[data-item="auto"]').count(), 0);
  assert.equal(await respawn.locator(".rs-count").textContent(), "");
  assert.equal(await desktop.evaluate(() => localStorage.getItem("yeetpowder.autoSpawn")), "1");
  await spawn.click();
  await respawn.waitFor({ state: "hidden" });
  await checkCrateCornerCamera(desktop);
  await menu(desktop);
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
  await tapTouch(touch, "fire", "pointerdown");
  await tapTouch(touch, "fire", "pointerup");
  await prompt(touch, /Tap FIRE/);
  await world(touch, 'world.tutorial.startStep("sakura-ultra"); world.slotTap = 5;');
  await prompt(touch, /Release SLASH while dashing/);
  await tapTouch(touch, "slash", "pointerdown");
  await touch.waitForFunction(() => window.tutorialTestGame.world.touch.holdActive);
  await tapTouch(touch, "slash", "pointerup");
  await prompt(touch, /Tap LET GO while dashing/);
  await world(touch, 'world.tutorial.startStep("sakura-shake-lunge");');
  await prompt(touch, /Shake left or right/);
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
  for (let i = 0; i < 3; i++) {
    await menu(touch);
    await action(touch, "skip_station");
  }
  await prompt(touch, /COME CHECK THIS OUT/);
  await placeAt(touch, -9.65, 0, -8);
  await prompt(touch, /Use \+ to heal/);
  await tapTouch(touch, "heal", "pointerdown");
  await tapTouch(touch, "heal", "pointerup");
  await visible(touch, "tutorial.quick").waitFor();
  await action(touch, "quick");
  await touch.locator('[data-screen="play"]:not(.hidden)').waitFor();
  assert.equal(await world(touch, "return world.partySession.offline"), true);
  assert.deepEqual(errors, []);
  console.log("Opening Tutorial button, tutorial route, fullscreen, healing, retry, manual respawn, mouse pitch, camera clearance, pickups, control prompts, Sandbox and Quick Play passed.");
} finally {
  await browser?.close();
  await server.close();
}
