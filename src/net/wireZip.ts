// ---------------------------------------------------------------------------
// wireZip.ts
// Purpose : Compresses what a browser-hosted room sends its guests. A full room's snapshot is ~15 KB of JSON 30 times
//           a second (~3.6 Mbit/s per guest); deflate makes it ~1.6 KB. That traffic goes through the paid TURN relay
//           (ADR 0013) and over phones' mobile data, so it is worth the few lines.
// Usage   : host:  const out = new Outbox(conn); out.zip = joinMsg.zip === true; out.send(new Wire(json))
//                   (one Wire for a snapshot sent to every guest: it is compressed once)
//           guest: inbox.push(raw, (text) => handle(text))  and join with { ..., zip: canZip() }
// Notes   : Uses the browser's own CompressionStream ("deflate-raw"), no library. It is asynchronous, so both ends keep
//           strict order with one queue per link: a small message can never overtake a compressed snapshot.
//           A guest only gets binary messages when it said it can read them (zip in its join), so older pages keep
//           working. A message still over CHUNK_CHARS compressed (the end-of-match replay) goes the old way, in text
//           pieces (wireChunks.ts). Inflating stops at MAX_INFLATE bytes (no decompression bombs).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { Log } from "../core/log";
import { CHUNK_CHARS, splitWire } from "./wireChunks";

/** Below this many characters a message goes as plain text: compressing it saves next to nothing. */
export const ZIP_MIN = 512;
/** Largest text an inflated message may become (the WebSocket and PeerJS limit for server messages). */
export const MAX_INFLATE = 2 * 1024 * 1024;

export const canZip = (): boolean => typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";

async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error(`inflated message over ${limit} bytes`); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength; }
  return out;
}

export async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return readAll(stream as ReadableStream<Uint8Array>, Number.MAX_SAFE_INTEGER);
}

export async function inflate(data: ArrayBuffer | ArrayBufferView | Blob): Promise<string> {
  const blob = data instanceof Blob ? data
    : new Blob([data instanceof ArrayBuffer ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()]);
  const stream = blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new TextDecoder().decode(await readAll(stream as ReadableStream<Uint8Array>, MAX_INFLATE));
}

export const isBinary = (raw: unknown): raw is ArrayBuffer | ArrayBufferView | Blob =>
  raw instanceof ArrayBuffer || ArrayBuffer.isView(raw) || (typeof Blob !== "undefined" && raw instanceof Blob);

/** One outgoing message, encoded at most once however many guests it goes to. */
export class Wire {
  private parts: string[] | null = null;
  private packed: Promise<Uint8Array | null> | null = null;
  constructor(readonly json: string) {}
  /** The message as text pieces (one piece unless it is huge). */
  plain(): string[] { return (this.parts ??= splitWire(this.json)); }
  /** The compressed message, or null when it is small or still too big for one channel message. */
  zipped(): Promise<Uint8Array | null> {
    this.packed ??= this.json.length < ZIP_MIN ? Promise.resolve(null)
      : deflate(this.json).then((bytes) => (bytes.byteLength <= CHUNK_CHARS ? bytes : null), () => null);
    return this.packed;
  }
}

interface Sink { readonly open: boolean; send(data: string | Uint8Array): void }

/** A link's outgoing queue: in order, compressed when the guest can read it. */
export class Outbox {
  /** Set from the guest's join message ({ zip: true }). */
  zip = false;
  private pending = 0;
  private tail: Promise<void> = Promise.resolve();
  constructor(private readonly conn: Sink) {}

  send(message: Wire | string): void {
    const wire = typeof message === "string" ? new Wire(message) : message;
    if (this.pending === 0 && (!this.zip || wire.json.length < ZIP_MIN)) { this.write(wire.plain()); return; }
    this.pending++;
    this.tail = this.tail.then(async () => {
      const bytes = this.zip ? await wire.zipped() : null;
      if (!this.conn.open) return;
      if (bytes) this.conn.send(bytes);
      else this.write(wire.plain());
    }).catch((error) => Log.warn("net", `send failed: ${String(error)}`)).finally(() => { this.pending--; });
  }

  private write(parts: readonly string[]): void {
    if (!this.conn.open) return;
    for (const part of parts) this.conn.send(part);
  }
}

/** A guest's incoming queue: binary messages are inflated, and everything is handled in arrival order. */
export class Inbox {
  private pending = 0;
  private tail: Promise<void> = Promise.resolve();

  push(raw: unknown, handle: (data: unknown) => void): void {
    const binary = isBinary(raw);
    if (!binary && this.pending === 0) { handle(raw); return; }
    this.pending++;
    this.tail = this.tail.then(async () => handle(binary ? await inflate(raw) : raw))
      .catch((error) => Log.warn("net", `dropped a message that would not inflate: ${String(error)}`))
      .finally(() => { this.pending--; });
  }
}

// ---------------------------------------------------------------------------
// End of wireZip.ts
// ---------------------------------------------------------------------------
