// ---------------------------------------------------------------------------
// tvCast.ts
// Purpose : "Play on TV" from a phone (ADR 0010): opens the TV page on a cast screen with the browser's Presentation
//           API (Chrome with a Chromecast or a cast-capable TV), and hears back the room code the TV opened, so the
//           phone joins as the first controller without scanning anything.
// Usage   : phone: if (canCast()) code = await castTv(url, signal)
//           TV:    reportTvCode(() => tvHost.code)   (ArenaWorld; does nothing on a page that was not cast)
// Notes   : Feature-detected: Safari, Firefox and many Android browsers have no PresentationRequest, and whether
//           a given cast receiver can run a WebRTC game page is NOT verified (no cast device in testing). Every
//           failure (no device picked, receiver refused, no code in CAST_WAIT_MS) rejects, and the menu falls back
//           to "open this link on the TV". Messages on the presentation connection: { t: "tv", code }.
//           Types are declared here: TypeScript's DOM library has no Presentation API.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import { Log } from "../../core/log";

/** How long the phone waits for the cast TV to open its room and report the code. */
export const CAST_WAIT_MS = 25000;

interface PresentationConnectionLike extends EventTarget {
  readonly state: string;
  send(data: string): void;
  close(): void;
  onmessage: ((e: MessageEvent) => void) | null;
}
interface PresentationRequestLike { start(): Promise<PresentationConnectionLike> }
interface ReceiverLike {
  connectionList: Promise<{ connections: PresentationConnectionLike[]; onconnectionavailable: ((e: { connection: PresentationConnectionLike }) => void) | null }>;
}
type PresentationWindow = Window & { PresentationRequest?: new (urls: string[]) => PresentationRequestLike };
type PresentationNavigator = Navigator & { presentation?: { receiver?: ReceiverLike | null } };

/** Can this browser try to cast a page to a screen? (true does not promise a screen is nearby) */
export function canCast(): boolean {
  return typeof (window as PresentationWindow).PresentationRequest === "function";
}

/** The connection the phone keeps while the TV plays (closing it may stop the cast on some receivers). */
const kept: PresentationConnectionLike[] = [];

/**
 * Casts `url` and resolves with the TV's room code, pseudocode:
 *   start a presentation (the browser asks which screen) -> wait for { t: "tv", code } on its connection
 *   no screen picked / refused / no code in time / cancelled -> reject with words for the player
 */
export async function castTv(url: string, signal: AbortSignal): Promise<string> {
  const Request = (window as PresentationWindow).PresentationRequest;
  if (!Request) throw new Error("This browser cannot cast.");
  const conn = await new Request([url]).start().catch((err: unknown) => {
    Log.warn("net", `cast: ${String(err)}`);
    throw new Error("No TV was picked, or it refused the game.");
  });
  kept.splice(0, kept.length, conn);
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => fail("The TV did not answer. Open the link on the TV instead."), CAST_WAIT_MS);
    const fail = (why: string) => { window.clearTimeout(timer); reject(new Error(why)); };
    signal.addEventListener("abort", () => fail("Cancelled"), { once: true });
    conn.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as { t?: string; code?: string };
        if (m.t === "tv" && typeof m.code === "string" && /^[A-Z]{4}$/.test(m.code)) { window.clearTimeout(timer); resolve(m.code); }
      } catch { /* not ours */ }
    };
  });
}

/** On a cast TV page: tell every presenting phone the room code once it is known (polled; cheap). */
export function reportTvCode(code: () => string): () => void {
  const receiver = (navigator as PresentationNavigator).presentation?.receiver;
  if (!receiver) return () => {};
  const conns: PresentationConnectionLike[] = [];
  let told = "";
  const timer = window.setInterval(() => {
    const c = code();
    if (!c || c === told) return;
    for (const conn of conns) if (conn.state === "connected") conn.send(JSON.stringify({ t: "tv", code: c }));
    if (conns.length) told = c;
  }, 250);
  void receiver.connectionList.then((list) => {
    conns.push(...list.connections);
    list.onconnectionavailable = (e) => { conns.push(e.connection); told = ""; };
    Log.info("net", `TV_CAST_RECEIVER ${conns.length} phone(s)`);
  });
  return () => window.clearInterval(timer);
}

// ---------------------------------------------------------------------------
// End of tvCast.ts
// ---------------------------------------------------------------------------
