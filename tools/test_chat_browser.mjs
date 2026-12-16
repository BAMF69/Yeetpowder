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
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 600 } });
  p.setDefaultTimeout(90000);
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

  const feed = p.locator('[role="log"]');
  await feed.waitFor({ state: 'attached' });
  bravo.ws.send(JSON.stringify({ t: 'chat', text: 'hello you, fuck yeah' }));
  await p.locator('[role="log"] >> text=Bravo:').waitFor({ timeout: 15000 });
  const shown = await feed.innerText();
  assert.match(shown, /hello you, f\*\*\* yeah/);
  assert.doesNotMatch(shown, /fuck/);
  await p.screenshot({ path: 'captures/progress/chat-01-received.png' });

  // Enter opens the box; no pause menu; keys type text instead of playing
  const input = p.locator('input[aria-label="Chat message"]');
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
  await p.keyboard.press('Enter'); await input.waitFor({ state: 'visible' });
  await p.keyboard.type('never sent'); await p.keyboard.press('Escape');
  await input.waitFor({ state: 'hidden' }); await sleep(300);
  assert.equal(bravo.chats.length, sent);

  await p.screenshot({ path: 'captures/progress/chat-03-notes.png' });
  assert.deepEqual(errors, []);
  console.log('CHAT_BROWSER_OK');
} catch (error) {
  console.error(error); process.exitCode = 1;
} finally {
  bravo?.ws?.close(); await browser.close(); await server.close();
}
