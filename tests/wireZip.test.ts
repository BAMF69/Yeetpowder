// ---------------------------------------------------------------------------
// wireZip.test.ts
// Purpose : Compressed room traffic arrives whole and in order, only to guests that can read it, falls back to text
//           when compression would not fit one message, and refuses decompression bombs.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { CHUNK_CHARS, WireJoiner } from "../src/net/wireChunks";
import { deflate, Inbox, inflate, MAX_INFLATE, Outbox, Wire, ZIP_MIN } from "../src/net/wireZip";
import { Room } from "../src/net/room";
import { quickOptions } from "../src/net/roomOptions";
import { TUNING } from "../src/core/yeet/tuning";

/**
 * Waits for everything an Outbox or Inbox has queued so far. Compression takes as long as the machine takes: a fixed
 * sleep here failed in most full-suite runs.
 */
const drained = (queue: Outbox | Inbox) => (queue as unknown as { tail: Promise<void> }).tail;
/** These compress up to 2 MB while the rest of the suite competes for the CPU. */
const SLOW = 30_000;

function link() {
  const got: unknown[] = [];
  const sink = { open: true, send: (data: string | Uint8Array) => { got.push(data); } };
  return { sink, got, out: new Outbox(sink) };
}

async function receive(raw: unknown[]): Promise<string[]> {
  const inbox = new Inbox(), joiner = new WireJoiner(), texts: string[] = [];
  for (const r of raw) inbox.push(r, (data) => { const whole = joiner.push(data); if (typeof whole === "string") texts.push(whole); });
  await drained(inbox);
  return texts;
}

function fullRoomSnapshot(): string {
  const room = new Room("ABCD", quickOptions());
  for (let i = 0; i < 8; i++) room.join();
  for (let s = 0; s < Math.round(10 / TUNING.step); s++) room.step();
  return JSON.stringify(room.snapshot());
}

describe("compressed room traffic", () => {
  it("shrinks a full room's snapshot several times and restores it exactly", async () => {
    const json = fullRoomSnapshot();
    const bytes = await deflate(json);
    expect(bytes.byteLength * 4).toBeLessThan(json.length);
    expect(await inflate(bytes)).toBe(json);
  });

  it("keeps order: a small message sent after a compressed one arrives after it", async () => {
    const { out, got } = link();
    out.zip = true;
    const big = fullRoomSnapshot();
    out.send(new Wire(big));
    out.send(JSON.stringify({ t: "pong", at: 1 }));
    await drained(out);
    expect(got[0]).toBeInstanceOf(Uint8Array);
    expect(typeof got[1]).toBe("string");
    expect(await receive(got)).toEqual([big, '{"t":"pong","at":1}']);
  });

  it("sends plain text to guests that did not ask for compression", async () => {
    const { out, got } = link();
    const big = fullRoomSnapshot();
    out.send(new Wire(big));
    expect(got).toEqual([big]); // at once, no queue
  });

  it("falls back to text pieces when even the compressed message is too big", async () => {
    const { out, got } = link();
    out.zip = true;
    let noise = "";
    for (let i = 0; noise.length < 200_000; i++) noise += Math.random().toString(36);
    const huge = JSON.stringify({ t: "snap", replay: noise });
    out.send(new Wire(huge));
    await drained(out);
    expect(got.every((part) => typeof part === "string" && part.length <= CHUNK_CHARS + 20)).toBe(true);
    expect(await receive(got)).toEqual([huge]);
  }, SLOW);

  it("leaves tiny messages uncompressed", async () => {
    expect(await new Wire("x".repeat(ZIP_MIN - 1)).zipped()).toBeNull();
  });

  it("refuses a decompression bomb", async () => {
    const bomb = await deflate("0".repeat(MAX_INFLATE + 1024));
    await expect(inflate(bomb)).rejects.toThrow(/over/);
    expect(await receive([bomb, '{"t":"ok"}'])).toEqual(['{"t":"ok"}']);
  }, SLOW);
});
