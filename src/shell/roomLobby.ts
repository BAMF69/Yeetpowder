// ---------------------------------------------------------------------------
// roomLobby.ts
// Purpose : The room lobby between Make/Join and the match: the QR code in the middle, one card (name, operator,
//           remove) for every control device playing on this screen around it, and Add player.
//           Adding a player turns the session into a split screen (OnlineSplit); a phone can be added as a
//           controller for this screen, which swaps the middle code to the split screen's controller code.
// Usage   : shell.replace(codeLobby(shell, session, () => enterParty(shell, session)))
// Notes   : Browser only (DOM). Players elsewhere scan the room code and play on their own device.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import type { Screen, Shell } from "./app";
import { GridMenu, bar, goButton } from "./menuKit";
import { mkScreen, typingGuard } from "./iconMenus";
import { el, tl, val } from "./ui";
import { kitChoices, OPERATOR_IDS, operatorGroup } from "./portrait";
import { operatorIcon } from "./operatorIcons";
import { icon } from "./icons";
import { roomInvite } from "../game/net/roomPresentation";
import { roomQrSvg } from "../game/net/roomQr";
import { RoomVoiceControls } from "../game/net/roomVoiceControls";
import type { PartySession } from "../game/net/partySession";
import { OnlineSplit, type SplitGuest } from "../game/net/onlineSplit";
import LAN_HOSTS from "virtual:lan-hosts";
import { joinBase, padLink, TV_SEATS } from "../net/tvCouch";
import { kitOf, OPERATORS, playerProfile, withKit, type PlayerProfile } from "../net/profile";
import { localProfile, saveProfile } from "../game/playerProfile";

/** How often the lobby looks at its split screen: phone links, controller joins, connection state. */
const TICK_MS = 100;

/** One card: a control device playing on this screen. */
interface Seat { id: string; device: string; profile: PlayerProfile; note: string; edit?: (p: PlayerProfile) => void; remove?: () => void }

