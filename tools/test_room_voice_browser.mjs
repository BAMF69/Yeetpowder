// Run after a production build. --phone tests touch lobby and match controls. --public selects Quick Play.
// Add --server with npm run duel:server running.
// The broker is local to the test; WebRTC and microphone capture run in Chromium.
import assert from "node:assert/strict";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";

const server = await preview({ logLevel: "silent", preview: { host: "127.0.0.1", port: 4173, strictPort: false } });
const base = server.resolvedUrls.local[0];
const publicMatch = process.argv.includes("--public");
const dedicated = process.argv.includes("--server");
const phoneMatch = process.argv.includes("--phone");
const broker = new Map();
let nextPeer = 0;
let browser;
const errors = [];
const pages = [];
const signaling = [];
const temp = await mkdtemp(join(tmpdir(), "yeetpowder-voice-"));
const microphone = join(temp, "microphone.wav");

// A repeating, modulated tone makes speech detection measurable in a browser without a human speaker.
const rate = 48000;
const frames = rate * 3;
const wav = Buffer.alloc(44 + frames * 2);
wav.write("RIFF", 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(frames * 2, 40);
for (let i = 0; i < frames; i++) {
  const t = i / rate;
  const phase = 2 * Math.PI * 230 * t + 4 * Math.sin(t * 8);
  wav.writeInt16LE(Math.round(7000 * (1 + 0.4 * Math.sin(t * 30)) * Math.sin(phase)), 44 + i * 2);
}

async function player(query, dropOptIn = false, phone = false) {
  const viewport = phone ? { width: 844, height: 390 } : { width: 960, height: 600 };
  const page = await browser.newPage({ viewport, isMobile: phone, hasTouch: phone });
  pages.push(page);
  page.setDefaultTimeout(45000);
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("https://0.peerjs.com/**", (route) => route.fulfill({
    status: 200, headers: { "Access-Control-Allow-Origin": "*" }, body: `voice-test-${++nextPeer}`,
  }));
  if (!dedicated) await page.routeWebSocket(/ws:\/\/127\.0\.0\.1:7357\//, (socket) => socket.close());
  await page.routeWebSocket(/wss:\/\/0\.peerjs\.com\//, (socket) => {
    const peer = new URL(socket.url()).searchParams.get("id");
    broker.set(peer, socket);
    socket.send(JSON.stringify({ type: "OPEN" }));
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (!message.dst) return;
      signaling.push([peer, message.type, message.dst, broker.has(message.dst)]);
      broker.get(message.dst)?.send(JSON.stringify({ ...message, src: peer }));
    });
    socket.onClose(() => {
      broker.delete(peer);
      for (const other of broker.values()) other.send(JSON.stringify({ type: "LEAVE", src: peer }));
    });
  });
  if (dedicated && process.env.YEET_TEST_DUEL_PORT) {
    await page.addInitScript((port) => {
      const NativeSocket = window.WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(url, protocols) {
          const endpoint = new URL(url, location.href);
          if (endpoint.hostname === "127.0.0.1" && endpoint.port === "7357") endpoint.port = port;
          super(endpoint, protocols);
        }
      };
    }, process.env.YEET_TEST_DUEL_PORT);
  }
  await page.addInitScript((dropOptIn) => {
    if (!navigator.mediaDevices) return;
    window.voiceTest = { requests: 0, tracks: [], connections: [], droppedOptIn: false };
    if (dropOptIn) {
      for (const transport of [WebSocket.prototype, RTCDataChannel.prototype]) {
        const send = transport.send;
        transport.send = function (data) {
          if (!window.voiceTest.droppedOptIn && typeof data === "string" &&
            data.includes('"t":"voiceOptIn"') && data.includes('"enabled":true')) {
            window.voiceTest.droppedOptIn = true;
            return;
          }
          return send.call(this, data);
        };
      }
    }
    const PeerConnection = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends PeerConnection {
      constructor(configuration) {
        super({ ...configuration, iceServers: [] });
        window.voiceTest.connections.push(this);
      }
    };
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      window.voiceTest.requests++;
      const stream = await capture(constraints);
      window.voiceTest.tracks.push(...stream.getAudioTracks());
      return stream;
    };
  }, dropOptIn);
  await page.goto(`${base}?noart&${query}`, { waitUntil: "domcontentloaded" });
  return page;
}

