// Run against npm run duel:server started with YEET_SOCKETS_PER_IP=100 YEET_ROOMS_PER_IP=50 (many sockets, one address).
// Real WebSocket clients: chat is filtered by the room, reaches players and spectators, limited, and spectators cannot send.
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const clients = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(what, predicate) {
  const deadline = Date.now() + 10000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for ' + what);
    await sleep(20);
  }
}
async function connect(request) {
  const socket = new WebSocket('ws://127.0.0.1:' + (process.env.YEET_TEST_DUEL_PORT ?? '7357'));
  const client = { socket, joined: null, chats: [], notes: [], errors: [] };
  clients.push(client);
  socket.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.t === 'joined') client.joined = m;
    if (m.t === 'chat') client.chats.push(m);
    if (m.t === 'chatNote') client.notes.push(m.text);
    if (m.t === 'error') client.errors.push(m.reason);
  });
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  socket.send(JSON.stringify(request));
  await waitFor('joined', () => client.joined || client.errors.length);
  return client;
}
const say = (client, text) => client.socket.send(JSON.stringify({ t: 'chat', text }));
try {
  const alpha = await connect({ t: 'quick', profile: { name: 'Alpha', operator: 'ninja' } });
  const bravo = await connect({ t: 'quick', profile: { name: 'Bravo', operator: 'alien-t-pose' } });
  assert.equal(bravo.joined.code, alpha.joined.code);
  const watcher = await connect({ t: 'join', code: alpha.joined.code, spectate: true });
  assert.equal(watcher.joined.slot, -1);

  // an obscenity is masked for everyone, with the sender's name and seat
  say(alpha, 'this is shit');
  await waitFor('masked line', () => bravo.chats.length === 1 && watcher.chats.length === 1 && alpha.chats.length === 1);
  for (const c of [alpha, bravo, watcher]) assert.deepEqual(c.chats[0], { t: 'chat', slot: alpha.joined.slot, name: 'Alpha', text: 'this is s***' });

  // personal information is hidden, and only the sender is told
  await sleep(1600);
  say(alpha, 'call me at 555-123-4567 ok');
  await waitFor('hidden line', () => bravo.chats.length === 2);
  assert.equal(bravo.chats[1].text, 'call me at [hidden] ok');
  assert.equal(alpha.notes.length, 1); assert.equal(bravo.notes.length, 0);
  assert.match(alpha.notes[0], /removed/i);

  // a line that is only personal information goes nowhere
  await sleep(1600);
  say(alpha, '(555) 123-4567');
  await waitFor('note', () => alpha.notes.length === 2);
  assert.equal(bravo.chats.length, 2);

  // a spectator cannot talk
  say(watcher, 'let me in');
  say(watcher, 'hello?');
  await sleep(300);
  assert.equal(bravo.chats.length, 2); assert.equal(alpha.chats.length, 2);

  // a flood is slowed (the burst is 3), another seat is not
  await sleep(5000);
  const before = bravo.chats.length;
  for (let i = 0; i < 8; i++) say(alpha, 'spam ' + i);
  await waitFor('slow note', () => alpha.notes.includes('Slow down.'));
  await sleep(200);
  assert.ok(bravo.chats.length - before <= 4, `flood let ${bravo.chats.length - before} lines through`);
  say(bravo, 'still here');
  await waitFor('bravo line', () => alpha.chats.some((m) => m.text === 'still here' && m.name === 'Bravo'));

  // hostile text does not crash the room
  for (const text of [null, 5, {}, [], 'x'.repeat(50000)]) bravo.socket.send(JSON.stringify({ t: 'chat', text }));
  bravo.socket.send(JSON.stringify({ t: 'ping', at: 9 }));
  await sleep(300);
  assert.ok(bravo.socket.readyState === WebSocket.OPEN);
  console.log('chat network test passed');
} catch (error) {
  console.error(error); process.exitCode = 1;
} finally {
  for (const c of clients) c.socket.close();
}
