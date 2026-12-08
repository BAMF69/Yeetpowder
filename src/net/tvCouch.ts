// ---------------------------------------------------------------------------
// tvCouch.ts
// Purpose : The rules of TV couch play (ADR 0010), with no DOM or three: the TV page hosts the room, phones join it
//           as controllers by scanning a QR code, and each joined phone gets one split-screen view on the TV.
// Usage   : tvViewSlots(room.present)            -> the room slots drawn on the TV, in view order (at most 4)
//           tvOptions(draft)                     -> room options for a TV game (4 human seats, or 8 with bots)
//           padLink(base, code, local)           -> the link a phone's camera opens to join as a controller
//           encodeTvOptions / decodeTvOptions    -> the options carried in a cast link (?tv&o=...)
//           seatName(view, count)                -> "TOP LEFT" etc., so a phone tells its player which view is theirs
// Notes   : Views follow seat order, not join order: the lowest slot is the top (left) view. A phone that leaves
//           frees its view and the others close up, which is what "automatically switch 2/3/4" means in play.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import { roomOptions, type RoomOptions } from "./roomOptions";
import type { Snapshot } from "./protocol";

/** TV seats keep at most this many inputs waiting (12 steps = 0.1 s): older ones fold together (Room.maxLag). */
export const TV_MAX_LAG = 12;
/** A phone silent this long (s) has gone (locked, tab killed, out of range): its seat frees up. */
export const TV_SILENT_S = 6;

/** Phones a TV takes: the split screen tops out at a 2x2 grid. */
export const TV_SEATS = 4;

/** The slots with a human (a phone), lowest first, at most TV_SEATS: one split-screen view each. */
export function tvViewSlots(present: readonly boolean[]): number[] {
  const out: number[] = [];
  present.forEach((human, slot) => { if (human && out.length < TV_SEATS) out.push(slot); });
  return out;
}

/** Can another phone take a seat? (bots never count: a phone takes a bot's place) */
export function tvHasSeat(present: readonly boolean[]): boolean {
  return present.filter(Boolean).length < TV_SEATS;
}

/**
 * Room options for a TV game: private, always eight seats (up to TV_SEATS phones plus `botCount` bots, 0 to 7), so
 * the captain can change the bot count or map later without rebuilding the room. Older links that only say
 * botFill: true mean "bots fill every free seat" (botCount 7).
 */
export function tvOptions(raw: Partial<RoomOptions> = {}): RoomOptions {
  const botCount = raw.botCount ?? (raw.botFill ? 7 : 0);
  return roomOptions({ level: "coliseum", ...raw, visibility: "private", capacity: 8, botCount });
}

/** The join link for a phone (the TV's QR code). `local` keeps the test link (?local-link) on the same channel. */
export function padLink(base: string, code: string, local = false): string {
  return `${base}?pad=${encodeURIComponent(code)}${local ? "&local-link" : ""}`;
}

/** Hostnames only this computer can reach: a phone that opens them gets its own phone, not the TV. */
const LOCAL_ONLY = /^(localhost|127(?:\.\d+){3}|\[::1\]|::1|0\.0\.0\.0)$/i;

/**
 * Where the TV's join QR should point, pseudocode:
 *   page on a real address (a LAN IP, a domain, GitHub Pages) -> that address, as is
 *   page on localhost and the dev server knows a network address -> the same page on that address
 *   page on localhost and none is known -> localhost, with a warning for the join card
 */
export function joinBase(href: string, lanHosts: readonly string[]): { base: string; warning: string } {
  const url = new URL(href);
  url.search = ""; url.hash = "";
  if (!LOCAL_ONLY.test(url.hostname)) return { base: url.href, warning: "" };
  if (lanHosts.length) { url.hostname = lanHosts[0]; return { base: url.href, warning: "" }; }
  return { base: url.href, warning: "Phones cannot reach \"localhost\": open this page at the computer's network address." };
}

/** The cast link's options, short and URL safe (base64url of the JSON). */
export function encodeTvOptions(options: RoomOptions): string {
  const json = JSON.stringify(options);
  // options are ASCII (ids and numbers), so btoa is safe; Node 22 has it too
  return btoa(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Reads options from a cast link; anything broken gives the defaults (the link is outside input). */
export function decodeTvOptions(raw: string | null): RoomOptions {
  if (!raw) return tvOptions();
  try {
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(b64);
    return tvOptions(JSON.parse(json) as Partial<RoomOptions>);
  } catch {
    return tvOptions();
  }
}

/** Where a view sits on the TV, in words for its phone (couchViews' layout: 2 stacked, 3 or 4 in a 2x2 grid). */
export function seatName(view: number, count: number): string {
  if (view < 0) return "";
  if (count <= 1) return "FULL SCREEN";
  if (count === 2) return view === 0 ? "TOP" : "BOTTOM";
  return ["TOP LEFT", "TOP RIGHT", "BOTTOM LEFT", "BOTTOM RIGHT"][view] ?? "";
}

/**
 * A snapshot as a phone receives it: without the end-of-match replay, which a controller never plays. With it a
 * finished match's snapshot was about 310 KB: past the phone's own 256 KB cap (MAX_SERVER_WIRE_BYTES) and the
 * WebRTC message limit (smaller on iPhone Safari), so the link closed and phones fell out of the split screen at
 * every match end (playtest 2026-12-08; the same-browser test link has no size limit, which hid it).
 */
export function phoneJson(snap: Snapshot): string {
  return JSON.stringify(snap.replay ? { ...snap, replay: undefined } : snap);
}

// ---------------------------------------------------------------------------
// End of tvCouch.ts
// ---------------------------------------------------------------------------