async function runMatch() {
  const host = await player(publicMatch ? "quick" : "make-room");
  let guest;
  if (publicMatch) {
    const chip = host.locator(".yd-chip");
    await chip.waitFor();
    const code = await chip.textContent();
    guest = await player("online=1&room=" + code, true);
    await guest.locator(".yd-chip").waitFor();
    assert.equal(await guest.locator(".yd-chip").textContent(), code);
  } else {
    const botFill = host.locator('.screen:not(.hidden) [data-item="botfill"]').last();
    if (await botFill.getAttribute("aria-pressed") === "true") await botFill.click();
    await host.locator('.screen:not(.hidden) [data-item="go"]').last().click();
    const code = host.getByRole("textbox", { name: "Room code" });
    await code.waitFor();
    guest = await player(`online=1&room=${await code.inputValue()}`, true, phoneMatch);
    await guest.getByText("Waiting for the host to start", { exact: false }).waitFor();
    if (phoneMatch) {
      for (const page of [host, guest]) {
        await page.bringToFront();
        const lobby = page.locator('[data-screen="code-lobby"]');
        const open = lobby.getByRole("button", { name: "Voice Chat", exact: true });
        if (page === guest) await open.tap(); else await open.click();
        assert.equal(await page.evaluate(() => window.voiceTest.requests), 0);
        const enable = page.getByRole("button", { name: "Enable voice", exact: true });
        if (page === guest) await enable.tap(); else await enable.click();
        await page.getByRole("button", { name: "Turn voice off", exact: true }).waitFor();
      }
      const phoneCdp = await guest.context().newCDPSession(guest);
      const phoneButton = guest.locator("#room-voice").getByRole("button", { name: "Hold to talk", exact: true });
      const speaking = host.locator("#room-voice").getByText("Player 2 · Speaking", { exact: true });
      await guest.getByRole("button", { name: "Mute Player 1", exact: true }).waitFor();
      async function hold(button) {
        const rect = await button.boundingBox();
        assert.ok(rect && rect.height >= 44 && rect.width >= 44, "Phone push-to-talk has a touch-sized target");
        await phoneCdp.send("Input.dispatchTouchEvent", {
          type: "touchStart", touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
        });
        await guest.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === true);
        await guest.locator(".yd-voice-live").waitFor();
      }
      async function release(type) {
        await phoneCdp.send("Input.dispatchTouchEvent", { type, touchPoints: [] });
        await guest.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === false);
        await guest.locator(".yd-voice-live").waitFor({ state: "hidden" });
      }
      await hold(phoneButton);
      await speaking.waitFor();
      await release("touchEnd");
      await speaking.waitFor({ state: "hidden" });
      await host.bringToFront();
      await host.locator("#room-voice").getByRole("button", { name: "Close", exact: true }).click();
      await host.getByRole("button", { name: "Start match", exact: true }).click();
      await guest.bringToFront();
      const quickTalk = guest.locator(".yd-touch-voice");
      await quickTalk.filter({ hasText: "Hold to talk" }).waitFor();
      assert.equal(await guest.evaluate(() => window.voiceTest.requests), 1);
      assert.equal(await host.evaluate(() => window.voiceTest.requests), 1);
      await host.locator(".yd-row").getByRole("button", { name: "Voice Chat · On", exact: true }).click();
      await guest.bringToFront();
      await hold(quickTalk);
      await speaking.waitFor();
      await release("touchCancel");
      await speaking.waitFor({ state: "hidden" });
      await guest.setViewportSize({ width: 390, height: 844 });
      await hold(quickTalk);
      await release("touchEnd");

      // A phone that skipped enabling voice in the lobby can still open it right from the match.
      await guest.locator(".yd-row").getByRole("button", { name: "Voice Chat · On", exact: true }).tap();
      await guest.getByRole("button", { name: "Turn voice off", exact: true }).tap();
      await guest.locator("#room-voice").getByRole("button", { name: "Close", exact: true }).tap();
      await quickTalk.filter({ hasText: "Voice Chat" }).tap();
      await guest.getByRole("button", { name: "Enable voice", exact: true }).tap();
      await guest.getByRole("button", { name: "Turn voice off", exact: true }).waitFor();
      assert.equal(await guest.evaluate(() => window.voiceTest.requests), 2);
      assert.deepEqual(errors, []);
      console.log("Phone voice passed: lobby opt-in and audio, microphone kept through match start, touch hold, release and cancellation.");
      return;
    } else {
      await host.bringToFront();
      await host.getByRole("button", { name: "Start match", exact: true }).click();
    }
  }
  for (const page of [host, guest]) {
    await page.bringToFront();
    await page.locator(".yd-row").getByRole("button", { name: "Voice Chat", exact: true }).waitFor();
    if (page === host) {
      await host.keyboard.press("Escape");
      const pause = host.locator('[data-screen="pause"]');
      await pause.getByRole("button", { name: "Settings", exact: true }).click();
      const settings = host.locator('[data-screen="settings"]');
      await settings.locator(".tabs").getByText("Audio", { exact: true }).click();
      await settings.getByText("Dialogue volume", { exact: true }).waitFor();
      await settings.locator(".tabs").getByText("Controls", { exact: true }).click();
      const bind = settings.locator('[data-item="action.push_to_talk"]');
      await bind.click();
      await host.keyboard.press("b");
      await bind.locator(".value").getByText("B", { exact: true }).waitFor();
      const mouse = settings.locator('[data-item="controls.voice_mouse"]');
      await mouse.getByText("Off", { exact: true }).waitFor();
      await mouse.getByText("Push-to-talk mouse button", { exact: true }).click();
      await mouse.getByText("Mouse 4", { exact: true }).waitFor();
      await settings.locator('[data-item="settings.back"]').click();
      const saved = await host.evaluate(() => {
        const key = Object.keys(localStorage).find((name) => name.endsWith("/settings.json"));
        return JSON.parse(localStorage.getItem(key)).input;
      });
      assert.equal(saved.bindings.push_to_talk[0], "key:b");
      assert.equal(saved.voice_mouse_button, 3);
      await pause.getByRole("button", { name: "Voice Chat", exact: true }).click();
    } else {
      await page.locator(".yd-row").getByRole("button", { name: "Voice Chat", exact: true }).click();
    }
    assert.equal(await page.evaluate(() => window.voiceTest.requests), 0);
    await page.getByRole("button", { name: "Enable voice", exact: true }).click();
    await page.getByRole("button", { name: "Turn voice off", exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.voiceTest.tracks.map((track) => track.enabled)), [false]);
  }
  await guest.getByRole("button", { name: "Mute Player 1", exact: true }).waitFor();
  assert.equal(await guest.evaluate(() => window.voiceTest.droppedOptIn), true, "The retry recovered a dropped opt-in");
  const roomLabel = await host.locator("#room-voice").getByText(/^Voice room [A-Z]{4}$/).textContent();
  await guest.locator("#room-voice").getByText(roomLabel, { exact: true }).waitFor();
  await guest.waitForFunction(() => {
    const audio = document.querySelector("audio[data-room-voice]");
    return audio && !audio.paused;
  });
  await host.bringToFront();
  const talk = host.getByRole("button", { name: "Hold to talk (B / Mouse 4)", exact: true });
  await talk.hover();
  await host.mouse.down();
  const micLive = host.locator(".yd-voice-live");
  await micLive.filter({ hasText: "Microphone live" }).waitFor();
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === true);
  await guest.locator("#room-voice").getByText("Player 1 · Speaking", { exact: true }).waitFor();
  await host.mouse.up();
  await micLive.waitFor({ state: "hidden" });
  await guest.locator("#room-voice").getByText("Player 1 · Speaking", { exact: true }).waitFor({ state: "hidden" });
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === false);
  console.log("A microphone tone played through WebRTC and stopped on push-to-talk release.");

  // CDP supports the Back button, which Playwright's Mouse API does not expose.
  const cdp = await host.context().newCDPSession(host);
  const thumb = (down) => cdp.send("Input.dispatchMouseEvent", {
    type: down ? "mousePressed" : "mouseReleased", x: 480, y: 300,
    button: "back", buttons: down ? 8 : 0, clickCount: 1,
  });
  const roomUrl = await host.evaluate(() => {
    history.pushState(null, "", "#voice-test");
    return location.href;
  });
  await thumb(true);
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === true);
  await guest.locator("#room-voice").getByText("Player 1 · Speaking", { exact: true }).waitFor();
  await host.keyboard.down("b");
  // Give the game's input poll a frame to see the held key before the mouse comes up.
  await host.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await thumb(false);
  assert.equal(await host.evaluate(() => window.voiceTest.tracks[0]?.enabled), true);
  await host.keyboard.up("b");
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === false);
  assert.equal(host.url(), roomUrl, "Mouse 4 keeps the player in the match");

  await guest.bringToFront();
  await guest.getByRole("button", { name: "Mute Player 1", exact: true }).click();
  await guest.getByRole("button", { name: "Unmute Player 1", exact: true }).waitFor();
  assert.equal(await guest.locator("audio[data-room-voice]").evaluate((audio) => audio.muted), true);
  await guest.getByRole("button", { name: "Unmute Player 1", exact: true }).click();
  await guest.getByRole("button", { name: "Turn voice off", exact: true }).click();
  await guest.waitForFunction(() => window.voiceTest.tracks[0]?.readyState === "ended");
  await host.locator("#room-voice").getByText("Waiting for others to enable voice.").waitFor();
  await guest.close();
  await host.bringToFront();
  await host.locator(".yd-row").getByRole("button", { name: "Voice Chat · On", exact: true }).click();
  await host.locator("#room-voice").waitFor({ state: "hidden" });
  await host.keyboard.down("b");
  await micLive.waitFor();
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === true);
  await host.keyboard.up("b");
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === false);
  await host.keyboard.down("b");
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === true);
  await host.evaluate(() => window.dispatchEvent(new Event("blur")));
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.enabled === false);
  await host.keyboard.up("b");
  await host.getByRole("button", { name: "Quit to menu", exact: true }).click();
  await host.waitForFunction(() => window.voiceTest.tracks[0]?.readyState === "ended");
  assert.deepEqual(errors, []);
  console.log("Room voice passed: opt-in, real WebRTC audio with fake microphone, Mouse 4 and keyboard push-to-talk, mute, blur and microphone teardown.");
}

try {
  await writeFile(microphone, wav);
  browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
      "--disable-features=WebRtcHideLocalIpsWithMdns", `--use-file-for-fake-audio-capture=${microphone}`],
  });
  await runMatch();
} catch (error) {
  for (const page of pages) {
    if (page.isClosed()) continue;
    console.error(await page.locator("body").innerText({ timeout: 3000 }).catch(String));
    console.error(await page.evaluate(async () => {
      const reports = await Promise.all(window.voiceTest.connections.map((connection) => connection.getStats()));
      return reports.flatMap((report) => [...report.values()]
        .filter((stat) => stat.kind === "audio" && ["media-source", "inbound-rtp", "outbound-rtp"].includes(stat.type)));
    }).catch(String));
  }
  if (errors.length) console.error("Browser errors:", errors);
  console.error("Broker messages:", signaling);
  throw error;
} finally {
  await browser?.close();
  await unlink(microphone).catch(() => {});
  await rmdir(temp);
  await new Promise((resolve) => server.httpServer.close(resolve));
}
