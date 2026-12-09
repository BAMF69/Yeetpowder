// ---------------------------------------------------------------------------
// wireChunks.ts
// Purpose : Cuts a server message too big for one WebRTC data channel message into pieces, and joins them again.
//           The end-of-match snapshot carries the "Yeet of the match" replay (about 300 KB), past the channel's
//           per-message limit (about 256 KB in Chrome, less on iPhone Safari), so the link could close at match end.
// Usage   : host:  for (const part of splitWire(json)) conn.send(part)
//           guest: const whole = joiner.push(raw)   // null until the last piece is in
// Notes   : Only for PeerJS (CONNECT is "raw": no chunking of its own). The WebSocket server needs none of this.
//           A piece is "~<index>/<count>~<text>"; a whole message is JSON and starts with "{", so they cannot be
//           confused. The channel is reliable and ordered and the host sends the pieces in one go, so they need no
//           message id. A gap or a bad header drops the unfinished message.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-08
// ---------------------------------------------------------------------------

/** Characters of the message per piece. UTF-8 is at most 3 bytes a character here, so a piece stays under 48 KB. */
export const CHUNK_CHARS = 16 * 1024;
/** The most pieces the guest will collect (2 M characters, several times the largest replay). */
export const MAX_CHUNKS = 128;

const HEADER = /^~(\d{1,3})\/(\d{1,3})~/;

/** The strings to send, in order, for one message: itself when it is small, else numbered pieces. */
export function splitWire(message: string): string[] {
  if (message.length <= CHUNK_CHARS) return [message];
  const pieces: string[] = [];
  for (let from = 0; from < message.length;) {
    let to = Math.min(message.length, from + CHUNK_CHARS);
    // never cut an emoji's surrogate pair in two: each half would arrive as a replacement character
    const last = message.charCodeAt(to - 1);
    if (to < message.length && last >= 0xd800 && last <= 0xdbff) to--;
    pieces.push(message.slice(from, to));
    from = to;
  }
  return pieces.map((piece, i) => `~${i}/${pieces.length}~${piece}`);
}

/** One per connection: takes what arrives and hands back whole messages. */
export class WireJoiner {
  private pieces: string[] = [];
  private count = 0;

  /** The whole message `raw` completes (or is), else null. Anything that is not a piece passes straight through. */
  push(raw: unknown): unknown {
    if (typeof raw !== "string" || !raw.startsWith("~")) return raw;
    const header = HEADER.exec(raw);
    const index = Number(header?.[1]), count = Number(header?.[2]);
    if (index === 0) this.reset(count);
    const piece = header ? raw.slice(header[0].length) : "";
    if (!header || count > MAX_CHUNKS || count !== this.count || index !== this.pieces.length || piece.length > CHUNK_CHARS) {
      this.reset(0);
      return null;
    }
    this.pieces.push(piece);
    if (this.pieces.length < count) return null;
    const whole = this.pieces.join("");
    this.reset(0);
    return whole;
  }

  private reset(count: number): void {
    this.pieces = [];
    this.count = count;
  }
}

// ---------------------------------------------------------------------------
// End of wireChunks.ts
// ---------------------------------------------------------------------------
