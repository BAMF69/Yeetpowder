// ---------------------------------------------------------------------------
// chatFilter.ts
// Purpose : Cleans one in-game chat line before anyone else sees it: strips control and invisible characters, hides
//           personal information (phone numbers, emails, street addresses, links, "my snap is ..."), and masks
//           obscenities. Also the per-seat send limit (ChatThrottle).
// Usage   : const r = filterChat(raw); if (r.ok) broadcast(r.text);   const t = new ChatThrottle(); t.allow(slot, now, text)
// Notes   : The HOST runs this, never the sender's browser: a modified client could skip a client-side filter.
//           Basic on purpose (no word list is complete): it catches the common disguises (leetspeak, lookalike
//           letters, "f u c k", "fuuuuck", digits spelled out) and prefers a false hide to a leak.
//           Known false hides: "2 on the road" reads as a street address; "chink in the armor" as a slur.
//           Word lists: data/chat_filter.json. Limits: CHAT below. No three or DOM import (Node and browser).
// Authored: Written with Claude
// ---------------------------------------------------------------------------
import words from "../../data/chat_filter.json";
import { LOOKALIKE } from "./profile";

/** Tunables for chat. */
export const CHAT = {
  /** Longest line shown, in characters (cut after filtering, so a cut can never split a number into a leak). */
  maxLength: 120,
  /** The longest raw line the filter reads; more is dropped first, which bounds the cost of the patterns. */
  maxRaw: 400,
  /** What replaces personal information. */
  mark: "[hidden]",
  /** This many digits (or spelled-out digits) in a row, however spaced, is hidden: a phone number is 7 or more. */
  digitsHidden: 7,
  /** Send limit per seat: a burst of `burst` lines, then one every `gapMs`. */
  burst: 3,
  gapMs: 1500,
  /** The same line from the same seat within this long is dropped. */
  repeatMs: 10_000,
} as const;

export interface ChatResult {
  /** The line to show everyone (empty when not ok). */
  text: string;
  /** False when nothing is left worth sending (empty, or only personal information). */
  ok: boolean;
  /** Personal information was removed (tell the sender, so they learn why). */
  hidden: boolean;
  /** An obscenity was masked. */
  masked: boolean;
}

// ---- cleaning -------------------------------------------------------------------------------------------------

/** Control, zero-width and direction characters, and angle brackets (the HUD draws text as HTML in places). */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿<>]/g;

/** NFKC, no invisible characters, one space between words. */
export function cleanChat(raw: unknown): string {
  if (typeof raw !== "string") return "";
  // whitespace first: a newline or tab is a space, not nothing ("a\nb" must not become "ab")
  return raw.slice(0, CHAT.maxRaw).normalize("NFKC").replace(/\s+/g, " ").replace(INVISIBLE, "").replace(/ {2,}/g, " ").trim();
}

// ---- personal information -------------------------------------------------------------------------------------

const NUM = String.raw`(?:\d|\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b)`;
const SOCIALS = String.raw`(?:snap(?:chat)?|insta(?:gram)?|discord|kik|telegram|whatsapp|tiktok|facebook|fb|twitter|phone|cell|number|email|e-mail|address)`;
const STREET = String.raw`(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|ct|ter|terrace|pkwy|parkway|hwy|highway)`;
const TLD = String.raw`(?:com|net|org|gg|io|tv|me|ly|co|xyz|app|gl|link|ru|info|us|uk|ca|de|fr)`;

