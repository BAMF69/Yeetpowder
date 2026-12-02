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
import type { Screen, Shell } from "./app";
import { connectParty, prepareParty, localParty, type PartySession } from "../game/net/partySession";
import { prepareCouch, prepareTv } from "../game/couchSetup";
import { preparePad } from "../game/PadWorld";
import { castTv } from "../game/net/tvCast";
import { encodeTvOptions, tvOptions } from "../net/tvCouch";
import { roomOptions, type RoomOptions } from "../net/roomOptions";
import type { ClientMsg } from "../net/protocol";
import { Log } from "../core/log";

export type RoomKind = "quick" | "create" | "join" | "couch" | "spectate" | "solo" | "tv";
export type LaunchResult = { ok: true } | { ok: false; reason: string };

export async function launchRoom(shell: Shell, kind: RoomKind, request: ClientMsg, signal: AbortSignal,
  couch?: { players: number; keyboard: boolean }): Promise<LaunchResult> {
  if (kind === "solo" && request.t === "create") {
    const session = localParty(roomOptions({ ...request.options, visibility: "private", botFill: true }) as RoomOptions);
    prepareParty(session);
    shell.worldOption = session.options.level; shell.startGame("main");
    return { ok: true };
  }
  if (kind === "couch" && request.t === "create" && couch) {
    const o = request.options ?? {};
    const options = roomOptions({ ...o, visibility: "private", capacity: o.botFill ? Math.max(couch.players, o.capacity ?? 8) : couch.players });
    prepareCouch({ options, players: couch.players, keyboard: couch.keyboard });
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
    if (kind === "create" && request.t === "create" && request.options?.visibility !== "public") {
      request = { ...request, options: { ...request.options, waitForHost: true } };
    }
    const session = await connectParty(request, signal, shell.params.has("offline"));
    if (signal.aborted) { session.close(); return { ok: false, reason: "" }; }
    if (session.options.waitForHost && session.slot >= 0 && session.latest?.match?.phase !== "playing") {
      shell.replace(codeLobby(shell, session));
    } else {
      enterParty(shell, session);
    }
    return { ok: true };
  } catch (error) {
    if (signal.aborted) return { ok: false, reason: "" };
    return { ok: false, reason: error instanceof Error ? error.message : shell.i18n.t("room.failed") };
  }
}

export function enterParty(shell: Shell, session: PartySession): void {
  prepareParty(session);
  shell.worldOption = session.options.level;
  Log.info("net", `PARTY_JOINED ${session.code} slot=${session.slot} capacity=${session.options.capacity} mode=${session.options.mode}${session.offline ? " offline" : ""}`);
  shell.startGame("main");
}

function codeLobby(shell: Shell, session: PartySession): Screen {
  const t = (key: string) => shell.i18n.t(key);
  const root = document.createElement("section");
  root.className = "screen dim";
  root.dataset.screen = "code-lobby";
  const panel = document.createElement("div");
  panel.className = "panel narrow";
  const title = document.createElement("h2");
  title.textContent = t("room.lobby");
  const code = document.createElement("input");
  code.value = session.code;
  code.readOnly = true;
  code.setAttribute("aria-label", t("room.code"));
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = t("room.waitGuest");
  const button = (key: string, action: () => void) => {
    const b = document.createElement("button");
    b.className = "bz-btn";
    b.textContent = t(key);
    b.onclick = action;
    return b;
  };
  const copy = button("room.copyCode", () => {
    if (navigator.clipboard) void navigator.clipboard.writeText(session.code)
      .then(() => { copy.textContent = t("room.codeCopied"); }).catch(() => { code.focus(); code.select(); });
    else { code.focus(); code.select(); }
  });
  const start = button("room.startMatch", () => {
    start.disabled = true;
    session.transport.send({ t: "start" });
  });
  start.disabled = true;
  panel.append(title, code, copy, status, start, button("credits.back", () => shell.back()));
  root.append(panel);
  let handedOff = false;
  let timer = 0;
  return {
    id: "code-lobby", root, cancel: () => shell.back(),
    enter: () => {
      timer = window.setInterval(() => {
        if (session.transport.status !== "closed") return;
        window.clearInterval(timer);
        status.textContent = session.transport.failReason || t("room.failed");
        start.disabled = true;
      }, 250);
      session.subscribe((message) => {
        if (message.t !== "snap" || handedOff) return;
        if (message.match?.launching || message.match?.phase === "playing") {
          handedOff = true;
          queueMicrotask(() => enterParty(shell, session));
          return;
        }
        const host = session.slot === message.owner;
        const names = message.present.flatMap((present, slot) => present ? [message.profiles?.[slot]?.name ?? `Player ${slot + 1}`] : []);
        start.hidden = !host;
        start.disabled = names.length < 2;
        const instruction = t(host ? names.length < 2 ? "room.waitGuest" : "room.canStart" : "room.waitHost");
        const text = `${instruction} ${shell.i18n.t("room.joinedPlayers", { names: names.join(", ") })}`;
        if (status.textContent !== text) status.textContent = text;
      });
    },
    leave: () => {
      window.clearInterval(timer);
      if (!handedOff) session.close();
    },
  };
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
