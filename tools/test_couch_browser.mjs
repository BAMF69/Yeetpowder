// Dev server allows inspection of the actual world module without shipping test hooks.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import WebSocket from 'ws';
await mkdir('captures/progress', { recursive: true });
const server = await createServer({ logLevel: 'silent', server: { host: '127.0.0.1', port: 4180, strictPort: false, open: false, hmr: false } });
await server.listen();
const browser = await chromium.launch({ headless: true });
const errors = [];
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
page.setDefaultTimeout(120000);
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript(() => {
  localStorage.setItem('couch-qa/settings.json', JSON.stringify({ version: 1, display: { frame_cap: 30 }, telemetry: { consent: 'no' } }));
  window.__qaPads = [{ id: "Test controller", connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) }];
  Object.defineProperty(navigator, 'getGamepads', { value: () => window.__qaPads });
});
const base = server.resolvedUrls.local[0];
const world = (fn) => page.evaluate(async (source) => { const { game } = await import('/src/main.ts'); return new Function('world', source)(game.world); }, fn);
async function poll(read, label) {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) { if (await read()) return; await page.waitForTimeout(100); }
  throw new Error('Timed out: ' + label);
}
const waitWorld = (code) => poll(() => world(code), code);
const ready = () => poll(() => page.evaluate(async () => { const { game } = await import('/src/main.ts'); const { shell } = await import('/src/shell/app.ts'); return !!(game.loaded && game.world !== null && shell.top?.gameplay); }), 'gameplay ready');
let host;
try {
  if (!process.argv.includes('--quick-only')) {
  await page.goto(`${base}?data-dir=couch-qa&couch&local-link&noart`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  // Couch hub → Split screen → Setup → Lobby → Start match
  const item = (id) => page.locator(`.screen:not(.hidden) [data-item="${id}"]`).last();
  await item('couch-split').click();
  // couch setup has a Bots count stepper (it was a bot-fill switch before the TV couch work, ADR 0010): step it to 0
  const botCount = () => item('bots').locator('.mk-num').innerText();
  for (let n = 0; n < 10 && (await botCount()) !== '0'; n++) await item('bots').locator('[data-dir="left"]').click();
  assert.equal(await botCount(), '0', 'couch setup: bots should step down to 0');
  await item('go').click();
  await page.locator('[data-screen="loading"]').waitFor({ state: 'detached' });
  await page.locator('[data-player="2"]').waitFor();
  await page.getByRole('button', { name: 'Start match', exact: true }).click();
  await ready();
  assert.equal(await page.locator('[data-player]').count(), 2);
  assert.equal(await page.locator('[data-player="1"] .yh.split').count(), 1, 'each view carries its own Blast Zone HUD');
  console.log('Couch room ready: two local humans, no bot interference');
  await world('world.room.sim.players.forEach(p => { p.hp = 10000; }); return true;');
  const before = await world('return world.room.sim.players.map(p => ({...p.pos}));');
  await page.evaluate(() => {
    window.__qaPads[0].axes = [1, 0, 0, 0];
  });
  await poll(async () => { const p = await world('return world.room.sim.players[1].pos;'); return Math.hypot(p.x - before[1].x, p.z - before[1].z) > 0.8; }, 'controller movement');
  const after = await world('return world.room.sim.players.map(p => ({...p.pos}));');
  assert(Math.hypot(after[0].x - before[0].x, after[0].z - before[0].z) < 0.05, 'Player 2 pad must not move Player 1');
  await page.screenshot({ path: 'captures/progress/coliseum-couch-two.png' });
  console.log('Independent controller movement passed');
  await page.evaluate(() => { window.__qaPads[0].axes = [0, 0, 0, 0]; });
  await world('world.room.sim.players[1].vel = {x:80,y:40,z:0}; return true;');
  await page.waitForTimeout(350);
  await world('const r=world.room,ev=[]; r.sim.cur=1; r.sim.hitTarget(1000,{x:0,y:0,z:1},1e6,0,r.sim.players[0].pos,ev); r.recorder.record(r.sim.time,r.sim.players,r.active,ev); r.sim.kos[0]=r.options.scoreLimit; return true;');
  await page.getByRole('button', { name: 'Skip replay', exact: true }).waitFor();
  await page.getByText(/Yeet of the match · Player 2/).waitFor();
  await page.screenshot({ path: 'captures/progress/yeet-of-the-match.png' });
  assert.match(await page.locator('body').innerText(), /Yeet of the match · Player 2/i); // innerText follows the title's uppercase style
  await page.getByRole('button', { name: 'Skip replay', exact: true }).click();
  await page.getByRole('button', { name: 'Rematch', exact: true }).click();
  console.log('Fastest-player replay and skip passed');
  await waitWorld('return world.room.match.phase === "playing" && world.room.sim.kos.every(n => n === 0);');
  await page.goto(`${base}?data-dir=couch-qa&play&couch=3&noart`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.locator('[data-screen="loading"]').waitFor({ state: 'detached' });
  await page.locator('[data-player="3"]').waitFor();
  await ready();
  assert.equal(await page.locator('[data-player]').count(), 3);
  await page.screenshot({ path: 'captures/progress/coliseum-couch-three.png' });
  await page.goto(`${base}?data-dir=couch-qa&play&couch=4&noart`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.locator('[data-screen="loading"]').waitFor({ state: 'detached' });
  await page.locator('[data-player="4"]').waitFor();
  await ready();
  assert.equal(await page.locator('[data-player]').count(), 4);
  await page.screenshot({ path: 'captures/progress/coliseum-couch-four.png' });
  console.log('Three and four viewport layouts passed');
  }
  await page.goto(`${base}?data-dir=couch-qa&quick&offline&noart`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.locator('[data-screen="loading"]').waitFor({ state: 'detached' });
  // in play the room card is one chip ("Offline" or the code) since the 2026-11-29 phone playtest; its heading only
  // shows once the chip is opened, so wait for the chip, then check the card still opens with the offline room's line
  await page.locator('.yd .yd-chip', { hasText: 'Offline' }).waitFor();
  await page.locator('.yd .yd-chip').click();
  await page.locator('.yd-panel h2', { hasText: /Offline · 1 player \+ \d+ bots/ }).waitFor();
  await page.locator('.yd .yd-chip').click(); // close it again: the replay and results below own the screen
  await ready();
  await world('const r=world.partySession.transport.room; r.restart(0); r.options.scoreLimit=100; r.sim.players[0].hp=10000; r.sim.players[0].vel={x:0,y:90,z:0}; return true;');
  await page.waitForTimeout(300);
  await world('const r=world.partySession.transport.room,ev=[]; r.sim.cur=0; r.sim.hitTarget(1001,{x:0,y:0,z:1},1e6,0,r.sim.players[1].pos,ev); r.recorder.record(r.sim.time,r.sim.players,r.active,ev); r.sim.kos[0]=r.options.scoreLimit; return true;');
  await page.getByRole('button', { name: 'Skip replay', exact: true }).waitFor();
  await page.screenshot({ path: 'captures/progress/quick-play-highlight.png' });
  await page.getByRole('button', { name: 'Skip replay', exact: true }).click();
  await page.getByRole('button', { name: 'Rematch', exact: true }).click();
  await waitWorld('return world.partySession.transport.room.match.phase === "playing";');
  console.log('Standard Quick Play end-of-match replay and rematch passed');
  host = new WebSocket('ws://127.0.0.1:7357');
  const joined = new Promise((resolve, reject) => { host.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.t === 'joined') resolve(m); if (m.t === 'error') reject(new Error(m.reason)); }); });
  await new Promise((r) => host.once('open', r));
  host.send(JSON.stringify({ t: 'create', options: { level: 'coliseum', capacity: 8, botFill: true } }));
  const room = await joined;
  await page.goto(`${base}?data-dir=couch-qa&online=1&room=${room.code}&spectate&noart`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByRole('button', { name: 'Next player', exact: true }).waitFor();
  await ready();
  await page.locator('[data-screen="loading"]').waitFor({ state: 'detached' });
  assert.equal(await world('return world.session.slot;'), -1);
  assert.equal(await world('return world.session.latest.present.filter(Boolean).length;'), 1);
  const watchedBefore = await world('return world.target;');
  await page.getByRole('button', { name: 'Next player', exact: true }).click();
  // the compact spectator bar (2026-12-01) reads "Watching <code> · <name>"; the room is bot-filled, so the name is
  // whoever Next moved to (a bot such as "Medium Bot 2"), read from the world rather than assumed
  const watched = await world('return { target: world.target, name: world.profile(world.target).name, code: world.session.code };');
  assert.notEqual(watched.target, watchedBefore, 'Next player did not move to another player');
  const barTitle = await page.locator('.ya-bar .ya-title').innerText();
  assert.match(barTitle, new RegExp(`Watching ${watched.code}`, 'i'));
  assert.ok(barTitle.toLowerCase().includes(watched.name.toLowerCase()), `bar shows "${barTitle}", not ${watched.name}`);
  await page.getByRole('button', { name: 'Arena overview', exact: true }).click();
  await page.screenshot({ path: 'captures/progress/coliseum-spectator.png' });
  assert.deepEqual(errors, []);
  console.log(process.argv.includes('--quick-only')
    ? 'QUICK_SPECTATOR_BROWSER_OK: standard Quick Play replay, skip/rematch, read-only spectator and overview'
    : 'COUCH_BROWSER_OK: isolated controller movement, two/three/four viewports, fastest-player and Quick Play replay, skip/rematch, read-only spectator and overview');
} catch (error) {
  console.log('Browser state:', (await page.locator('body').innerText()).slice(-2000));
  await page.screenshot({ path: 'captures/progress/couch-failure.png' }).catch(() => {});
  console.log('Page errors:', errors); throw error;
} finally {
  host?.close(); await browser.close(); await server.close();
}