export function codeLobby(shell: Shell, session: PartySession, play: () => void): Screen {
  const i = shell.i18n;
  const local = shell.params.has("local-link");
  const joined = local ? { base: location.origin + location.pathname, warning: "" } : joinBase(location.href, LAN_HOSTS);
  const keyboard = session.input === "keyboard" || (session.input === "auto" && !shell.input.lastDevice.startsWith("pad_"));
  let handedOff = false, copied = false, starting = false, showPad = false, timer = 0, stamp = "", note = "";
  let host = session.slot === (session.latest?.owner ?? 0);
  let remote: string[] = [];
  let connectionError = "";
  let voiceControls: RoomVoiceControls | null = null;

  const split = (): OnlineSplit => {
    if (!session.split) { session.split = new OnlineSplit(session, keyboard); session.split.openQrOnEntry = false; }
    return session.split;
  };

  /** The device index of a connected controller that is not playing yet (-1: none). Pad n is device n + 1 when player 1 types. */
  const freePad = (): number => {
    const offset = split().keyboard ? 1 : 0;
    const pad = Array.from(navigator.getGamepads?.() ?? []).findIndex((p, n) => !!p?.connected && n + offset > 0 && !session.split!.devices.has(n + offset));
    return pad < 0 ? -1 : pad + offset;
  };

  const addPlayer = () => {
    const device = freePad();
    if (device < 0 || !split().device(device, true, true)) note = i.t("room.noController");
    else note = "";
    refresh(true);
  };

  const guestSeat = (guest: SplitGuest, n: number, deviceName: string): Seat => ({
    id: `seat-${n}`, device: deviceName, note: guest.note,
    // the room names the seat ("Player 2") once it is taken; until then show what the guest asked for
    profile: (guest.session && !guest.session.watching ? session.latest?.profiles?.[guest.session.slot] : undefined) ?? guest.profile,
    edit: guest.phone === undefined ? (p) => session.split?.setProfile(guest, p) : undefined,
    remove: () => { session.split?.removeGuest(guest); refresh(true); },
  });

  const seats = (): Seat[] => {
    const typed = session.split ? session.split.keyboard : keyboard;
    const list: Seat[] = session.watching ? [] : [{
      id: "seat-0", device: i.t(typed ? "room.deviceKeys" : "room.devicePad"), note: "", profile: localProfile(),
      edit: (p) => { saveProfile(p); session.transport.send({ t: "profile", profile: p }); },
    }];
    if (!session.split) return list;
    for (const [index, guest] of session.split.devices) {
      list.push(guestSeat(guest, list.length, i.t("room.deviceNumber", { n: String(index + (typed ? 0 : 1)) })));
    }
    for (const guest of session.split.phones.values()) list.push(guestSeat(guest, list.length, i.t("room.devicePhone")));
    return list;
  };

  const stampNow = () => JSON.stringify([host, voiceControls?.available, remote, connectionError, showPad, session.split?.host.code ?? "",
    session.split?.host.guard.locked, session.split?.host.guard.requests.map((r) => r.id),
    seats().map((s) => [s.device, s.note, s.profile.name, s.profile.operator])]);

  /** Redraws when something visible changed; typing in a name box keeps its text and caret. */
  const refresh = (force = false) => {
    const next = stampNow();
    if (!force && next === stamp) return;
    const typing = document.activeElement instanceof HTMLInputElement && screen.root.contains(document.activeElement) ? document.activeElement : null;
    if (typing && !force) return; // redraw once the name is finished (blur)
    stamp = next;
    screen.render?.();
  };

  /** A seat card's button: icon and word, or the icon alone (the word is then only its spoken name). */
  function small(menu: GridMenu, id: string, glyph: string, label: string, accept: () => void, iconOnly = false): HTMLElement {
    const b = el("button", "mk-seat-btn");
    b.type = "button";
    b.append(icon(glyph), tl(i, label, iconOnly ? "mk-hidden-label" : "mk-goword"));
    return menu.add({ id, el: b, accept }).el;
  }

  function card(menu: GridMenu, seat: Seat): HTMLElement {
    const box = el("div", "mk-seat");
    box.dataset.seat = seat.id;
    box.append(val(seat.device, "mk-seat-device"));
    box.append(operatorIcon(seat.profile.operator, "op-icon mk-seat-icon"));
    if (seat.edit) {
      const edit = seat.edit;
      let profile = seat.profile;
      const change = (p: PlayerProfile) => { profile = playerProfile(p); edit(profile); };
      const ops = el("div", "mk-seat-ops");
      const step = (d: number) => {
        const k = (OPERATOR_IDS.indexOf(operatorGroup(profile.operator)) + d + OPERATOR_IDS.length) % OPERATOR_IDS.length;
        change({ ...profile, operator: withKit(OPERATOR_IDS[k], kitOf(profile.operator)) });
        refresh(true);
      };
      const kit = () => {
        const kits = kitChoices(profile.operator);
        change({ ...profile, operator: kits[(kits.indexOf(profile.operator) + 1) % kits.length] });
        refresh(true);
      };
      ops.append(small(menu, `${seat.id}-prev`, "back", "mk.prev", () => step(-1), true), val(OPERATORS[profile.operator].name, "mk-seat-op"),
        small(menu, `${seat.id}-next`, "next", "mk.next", () => step(1), true));
      const colour = small(menu, `${seat.id}-kit`, "star", "room.colour", kit);
      const name = el("label", "mk-namechip");
      const input = el("input");
      input.id = `${seat.id}-name`; input.maxLength = 20; input.value = profile.name;
      input.setAttribute("aria-label", i.t("mk.name"));
      input.addEventListener("input", () => change({ ...profile, name: input.value }));
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
      name.append(input);
      menu.add({ id: `${seat.id}-name`, el: name, accept: () => input.focus() });
      box.append(ops, colour, name);
    } else box.append(val(seat.profile.name, "mk-seat-op"), val(OPERATORS[seat.profile.operator].name, "mk-sub"));
    if (seat.note) box.append(val(seat.note, "mk-status"));
    if (seat.remove) box.append(small(menu, `${seat.id}-remove`, "minus", "room.removePlayer", seat.remove));
    return box;
  }

  const screen = mkScreen("code-lobby", (root, menu) => {
    const head = bar(menu, i, "room.lobby", () => shell.back());
    if (host && !connectionError) {
      const start = goButton(menu, i, "room.startMatch", "bolt", () => {
        if (starting || session.transport.status !== "open") return;
        starting = true;
        screen.render?.();
        session.transport.send({ t: "start" });
      }, "start-match");
      start.el.setAttribute("aria-disabled", String(starting));
      start.el.classList.toggle("mk-off", starting);
      head.right.append(start.el);
    }

    // middle: the code to join with
    const middle = el("div", "mk-lobby-middle");
    const padCode = showPad ? session.split?.host.code ?? "" : "";
    const shown = showPad ? padCode : session.code;
    const invite = showPad ? (padCode ? padLink(joined.base, padCode, local) : "") : roomInvite(session.code, session.lan);
    const codeRow = el("div", "mk-code mk-lobby-code");
    const code = document.createElement("input");
    code.readOnly = true;
    code.value = shown || "····";
    code.setAttribute("aria-label", i.t("room.code"));
    codeRow.append(code);
    const qr = invite ? roomQrSvg(invite) : "";
    const inviteLink = document.createElement("a");
    if (invite) inviteLink.href = invite;
    inviteLink.target = "_blank";
    inviteLink.rel = "noopener";
    inviteLink.className = "mk-lobby-qr";
    inviteLink.setAttribute("aria-label", i.t("room.scanToJoin"));
    inviteLink.innerHTML = qr;
    if (!qr) inviteLink.textContent = i.t(showPad ? "room.connecting" : "room.scanToJoin");
    const copy = goButton(menu, i, copied ? "room.codeCopied" : "room.copyCode", "lock", () => {
      const select = () => { code.focus(); code.select(); };
      if (navigator.clipboard) void navigator.clipboard.writeText(shown).then(() => { copied = true; screen.render?.(); }, select);
      else select();
    }, "copy-code");
    const status = val(connectionError || i.t(host ? "room.canStart" : "room.waitHost"), "mk-status");
    status.setAttribute("role", "status");
    middle.append(codeRow);
    if (voiceControls?.available) {
      middle.append(goButton(menu, i, "room.voiceChat", "gear", () => voiceControls?.show(), "voice-chat").el);
    }
    middle.append(inviteLink, tl(i, showPad ? "room.scanController" : "room.scanToJoin", "mk-status"), copy.el, status);
    if (joined.warning) middle.append(val(joined.warning, "mk-status"));
    if (session.split?.host.failReason && showPad) middle.append(val(session.split.host.failReason, "mk-status"));
    if (remote.length) middle.append(tl(i, "room.joinedPlayers", "mk-status", { names: remote.join(", ") }));
    if (note) middle.append(val(note, "mk-status", "room.status"));
    // phone controllers for this screen (streamer protection, couchGuard.ts): Allow / Deny each request, and Lock
    const pads = session.split?.host;
    if (pads) {
      for (const r of pads.guard.requests) {
        const ask = el("div", "mk-seat mk-ask");
        ask.append(val(i.t("room.wantsJoin", { name: r.name }), "mk-seat-op"),
          small(menu, `allow-${r.id}`, "plus", "room.allow", () => { pads.allow(r.id); refresh(true); }),
          small(menu, `deny-${r.id}`, "minus", "room.deny", () => { pads.deny(r.id); refresh(true); }));
        middle.append(ask);
      }
      if (showPad || pads.guard.locked) {
        middle.append(small(menu, "room-lock", "lock", pads.guard.locked ? "room.unlock" : "room.lock", () => { pads.lock(!pads.guard.locked); refresh(true); }));
        if (pads.guard.locked) middle.append(tl(i, "room.lockedNote", "mk-status"));
      }
    }

    // around it: this screen's players, then the buttons that add one
    const cards = seats().map((seat) => card(menu, seat));
    const left = el("div", "mk-lobby-side"), right = el("div", "mk-lobby-side");
    cards.forEach((c, n) => (n % 2 ? right : left).append(c));
    if (cards.length < TV_SEATS) {
      const adds = el("div", "mk-seat mk-seat-add");
      adds.append(small(menu, "add-player", "plus", "room.addPlayer", addPlayer));
      // a controller phone needs a link to this screen, which an offline room has no way to offer
      if (!session.offline || local) {
        adds.append(small(menu, "add-phone", "mobile", showPad ? "room.showRoomCode" : "room.addPhone", () => {
          showPad = !showPad; copied = false;
          if (showPad) split();
          refresh(true);
        }));
      }
      (cards.length % 2 ? right : left).append(adds);
    }
    const layout = el("div", "mk-lobby");
    layout.append(left, middle, right);
    root.append(head.el, layout);
  }, {
    cancel: () => shell.back(),
    tick: () => voiceControls?.syncInput(true),
    enter: () => {
      if (!voiceControls && session.transport.voice && !session.watching) {
        voiceControls = new RoomVoiceControls(session.transport.voice, () => session.code,
          (slot) => session.latest?.profiles?.[slot]?.name ?? "Player " + (slot + 1), true);
        refresh(true);
      }
      timer = window.setInterval(() => {
        session.split?.update();
        if (session.transport.status === "closed" && !connectionError) connectionError = session.transport.failReason || i.t("room.failed");
        refresh();
      }, TICK_MS);
      session.subscribe((message) => {
        if (message.t !== "snap" || handedOff) return;
        if (message.match?.launching || message.match?.phase === "playing") {
          handedOff = true;
          // nobody was added: play as a normal single view
          if (session.split && !session.sharedOutput && !session.split.guests.length && !showPad) { session.split.close(); session.split = null; }
          if (session.split) session.transport.voice?.disable();
          queueMicrotask(play);
          return;
        }
        const here = new Set([session.slot, ...(session.split?.guests.map((g) => g.session?.slot ?? -1) ?? [])]);
        remote = message.present.flatMap((present, slot) => present && !here.has(slot) ? [message.profiles?.[slot]?.name ?? `Player ${slot + 1}`] : []);
        const nextHost = message.owner === session.slot;
        if (host !== nextHost) { host = nextHost; starting = false; }
        refresh();
      });
    },
    leave: () => {
      window.clearInterval(timer);
      voiceControls?.dispose();
      voiceControls = null;
      if (!handedOff) session.close();
    },
  });
  typingGuard(screen.root);
  return screen;
}

// ---------------------------------------------------------------------------
// End of roomLobby.ts
// ---------------------------------------------------------------------------
