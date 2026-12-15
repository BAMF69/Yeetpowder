// ---------------------------------------------------------------------------
// test_tv_browser.mjs
// Purpose : TV couch end to end in one headless browser (ADR 0010): a TV page hosts the room and shows the join QR;
//           phone pages open its link and join as controllers; the TV re-splits 1 -> 2 -> 4 -> 3 views as they come
//           and go; the captain's START begins the match; a phone's stick moves only its own player; a fifth phone
//           is turned away; hits reach the right view's HUD. Streamer protection (couchGuard.ts): each new phone waits
//           for the TV's Allow; Deny, Lock (pause menu) and Kick refuse phones in words; a seated phone still reclaims.
// Usage   : node tools/test_tv_browser.mjs        (stills in captures/progress/tv-*.png and pad-*.png)
// Notes   : Pages share one browser context, so ?local-link (a BroadcastChannel, localLink.ts) stands in for PeerJS:
//           the public broker is not reachable from CI or the cloud container. Software rendering: no frame-rate claim.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

await mkdir('captures/progress', { recursive: true });
const server = await createServer({ logLevel: 'silent', server: { host: '127.0.0.1', port: 4190, strictPort: false, open: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
await context.addInitScript(() => {
  for (const dir of ['tv-qa', 'pad1', 'pad2', 'pad3', 'pad4', 'pad5', 'pad6', 'pad7'])
    localStorage.setItem(`${dir}/settings.json`, JSON.stringify({ version: 1, display: { frame_cap: 20 }, telemetry: { consent: 'no' } }));
});
const errors = [];
const watch = (page, name) => {
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(`${name}: ${String(e)}`));
  return page;
};
const world = (page, source) => page.evaluate(async (src) => { const { game } = await import('/src/main.ts'); return new Function('world', src)(game.world); }, source);
async function poll(read, label, ms = 120000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) { if (await read()) return; await new Promise((r) => setTimeout(r, 150)); }
  throw new Error('Timed out: ' + label);
}
const ready = (page) => poll(() => page.evaluate(async () => { const { game } = await import('/src/main.ts'); return !!(game.loaded && game.world); }), 'world ready');
const views = (tv) => tv.locator('[data-player]').count();

const tv = watch(await context.newPage(), 'tv');
await tv.setViewportSize({ width: 1280, height: 720 });
const pads = [];
async function phone(n, code, allow = true) {
  const page = watch(await context.newPage(), `pad${n}`);
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto(`${base}?data-dir=pad${n}&pad=${code}&local-link&touch&noart`, { waitUntil: 'domcontentloaded' });
  await ready(page);
  pads.push(page);
  if (allow) await admit(page);
  return page;
}
/** A new phone waits for the host (couchGuard.ts): it says so, the TV shows the request, the TV's Allow lets it in. */
async function admit(page) {
  await page.getByText('Waiting for the host to let you in').waitFor();
  await tv.locator('.ya-ask:not([hidden]) button.cta').first().click();
}

try {
  // the options a cast link carries: coliseum, first to 5 KOs, no bots
  await tv.goto(`${base}?data-dir=tv-qa`, { waitUntil: 'domcontentloaded' });
  const o = await tv.evaluate(async () => { const m = await import('/src/net/tvCouch.ts'); return m.encodeTvOptions(m.tvOptions({ level: 'coliseum', scoreLimit: 5 })); });
  await tv.goto(`${base}?data-dir=tv-qa&tv&o=${o}&local-link&noart`, { waitUntil: 'domcontentloaded' });
  await tv.locator('[data-screen="loading"]').waitFor({ state: 'detached' });
  await ready(tv);
  await tv.locator('.ya-join.big.on .qr svg').waitFor();
  const code = (await tv.locator('.ya-join .code').innerText()).trim();
  assert.match(code, /^[A-Z]{4}$/, 'the TV shows a room code');
  assert.equal(await views(tv), 0);
  await tv.screenshot({ path: 'captures/progress/tv-01-lobby.png' });
  console.log(`TV lobby up: room ${code}, big join QR, no views`);

  const p1 = await phone(1, code, false);
  await p1.getByText('Waiting for the host to let you in').waitFor();
  await tv.locator('.ya-ask:not([hidden])').getByText(/wants to join/i).waitFor();
  assert.equal(await views(tv), 0, 'no seat before the host allows it');
  await tv.screenshot({ path: 'captures/progress/tv-01b-join-request.png' });
  await tv.locator('.ya-ask button.cta').first().click();
  await p1.locator('.pw .seat').waitFor();
  assert.equal(await tv.locator('.ya-ask[hidden]').count(), 1, 'the request card goes once answered');
  console.log('Phone 1 waited for the TV, which allowed it');
  assert.equal((await p1.locator('.pw .seat').innerText()).trim(), 'P1');
  await poll(async () => (await views(tv)) === 1, 'one view');
  assert.match(await p1.locator('.pw').innerText(), /FULL SCREEN/i);
  await tv.locator('.ya-join.small.at-1.on').waitFor();
  await tv.screenshot({ path: 'captures/progress/tv-02-one-phone.png' });
  console.log('Phone 1 joined: TV went full screen with a small join card top right');

  const p2 = await phone(2, code);
  await poll(async () => (await views(tv)) === 2, 'two views');
  await p1.getByRole('button', { name: 'START MATCH' }).waitFor();
  assert.match(await p2.locator('.pw').innerText(), /BOTTOM/i);
  assert.match(await p2.locator('.pw').innerText(), /starts the match/i, 'phone 2 waits for the captain');
  await tv.screenshot({ path: 'captures/progress/tv-03-two-phones.png' });
  await p1.screenshot({ path: 'captures/progress/pad-01-captain.png' });
  console.log('Phone 2 joined: TV split top/bottom; phone 1 is captain with START');

  await p1.getByRole('button', { name: 'START MATCH' }).dispatchEvent('pointerdown');
  await poll(() => world(tv, 'return world.room.match.phase === "playing";'), 'match started');
  await p1.getByText(/Look at the (TV|shared screen)/i).waitFor();
  console.log('Captain START began the match');

  // phone 2 pushes its stick right: only player 2 moves on the TV
  await world(tv, 'world.room.sim.players.forEach(p => { p.hp = 1e6; }); return true;');
  const before = await world(tv, 'return world.room.sim.players.map(p => ({ ...p.pos }));');
  await p2.mouse.move(120, 260); await p2.mouse.down(); await p2.mouse.move(200, 260, { steps: 4 });
  await poll(async () => { const p = await world(tv, 'return world.room.sim.players[1].pos;'); return Math.hypot(p.x - before[1].x, p.z - before[1].z) > 0.8; }, 'phone 2 moves player 2');
  await p2.mouse.up();
  const after = await world(tv, 'return world.room.sim.players.map(p => ({ ...p.pos }));');
  assert(Math.hypot(after[0].x - before[0].x, after[0].z - before[0].z) < 0.05, 'phone 2 must not move player 1');
  console.log('Phone 2 stick moved only player 2 on the TV');

  // hits: the shooter's view gets the hit marker, the target's view the damage wedge; the target phone buzzes
  await world(tv, 'world.event({ type: "pvpHit", by: 0, target: 1, damage: 10, at: world.sim.players[1].pos }); return true;');
  assert.equal(await tv.locator('[data-player="1"] .yh-hit.on').count(), 1, 'shooter view shows the hit marker');
  assert.equal(await tv.locator('[data-player="2"] .yh-wedge.on').count(), 1, 'target view shows the damage wedge');
  assert.equal(await tv.locator('[data-player="1"] .yh-wedge.on').count(), 0);
  console.log('Hit marker and damage wedge landed in the right views');

  const p3 = await phone(3, code);
  await poll(async () => (await views(tv)) === 3, 'three views');
  await tv.locator('.ya-join.small.at-3.on').waitFor();
  await tv.screenshot({ path: 'captures/progress/tv-04-three-phones.png' });
  const p4 = await phone(4, code);
  await poll(async () => (await views(tv)) === 4, 'four views');
  assert.equal(await tv.locator('.ya-join.on').count(), 0, 'a full TV hides the join card');
  await p4.locator('.pw .seat').waitFor();
  assert.match(await p4.locator('.pw').innerText(), /BOTTOM RIGHT/i);
  await tv.screenshot({ path: 'captures/progress/tv-05-four-phones.png' });
  console.log('Phones 3 and 4 joined: 2x2 grid, join card gone');

  const p5 = await phone(5, code, false);
  await p5.getByText('The TV is full (4 players).').waitFor();
  await p5.screenshot({ path: 'captures/progress/pad-02-full.png' });
  console.log('Phone 5 was turned away: the TV is full');

  await p2.close({ runBeforeUnload: true }); pads.splice(pads.indexOf(p2), 1);
  await poll(async () => (await views(tv)) === 3, 'back to three views');
  await tv.locator('.ya-join.small.at-3.on').waitFor();
  assert.deepEqual(await world(tv, 'return world.slots;'), [0, 2, 3]);
  await tv.screenshot({ path: 'captures/progress/tv-06-phone-left.png' });
  console.log('Phone 2 left: views closed up to 3 and the join card came back in the free quadrant');

  // a phone that vanishes without closing (locked, killed) goes silent: the TV frees its seat after TV_SILENT_S
  await p3.evaluate(() => { BroadcastChannel.prototype.postMessage = () => {}; });
  await poll(async () => (await views(tv)) === 2, 'silent phone dropped', 30000);
  assert.deepEqual(await world(tv, 'return world.slots;'), [0, 3]);
  console.log('Silent phone 3 was dropped after a few seconds: no ghost player');

  // a phone that reloads (Try again, or back from a lock) comes back as the same player
  await p1.reload({ waitUntil: 'domcontentloaded' });
  await ready(p1);
  await p1.locator('.pw .seat').waitFor();
  assert.equal((await p1.locator('.pw .seat').innerText()).trim(), 'P1');
  await poll(async () => (await world(tv, 'return world.slots.join();')) === '0,3', 'phone 1 back in seat 1');
  console.log('Reloaded phone 1 came back as P1');

  // a shake on the phone plays its move on the TV (the phone runs the move on its copy of the match, shake.ts)
  await world(tv, `const p = world.room.sim.players[0]; p.owned = [...new Set([...p.owned, "sakura"])]; p.weapon = "sakura"; p.hp = 1e6;
    world.__slashes = 0; const ev = world.event.bind(world); world.event = (e) => { if ((e.type === "slash" || e.type === "ultraslash") && e.p === 0) world.__slashes++; ev(e); }; return true;`);
  await poll(() => world(p1, 'return world.me()?.weapon === "sakura";'), 'phone sees the Sakura');
  const move = await world(p1, 'world.startShake("left", world.me()); return world.shakeRun.name;');
  assert.ok(move, 'a shake with the Sakura starts a move on the phone');
  await poll(() => world(tv, 'return world.__slashes > 0;'), 'shake move reached the TV', 15000);
  console.log(`Phone shake (${move}) played its move on the TV`);

  // the captain's MENU: another map and two bots, sent to the TV, which rebuilds with the same phones seated
  await p1.locator('.pw button.menu').dispatchEvent('pointerdown');
  const menuItem = (id) => p1.locator(`.screen:not(.hidden) [data-item="${id}"]`).last();
  await menuItem('map-island').click();
  const plus = p1.locator('.screen:not(.hidden) [data-item="bots"] .mk-step:not([data-dir="left"])').last();
  await plus.click(); await plus.click();
  await menuItem('go').click();
  await poll(() => world(tv, 'return world.room?.options.level === "island-party" && world.room.options.botCount === 2;'), 'TV switched map');
  await poll(async () => (await world(tv, 'return world.slots.join();')) === '0,3', 'phones still seated after the switch');
  await poll(() => world(tv, 'return world.room.bots.filter(Boolean).length === 2;'), 'two bots');
  await poll(() => world(p1, 'return world.sim?.level.id === "island-party";'), 'phone has the new level');
  await p1.locator('.pw .seat').waitFor();
  await tv.screenshot({ path: 'captures/progress/tv-07-captain-switched-map.png' });
  console.log('Captain MENU switched the TV to Shark Island with 2 bots; both phones stayed seated');

  // a knocked-out phone gets SPAWN once it unlocks, and the TV view shows the respawn badge
  await world(tv, 'const p = world.room.sim.players[0]; p.dead = 25; p.hp = 0; return true;');
  await p1.getByRole('button', { name: /SPAWN/ }).waitFor();
  await tv.locator('[data-player="1"] .rs-couch:not([hidden])').waitFor();
  await p1.screenshot({ path: 'captures/progress/pad-03-down.png' });
  // auto-spawn on the phone: once SPAWN unlocks, the player comes back by itself
  await p1.getByRole('button', { name: /Auto-spawn · Off/ }).dispatchEvent('pointerdown');
  await p1.getByRole('button', { name: /Auto-spawn · On/ }).waitFor();
  await world(tv, 'const p = world.room.sim.players[0]; p.dead = 30 - 10.2; return true;'); // just past the 10 s unlock
  await poll(() => world(tv, 'return world.room.sim.players[0].dead === 0;'), 'auto-spawned', 15000);
  console.log('Auto-spawn on the phone brought player 1 back by itself');
  console.log('Knocked-out phone shows SPAWN; its TV view shows the respawn badge');

  // streamer protection: Deny, Lock from the TV's pause menu, Kick; seated phones still come back with their token
  const p6 = await phone(6, code, false);
  await p6.getByText('Waiting for the host to let you in').waitFor();
  await tv.locator('.ya-ask:not([hidden]) button:not(.cta)').first().click();
  await p6.getByText('The host did not let you in.').waitFor();
  console.log('Denied phone 6 heard a clear refusal');

  await tv.keyboard.press('Escape');
  await tv.locator('[data-screen="pause"] [data-item="room-lock"]').click();
  await poll(() => world(tv, 'return world.tv.guard.locked;'), 'room locked');
  await tv.locator('[data-screen="pause"] [data-item="room-lock"]', { hasText: /unlock/i }).waitFor();
  await tv.screenshot({ path: 'captures/progress/tv-08-pause-lock.png' });
  await tv.keyboard.press('Escape');
  const p7 = await phone(7, code, false);
  await p7.getByText('This room is locked.').waitFor();
  console.log('Locked from the pause menu: phone 7 was told the room is locked');

  const kickedSlot = await world(tv, 'return world.slots[1];');
  const kicked = p4; // seated in slot 3 since phone 2 left and phone 3 went silent
  await world(tv, `world.tv.kick(${kickedSlot}); return true;`);
  await kicked.getByText('The host removed you from the room.').waitFor();
  await poll(async () => (await world(tv, 'return world.slots.join();')) === '0', 'kicked seat freed');
  await kicked.reload({ waitUntil: 'domcontentloaded' });
  await ready(kicked);
  await kicked.getByText('This room is locked.').waitFor();
  console.log('Kicked phone lost its seat and its token does not get it back in while locked');

  await p1.reload({ waitUntil: 'domcontentloaded' });
  await ready(p1);
  await p1.locator('.pw .seat').waitFor();
  assert.equal((await p1.locator('.pw .seat').innerText()).trim(), 'P1');
  console.log('While locked, seated phone 1 still reclaimed its seat after a reload');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('TV couch browser test passed');
} finally {
  await browser.close();
  await server.close();
}