/** Patterns in the order they run. The first group hides the REST of the line: the detail follows the phrase. */
const PERSONAL: RegExp[] = [
  new RegExp(String.raw`\b(?:my\s+(?:home\s+)?address\s+is|i\s+live\s+(?:at|on)|(?:add|dm|follow|text|call|msg|message)\s+me\s+(?:on|at)\s+${SOCIALS}\b|my\s+${SOCIALS}\s+(?:is|=|:))[\s\S]*$`, "i"),
  // emails, with "[at]" and "[dot]" disguises ("at" and "dot" as plain words would hide ordinary chat)
  /[a-z0-9._%+-]+\s?(?:@|\[at\]|\(at\))\s?[a-z0-9-]+(?:\s?(?:\.|\[dot\]|\(dot\))\s?[a-z0-9-]+)+/i,
  /\b(?:https?:\/\/|www\.)\S+/i,
  new RegExp(String.raw`\b[a-z0-9-]{2,}(?:\s?(?:\.|\[\.\]|\[dot\]|\(dot\))\s?[a-z0-9-]+)*\s?(?:\.|\[\.\]|\[dot\]|\(dot\))\s?${TLD}\b(?:\/\S*)?`, "i"),
  /\b\d{1,3}(?:\.\d{1,3}){3}\b/,
  // phone numbers and any long digit run, also spelled out ("five five five one two three four")
  new RegExp(String.raw`\+?${NUM}(?:[\s().\-_/,]*${NUM}){${CHAT.digitsHidden - 1},}`, "i"),
  // "123 Main St", "12 Maple Avenue apt 4": a number, one or two name words, a street word
  new RegExp(String.raw`\b\d{1,5}\s+(?:[a-z0-9.'-]+\s+){1,2}${STREET}\b\.?(?:\s+(?:apt|apartment|unit|suite|ste|#)\s*\w+)?`, "i"),
  /\bp\.?\s?o\.?\s?box\s+\d+/i,
  /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/, // "IL 62704" (case-sensitive: players type "gg 12345" in lower case)
  /\b[a-z]{1,2}\d[a-z\d]?\s?\d[a-z]{2}\b/i, // UK postcodes
];

/** Replaces personal information with the mark; neighbouring marks merge into one. */
export function hidePersonalInfo(text: string): { text: string; hidden: boolean } {
  let out = text;
  for (const pattern of PERSONAL) out = out.replace(new RegExp(pattern.source, pattern.flags + "g"), CHAT.mark);
  const merged = out.split(CHAT.mark + " " + CHAT.mark).join(CHAT.mark).split(CHAT.mark + CHAT.mark).join(CHAT.mark);
  return { text: merged, hidden: merged !== text };
}

// ---- obscenities ----------------------------------------------------------------------------------------------

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b",
  "$": "s", "@": "a", "!": "i", "|": "i", "€": "e", "£": "e", "+": "t" };
const SAFE = words.safe, EXACT = new Set(words.exact);

/** Letters only: accents off, lookalike letters and leetspeak folded ("Sh1t" and "ѕhіt" both read "shit"). */
function letters(s: string): string {
  return [...s.normalize("NFD").replace(/\p{M}/gu, "")].map((c) => { const l = c.toLowerCase(); return LOOKALIKE[l] ?? LEET[l] ?? l; })
    .join("").replace(/[^a-z]/g, "");
}
const edgeTrim = (token: string) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
/** "fuuuuck" reads "fuck" (3 or more of one letter; two stay, since "ass" and "shiitake" are words). */
const squeeze = (s: string) => s.replace(/(.)\1{2,}/g, "$1");

/** Is this folded run of letters one obscene word, or does it hold a long one? */
function obscene(folded: string): boolean {
  for (const c of new Set([folded, squeeze(folded)])) {
    if (EXACT.has(c) || (c.endsWith("s") && EXACT.has(c.slice(0, -1)))) return true;
    if (SAFE.some((w) => c.includes(w))) return true;
  }
  return false;
}

