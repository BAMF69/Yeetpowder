// ---------------------------------------------------------------------------
// launch.ts
// Purpose : Starts a match from a menu: offline solo rooms and couch games locally, Quick Play / Make / Join /
//           Watch through matchmaking. The connection completes before the game builds its arena.
// Usage   : const r = await launchRoom(shell, "create", { t: "create", options }, controller.signal)
//           if (!r.ok) show(r.reason)
// Notes   : The start logic of the old dropdown form (partyScreen.ts start()), moved here unchanged so the icon
//           screens (iconMenus.ts) and any deep link share one path. ?offline turns Quick Play into a local room.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-26
// ---------------------------------------------------------------------------
import type { Shell } from "./app";
import { ControllerCodeError, connectParty, prepareParty, localParty, type PartySession } from "../game/net/partySession";
import { prepareCouch, prepareTv } from "../game/couchSetup";
import { preparePad } from "../game/PadWorld";
import { castTv } from "../game/net/tvCast";
import { padLink, encodeTvOptions, tvOptions } from "../net/tvCouch";
import { roomOptions, type RoomOptions } from "../net/roomOptions";
import type { SeatInput } from "../net/roomSeats";
import type { ClientMsg } from "../net/protocol";
import { Log } from "../core/log";
import { OnlineSplit } from "../game/net/onlineSplit";
import { codeLobby } from "./iconMenus";

export type RoomKind = "quick" | "create" | "join" | "couch" | "spectate" | "solo" | "tv";
export interface RoomPresentation { lan?: boolean; input?: SeatInput; sharedOutput?: boolean }
export type LaunchResult = { ok: true } | { ok: false; reason: string };

export async function launchRoom(shell: Shell, kind: RoomKind, request: ClientMsg, signal: AbortSignal,
  couch?: { players: number; keyboard: boolean }, presentation: RoomPresentation = {}): Promise<LaunchResult> {
  if (kind === "solo" && request.t === "create") {
    const session = localParty(roomOptions({ ...request.options, visibility: "private", botFill: true }) as RoomOptions);
    session.input = presentation.input ?? "auto";
    prepareParty(session);
    shell.worldOption = session.options.level; shell.startGame("main");
    return { ok: true };
  }
  if (kind === "couch" && request.t === "create" && couch) {
    const o = request.options ?? {};
    const options = roomOptions({ ...o, visibility: "private", capacity: o.botFill ? Math.max(couch.players, o.capacity ?? 8) : 4 });
    prepareCouch({ ...couch, options });
    shell.worldOption = "couch"; shell.startGame("main");
    return { ok: true };
  }
  if (kind === "tv" && request.t === "create") {
    // this screen is the TV: it hosts the room and shows the join QR (ADR 0010)
    prepareTv({ tv: true, options: tvOptions(request.options) });
    shell.worldOption = "tv"; shell.startGame("main");
    return { ok: true };
  }
  try {
    if (kind === "create" && request.t === "create" && request.options?.visibility !== "public" && !request.options?.practice) {
      request = { ...request, options: { ...request.options, waitForHost: true } };
    }
    const session = await connectParty(request, signal, shell.params.has("offline"), presentation.lan);
    session.input = presentation.input ?? "auto";
    session.sharedOutput = presentation.sharedOutput === true;
    if (session.sharedOutput) {
      session.split = new OnlineSplit(session);
      session.split.primaryEnabled = !session.watching;
    }
    if (signal.aborted) { session.close(); return { ok: false, reason: "" }; }
    if (session.options.waitForHost && session.slot >= 0 && session.latest?.match?.phase !== "playing") {
      shell.stopGame();
      shell.replace(codeLobby(shell, session, () => enterParty(shell, session)));
    } else {
      enterParty(shell, session);
    }
    return { ok: true };
  } catch (error) {
    if (signal.aborted) return { ok: false, reason: "" };
    if (error instanceof ControllerCodeError) {
      // a fresh page, as the join screen does for a controller (iOS keeps typed codes in its shake-to-undo history)
      location.assign(padLink(location.origin + location.pathname, error.code, shell.params.has("local-link")));
      return { ok: true };
    }
    const reason = error instanceof Error ? error.message : shell.i18n.t("room.failed");
    return { ok: false, reason: presentation.lan ? `${reason} Open the game from the LAN host (npm run duel).` : reason };
  }
}

export function enterParty(shell: Shell, session: PartySession): void {
  prepareParty(session);
  shell.worldOption = session.options.level;
  Log.info("net", `PARTY_JOINED ${session.code} slot=${session.slot} capacity=${session.options.capacity} mode=${session.options.mode}${session.offline ? " offline" : ""}`);
  shell.startGame("main");
}

/** The TV page's link for these options (cast receivers open it; ?local-link carries over for tests). */
export function tvPageLink(options: Partial<RoomOptions>, local = false): string {
  return `${location.origin}${location.pathname}?tv&o=${encodeTvOptions(tvOptions(options))}${local ? "&local-link" : ""}`;
}

/**
 * A phone's "Play on TV" with casting, pseudocode:
 *   cast the TV page with these options -> the TV opens the room and reports its code -> this phone joins it as
 *   the first controller (the captain). Any failure returns its reason; the menu then offers the link instead.
 */
export async function castToTv(shell: Shell, options: Partial<RoomOptions>, signal: AbortSignal): Promise<LaunchResult> {
  try {
    const code = await castTv(tvPageLink(options), signal);
    if (signal.aborted) return { ok: false, reason: "" };
    Log.info("net", `TV_CAST_JOINING ${code}`);
    preparePad(code); shell.startGame("main");
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: signal.aborted ? "" : error instanceof Error ? error.message : String(error) };
  }
}

// ---------------------------------------------------------------------------
// End of launch.ts
// ---------------------------------------------------------------------------
