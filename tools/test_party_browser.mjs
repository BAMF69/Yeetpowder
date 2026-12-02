// Run after dev.py build, with npm run duel:server running. Exercise the icon room setup screen and two game clients.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

await mkdir('captures/progress', { recursive: true });
const server = await preview({ logLevel: 'silent', preview: { host: '127.0.0.1', port: 4173, strictPort: false, open: false } });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: true });
const errors = [];
async function page(query, hasTouch = false) {
  const p = await browser.newPage({ viewport: { width: 960, height: 600 }, hasTouch });
  p.setDefaultTimeout(90000);
  await p.bringToFront();
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('websocket', (socket) => {
    let roster = '';
    socket.on('framesent', ({ payload }) => {
      try { const m = JSON.parse(String(payload)); if (['quick', 'join', 'create', 'rematch', 'leave'].includes(m.t)) console.log('WS sent:', JSON.stringify(m)); } catch {}
    });
    socket.on('framereceived', ({ payload }) => {
      try { const m = JSON.parse(String(payload)); if (['joined', 'error'].includes(m.t)) console.log('WS received:', JSON.stringify(m)); } catch {}
      try {
        const m = JSON.parse(String(payload));
        if (m.t === 'snap') {
          const next = `${m.present.filter(Boolean).length} humans + ${m.bots?.filter(Boolean).length ?? 0} bots`;
          if (next !== roster) { roster = next; console.log('Roster packet:', next); }
        }
      } catch {}
    });
    socket.on('close', () => { if (socket.url().startsWith('ws://127.0.0.1:7357')) console.log('Room socket closed'); });
  });
  await p.addInitScript(() => localStorage.setItem('party-qa/settings.json', JSON.stringify({ version: 1, display: { frame_cap: 30 }, telemetry: { consent: 'no' } })));
  await p.goto(`${base}?data-dir=party-qa&noart&${query}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  return p;
}
async function playing(p) {
  const chip = p.locator('.yd-panel .yd-chip');
  await chip.waitFor({ timeout: 60000 });
  await p.locator('[data-screen="loading"]').waitFor({ state: 'detached', timeout: 60000 });
  await chip.evaluate((element) => { if (!element.classList.contains('on')) element.click(); });
  await p.locator('.yd-panel h2').filter({ hasText: /player.*bots/ }).waitFor({ timeout: 60000 });
}
try {
  const form = await page('make-room');
  // the icon setup screen (iconMenus.ts roomSetup): every control has a data-item id
  const item = (id) => form.locator(`.screen:not(.hidden) [data-item="${id}"]`).last();
  const isOff = (id) => item(id).evaluate((e) => e.classList.contains('mk-off'));
  const goalIcon = () => form.locator('.screen:not(.hidden) [data-item="goal"] .mk-stepicon use, .screen:not(.hidden) [data-item="goal"] .mk-stepicon path').count();
  await item('mode-ringout').click();
  assert.equal(await item('map-island').getAttribute('aria-pressed'), 'true', 'Ring Out moves the map to Shark Island');
  assert.equal(await isOff('map-junkyard'), true, 'Ring Out greys out maps without water');
  assert.equal(await form.locator('.screen:not(.hidden) [data-item="goal"] .mk-num').innerText(), '10', 'Ring Out counts kills to win');
  await item('mode-timed').click();
  assert.equal(await isOff('map-junkyard'), false);
  assert.ok(await goalIcon() > 0);
  await item('mode-lives').click();
  assert.equal(await isOff('vis-public'), true, 'lives rooms cannot be public');
  await form.screenshot({ path: 'captures/progress/make-room-options.png' });
  await item('mode-ringout').click();
  if (await item('botfill').getAttribute('aria-pressed') === 'true') await item('botfill').click();
  await item('go').click();
  const roomCode = form.getByRole('textbox', { name: 'Room code' });
  await roomCode.waitFor();
  const lobbyCode = await roomCode.inputValue();
  assert.match(lobbyCode, /^[A-Z]{4}$/);
  const startMatch = form.getByRole('button', { name: 'Start match', exact: true });
  assert(await startMatch.isEnabled());
  const qr = form.getByRole('link', { name: 'Scan to join' });
  await qr.locator('svg').waitFor();
  const invite = new URL(await qr.getAttribute('href'));
  assert.equal(invite.searchParams.get('room'), lobbyCode);
  assert.equal(invite.searchParams.get('online'), '1');
  const tablet = await page(invite.search.slice(1), true);
  await tablet.getByText(/Waiting for the host to start/).waitFor();
  assert.equal(await tablet.locator('[data-screen="play"]').count(), 0);
  assert.equal(await form.locator('[data-screen="play"]').count(), 0);
  await form.bringToFront();
  await startMatch.click();
  await playing(form);
  await playing(tablet);
  for (const player of [form, tablet]) {
    await player.waitForFunction(() => document.querySelector('.yd-panel .yd-note')?.textContent.includes('First to 10'));
  }
  assert.match(await form.locator('.yd-panel .yd-note').innerText(), /Ring Out · unlimited HP/);
  await form.screenshot({ path: 'captures/progress/ring-out-room.png' });
  await tablet.close();
  await form.bringToFront();
  await form.keyboard.press('Escape');
  const pause = form.locator('[data-screen="pause"]');
  await pause.waitFor();
  assert.equal(await pause.getByText('What now?').count(), 0);
  assert.equal(await pause.getByText('Dialogue history').count(), 0);
  await pause.getByRole('button', { name: 'Quit to menu' }).click();
  await form.locator('[data-screen="menu"]').waitFor();
  await form.close();

  const first = await page('quick'); await playing(first);
  console.log('First client ready:', await first.locator('.yd-panel h2').innerText());
  const firstTitle = await first.locator('.yd-panel h2').innerText();
  assert.match(firstTitle, /1 player \+ 7 bots/i);
  const code = /Room ([A-Z]{4})/i.exec(firstTitle)[1];
  const second = await page(`online=1&room=${code}`);
  console.log('Joining second client to', code);
  await playing(second);
  await first.bringToFront();
  await first.waitForFunction(() => document.querySelector('.yd-panel h2')?.textContent.includes('2 players + 6 bots'), undefined, { polling: 100 });
  await second.bringToFront();
  await second.getByRole('button', { name: 'Players', exact: true }).click();
  const roster = await second.locator('.yd-panel').innerText();
  assert.match(roster, /Player 2 \(you\)/i);
  assert.match(roster, /Easy bot/i); assert.match(roster, /Medium bot/i);
  await second.screenshot({ path: 'captures/progress/quick-play-online.png' });
  await second.keyboard.press('Escape');
  const secondPause = second.locator('[data-screen="pause"]');
  await secondPause.getByRole('button', { name: 'Quit to menu' }).click();
  await second.locator('[data-screen="menu"]').waitFor();
  await second.close();
  await first.bringToFront();
  await first.waitForFunction(() => document.querySelector('.yd-panel h2')?.textContent.includes('1 player + 7 bots'), undefined, { polling: 100 });
  await first.close();
  const offline = await page('quick&offline'); await playing(offline);
  assert.match(await offline.locator('.yd-panel h2').innerText(), /Offline · 1 player \+ 7 bots/i);
  await offline.screenshot({ path: 'captures/progress/quick-play-eight.png' });
  assert.deepEqual(errors, []);
  console.log('PARTY_BROWSER_OK: Code lobby, synchronized launch on PC and touch clients, pause menu, Quick Play, and offline mode');
} catch (error) {
  let index = 0;
  for (const p of browser.contexts().flatMap((c) => c.pages())) {
    console.log('Browser failure state:', (await p.locator('body').innerText()).slice(-1600));
    await p.screenshot({ path: `captures/progress/party-failure-${index++}.png` }).catch(() => {});
  }
  console.log('Page errors:', errors);
  throw error;
} finally {
  await browser.close();
  await server.close();
}
