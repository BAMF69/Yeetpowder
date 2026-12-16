// Run with npm run duel:server running (YEET_SOCKETS_PER_IP=100 YEET_ROOMS_PER_IP=50). Starts the Vite dev server (the page
// only tries the match server in dev) and seats a real browser in Quick Play beside a socket player.
// Checks: lines from others appear, Enter opens the box without pausing, typed keys do not drive the game, a sent line
// reaches the other player filtered, notes show, the pause-menu toggle hides chat.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import WebSocket from 'ws';
import { mkdir } from 'node:fs/promises';

await mkdir('captures/progress', { recursive: true });
const server = await createServer({ logLevel: 'silent', server: { host: '127.0.0.1', port: 5199, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: true });
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bravo;
// two pages share one browser: keep the player's page in front, and resume if the game paused itself (focus loss, or no mouse lock in headless)
let playerPage;
const resume = async () => {
  await playerPage.bringToFront();
  const r = playerPage.locator('[data-item="pause.resume"]');
  if (await r.isVisible().catch(() => false)) await r.click();
  await sleep(200);
};
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 600 } });
  p.setDefaultTimeout(90000);
  playerPage = p;
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.addInitScript(() => localStorage.setItem('chat-qa/settings.json', JSON.stringify({ version: 1, display: { frame_cap: 30 }, telemetry: { consent: 'no' } })));
  await p.goto(`${base}?data-dir=chat-qa&noart&quick`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const chip = p.locator('.yd-panel .yd-chip');
  await chip.waitFor({ timeout: 90000 });
  await p.locator('[data-screen="loading"]').waitFor({ state: 'detached', timeout: 90000 });
  await chip.evaluate((el) => { if (!el.classList.contains('on')) el.click(); });
  await p.locator('.yd-panel h2').filter({ hasText: /player.*bots/ }).waitFor({ timeout: 90000 });

  // a second player, by socket, in the same room
  const code = await p.evaluate(() => document.body.innerText.match(/\b[A-Z]{4}\b/g)?.[0] ?? '');
  bravo = { chats: [], notes: [] };
  bravo.ws = new WebSocket('ws://127.0.0.1:7357');
  bravo.ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.t === 'chat') bravo.chats.push(m); if (m.t === 'chatNote') bravo.notes.push(m.text); if (m.t === 'joined') bravo.joined = m; });
  await new Promise((r) => bravo.ws.once('open', r));
  bravo.ws.send(JSON.stringify({ t: 'quick', profile: { name: 'Bravo', operator: 'ninja' } }));
  for (let i = 0; i < 200 && !bravo.joined; i++) await sleep(50);
  assert.ok(bravo.joined, 'bravo joined');

  // a watch-only page: joins by code with ?spectate, so it has no seat
  const spec = await browser.newPage({ viewport: { width: 960, height: 600 } });
  spec.setDefaultTimeout(90000);
  spec.on('pageerror', (e) => errors.push(String(e)));
  await spec.addInitScript(() => localStorage.setItem('chat-qa/settings.json', JSON.stringify({ version: 1, display: { frame_cap: 30 }, telemetry: { consent: 'no' } })));
  await spec.goto(`${base}?data-dir=chat-qa&noart&online&room=${bravo.joined.code}&spectate`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await spec.locator('[data-item="go"]').last().click({ timeout: 4000 }).catch(() => {}); // the deep link usually joins by itself
  await spec.locator('[data-screen="loading"]').waitFor({ state: 'detached', timeout: 90000 }).catch(() => {});
  await sleep(4000);

  const feed = p.locator('[role="log"]');
  await feed.waitFor({ state: 'attached' });
  bravo.ws.send(JSON.stringify({ t: 'chat', text: 'hello you, fuck yeah' }));
  await p.locator('[role="log"] >> text=Bravo:').waitFor({ timeout: 15000 });
  const shown = await feed.innerText();
  assert.match(shown, /hello you, f\*\*\* yeah/);
  assert.doesNotMatch(shown, /fuck/);
  await p.screenshot({ path: 'captures/progress/chat-01-received.png' });

  // the watcher reads the next line too, and has no way to write
  await sleep(1600);
  bravo.ws.send(JSON.stringify({ t: 'chat', text: 'hello watcher' }));
  await spec.screenshot({ path: 'captures/progress/chat-04-spectator.png' });
  await spec.locator('[role="log"] >> text=hello watcher').waitFor({ timeout: 15000 });
  await spec.keyboard.press('Enter');
  await sleep(300);
  assert.equal(await spec.locator('input[aria-label="Chat message"]').isVisible(), false, 'a spectator has no typing box');
  await spec.screenshot({ path: 'captures/progress/chat-04-spectator.png' });
  await sleep(1600);


  // Enter opens the box; no pause menu; keys type text instead of playing
  const input = p.locator('input[aria-label="Chat message"]');
  await resume();
  await p.keyboard.press('Enter');
  await input.waitFor({ state: 'visible' });
  assert.equal(await input.evaluate((el) => document.activeElement === el), true, 'box has focus');
  await p.keyboard.type('wasd gg');
  assert.equal(await input.inputValue(), 'wasd gg');
  assert.equal(await p.locator('[data-screen="pause"]:not(.hidden)').count(), 0, 'chat did not pause the game');
  await p.screenshot({ path: 'captures/progress/chat-02-typing.png' });
  await p.keyboard.press('Enter');
  await input.waitFor({ state: 'hidden' });
  for (let i = 0; i < 100 && !bravo.chats.some((m) => m.text === 'wasd gg'); i++) await sleep(50);
  assert.ok(bravo.chats.some((m) => m.text === 'wasd gg'), 'bravo got the line');

  // personal info: sender is told, bravo sees the mark
  await sleep(1600);
  await resume();
  await p.keyboard.press('Enter');
  await input.waitFor({ state: 'visible' });
  await p.keyboard.type('text 555-123-4567 pls');
  await p.keyboard.press('Enter');
  for (let i = 0; i < 100 && !bravo.chats.some((m) => /\[hidden\]/.test(m.text)); i++) await sleep(50);
  assert.ok(bravo.chats.some((m) => m.text === 'text [hidden] pls'), 'bravo saw the mark: ' + JSON.stringify(bravo.chats.map((m) => m.text)));
  await p.locator('[role="log"] >> text=removed').waitFor({ timeout: 10000 });
  assert.ok(!(await feed.innerText()).includes('4567'));

  // Escape cancels without sending
  const sent = bravo.chats.length;
  await resume();
  await p.keyboard.press('Enter'); await input.waitFor({ state: 'visible' });
  await p.keyboard.type('never sent'); await p.keyboard.press('Escape');
  await input.waitFor({ state: 'hidden' }); await sleep(300);
  assert.equal(bravo.chats.length, sent);

  await p.screenshot({ path: 'captures/progress/chat-03-notes.png' });
  // headless Chromium cannot take the mouse back after the box closes, so the game paused itself (as designed): resume
  await sleep(600);
  await resume();
  // muting: click a name; their lines go and stay away; the pause menu unmutes them
  await sleep(1600);
  bravo.ws.send(JSON.stringify({ t: 'chat', text: 'mute me please' }));
  await p.locator('[role="log"] >> text=mute me please').waitFor({ timeout: 10000 }).catch(async (e) => { await p.screenshot({ path: 'captures/progress/chat-debug.png' }); console.log('FEED:', JSON.stringify(await feed.innerText()), 'bravo sent', bravo.chats.length); throw e; });
  await p.locator('[role="log"] b[role="button"]').last().click();
  await p.locator('[role="log"] >> text=Muted Bravo').waitFor({ timeout: 5000 });
  assert.ok(!(await feed.innerText()).includes('mute me please'), 'their old lines left the feed');
  await sleep(1600);
  bravo.ws.send(JSON.stringify({ t: 'chat', text: 'still talking' }));
  await sleep(1000);
  assert.ok(!(await feed.innerText()).includes('still talking'), 'a muted player stays muted');
  await p.keyboard.press('Escape');
  const unmute = p.locator('[data-item="unmute-0"]');
  await unmute.waitFor({ timeout: 10000 });
  assert.match(await unmute.innerText(), /unmute · bravo/i);
  await p.screenshot({ path: 'captures/progress/chat-05-unmute.png' });
  await unmute.click();
  await p.locator('[data-item="pause.resume"]').click();
  await sleep(1600);
  bravo.ws.send(JSON.stringify({ t: 'chat', text: 'back again' }));
  await p.locator('[role="log"] >> text=back again').waitFor({ timeout: 10000 });

  assert.deepEqual(errors, []);
  console.log('CHAT_BROWSER_OK');
} catch (error) {
  console.error(error); process.exitCode = 1;
} finally {
  bravo?.ws?.close(); await browser.close(); await server.close();
}