/** Keeps a token's first character and its closing punctuation, stars the rest: "ass." reads "a**.". */
function star(token: string): string {
  const tail = /[.,!?;:'")\]]+$/.exec(token)?.[0] ?? "";
  const core = [...token.slice(0, token.length - tail.length)];
  return core.slice(0, 1).join("") + "*".repeat(Math.max(0, core.length - 1)) + tail;
}

/**
 * Masks obscene words. Checks each word (trailing punctuation off, then as typed so "a$$" works), and runs of single
 * characters ("f u c k", "f. u. c. k") as one word.
 */
export function maskObscenities(text: string): { text: string; masked: boolean } {
  const tokens = text.split(" ");
  const bad = tokens.map((t) => obscene(letters(edgeTrim(t))) || obscene(letters(t)));
  // runs of single-character tokens, for example "f u c k": slide a window as long as each word
  const single = tokens.map((t) => [...edgeTrim(t)].length === 1);
  for (let i = 0; i < tokens.length; i++) {
    if (!single[i]) continue;
    let j = i;
    while (j < tokens.length && single[j]) j++;
    for (const w of [...SAFE, ...EXACT]) {
      for (let s = i; s + w.length <= j; s++) {
        if (letters(tokens.slice(s, s + w.length).join("")) === w) for (let k = s; k < s + w.length; k++) bad[k] = true;
      }
    }
    i = j;
  }
  const masked = bad.some(Boolean);
  // inside a run of single letters ("f u c k") only the first keeps its letter: "f * * *"
  const run = (i: number) => i > 0 && bad[i - 1] && single[i - 1] && single[i];
  return { text: masked ? tokens.map((t, i) => (!bad[i] ? t : run(i) ? "*" : star(t))).join(" ") : text, masked };
}

// ---- the whole line -------------------------------------------------------------------------------------------

/** Clean, hide personal information, mask obscenities, cut to length. Never throws; `raw` may be anything. */
export function filterChat(raw: unknown): ChatResult {
  const cleaned = cleanChat(raw);
  const info = hidePersonalInfo(cleaned);
  const swears = maskObscenities(info.text);
  const text = [...swears.text].slice(0, CHAT.maxLength).join("").trim();
  // a line that is only the mark says nothing but "someone tried": do not send it
  const left = text.split(CHAT.mark).join("").replace(/[\s\p{P}\p{S}]/gu, "");
  return { text: left ? text : "", ok: left.length > 0, hidden: info.hidden, masked: swears.masked };
}

// ---- send limit -----------------------------------------------------------------------------------------------

export type ChatVerdict = "ok" | "slow" | "repeat";

/** Per-seat limit: a burst, then a steady gap, and no saying the same line again at once. Time is passed in (tests). */
export class ChatThrottle {
  private seats = new Map<number, { tokens: number; at: number; last: string; lastAt: number }>();

  allow(slot: number, nowMs: number, text: string): ChatVerdict {
    const seat = this.seats.get(slot) ?? { tokens: CHAT.burst, at: nowMs, last: "", lastAt: -Infinity };
    seat.tokens = Math.min(CHAT.burst, seat.tokens + (nowMs - seat.at) / CHAT.gapMs);
    seat.at = nowMs;
    this.seats.set(slot, seat);
    const same = text.toLowerCase();
    if (same === seat.last && nowMs - seat.lastAt < CHAT.repeatMs) return "repeat";
    if (seat.tokens < 1) return "slow";
    seat.tokens -= 1; seat.last = same; seat.lastAt = nowMs;
    return "ok";
  }

  /** A seat left: forget it, so the next player in that slot starts with a full burst. */
  forget(slot: number): void { this.seats.delete(slot); }
}

// ---- receiving ------------------------------------------------------------------------------------------------

/**
 * A chat line from the network, checked again on arrival: the host already filtered it, but a room hosted in someone's
 * browser could be modified, and this is cheap. Returns what to draw, or null when it is malformed or empty.
 */
export function incomingChat(m: unknown): { slot: number; name: string; text: string } | null {
  if (!m || typeof m !== "object") return null;
  const { slot, name, text } = m as Record<string, unknown>;
  if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 0 || slot > 15) return null;
  const said = filterChat(text);
  if (!said.ok) return null;
  return { slot, name: cleanChat(name).slice(0, 20) || `Player ${slot + 1}`, text: said.text };
}
