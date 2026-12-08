// ---------------------------------------------------------------------------
// iconMenus.ts
// Purpose : The icon-first front end (approved mockup docs/mockups/menu-redesign.html, BAMF69 2026-11-26): the
//           six-choice home screen and its submenus. Home: PLAY · Party · Solo · Couch · Settings · Operator.
//           Party: Make · Join · Watch. Solo: Bots · Duel · Fight Back · Sandbox. Couch: 2 · 3 · 4 players · TV · Join
//           (phones join a TV by QR code, ADR 0010).
//           Settings: Sound · Controls · Display · Access · Language · Credits. No screen offers more than six.
// Usage   : shell.reset(iconMenus.home(shell))   (screens.menu() forwards here)
// Notes   : Browser only (DOM). Built from menuKit.ts; every word goes through tl(). Room rules live in
//           src/net/roomSetup.ts (tested); starting a room is launch.ts (the old form's start logic, unchanged).
//           Every control has a stable data-item id for the browser helpers (tools/test_*_browser.mjs).
//           Text inputs stop key events bubbling (the shell reads keys globally), except Escape.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-26
// ---------------------------------------------------------------------------
import type { Screen, Shell } from "./app";
import { roomInvite, roomPreferences } from "../game/net/roomPresentation";
import { GAME_NAME } from "./meta";
import { icon, mapScene } from "./icons";
import { GridMenu, sr, bar, chip, goButton, group, pick, pictureTile, stepper, tile, toggle } from "./menuKit";
import { el, tl, val } from "./ui";
import { castToTv, enterParty, launchRoom, type RoomKind } from "./launch";
import { localParty, type PartySession } from "../game/net/partySession";
import { canCast } from "../game/net/tvCast";
import { scanQr } from "./qrScan";
import { roomQrSvg } from "../game/net/roomQr";
import LAN_HOSTS from "virtual:lan-hosts";
import { roomOptions, type RoomOptions } from "../net/roomOptions";
import { joinBase, padLink, tvOptions } from "../net/tvCouch";
import { settingsScreen } from "./settingsScreen";
import { TABS } from "./settingsScreen";
import { creditsScreen, title } from "./screens";
import { DEFAULT_DRAFT, GOAL, MAP_FAMILIES, MODES, familyAllowed, levelFor, publicAllowed, settle, draftOptions, type Draft, type BotSkillPick } from "../net/roomSetup";
import { baseOf, OPERATORS, playerProfile, type OperatorId, kitOf, withKit } from "../net/profile";
import { localProfile, saveProfile } from "../game/playerProfile";
import { DISPLAY_CHOICES, DISPLAY_LABEL, INPUT_CHOICES, INPUT_LABEL, seatDisplay, seatInput, type SeatInput } from "../net/roomSeats";
import { cleanCode } from "../net/protocol";
import { kitChoices, OPERATOR_IDS, livePortrait, operatorGroup } from "./portrait";
import { menuType } from "./menuType";
import { operatorIcon } from "./operatorIcons";

type Build = (root: HTMLElement, m: GridMenu, s: Screen) => void;

/** The lettering style for every icon screen (read once from the page's address). */
function shellParams(): string { return menuType(new URLSearchParams(location.search)); }

/**
 * Blast Zone decoration behind the tiles: a few pink starbursts and bullet holes, placed per screen so screens differ
 * but never move between visits. aria-hidden and click-through; only the corners and gaps show between tiles.
 */
function blastFx(id: string): HTMLElement {
  const fx = el("div", "mk-fx");
  fx.setAttribute("aria-hidden", "true");
  let seed = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const place = (name: string, cls: string, x: number, y: number) => {
    const e = icon(name, `mk-icon ${cls}`);
    e.style.left = `${x}%`; e.style.top = `${y}%`;
    e.style.transform = `translate(-50%, -50%) rotate(${Math.round(rnd() * 360)}deg)`;
    fx.append(e);
  };
  place("blast", "mk-blast mk-blast-big", -2 + rnd() * 6, 55 + rnd() * 30);
  place("blast", "mk-blast", 88 + rnd() * 12, -4 + rnd() * 10);
  place("blast", "mk-blast mk-blast-small", 84 + rnd() * 14, 78 + rnd() * 20);
  for (let k = 0; k < 4; k++) place("hole", "mk-hole", 8 + rnd() * 84, 10 + rnd() * 80);
  return fx;
}

/** url(...) for a file in public/assets/ui/, absolute against the page (itch.io and Pages subfolders included). */
function uiArt(file: string): string { return `url("${new URL(`assets/ui/${file}`, document.baseURI).href}")`; }

/** A full-window icon screen; render() rebuilds it and puts focus back on the same control. */
function mkScreen(id: string, build: Build, extra: Partial<Screen> = {}): Screen {
  const root = el("section", "screen mk");
  root.dataset.screen = id;
  // Blast Zone (BAMF69, 2026-11-28): the hot pink burst behind every screen (ASSET_LOG A-0023), darkened by the CSS.
  // Set from code because Vite rewrites url() inside the stylesheet, and as absolute URLs because a url() in a custom
  // property resolves against the stylesheet that uses it (dist/assets/), not the page: uiArt() keeps subfolders working.
  root.style.setProperty("--mk-art", uiArt("title_burst.webp"));
  root.style.setProperty("--mk-hero-art", uiArt("play_tile.webp")); // the PLAY tile's flames (a crop of load_flames)
  root.dataset.type = shellParams(); // the lettering: worn-edge stencil unless ?menu-type= asks otherwise (menuType.ts)
  const s: Screen = { id, root, ...extra };
  s.render = () => {
    const keep = s.menu?.focused?.id;
    root.replaceChildren();
    const m = new GridMenu();
    s.menu = m;
    build(root, m, s);
    root.prepend(blastFx(id));
    if (!(keep && m.focusId(keep))) m.focusFirst();
  };
  s.render();
  return s;
}

/** Keeps typing in a text field from reaching the shell's global key handling (Escape still goes back). */
function typingGuard(root: HTMLElement): void {
  root.addEventListener("keydown", (e) => { if (e.key !== "Escape" && (e.target as HTMLElement).matches("input")) e.stopPropagation(); });
}

// ---- operators: OPERATOR_IDS and livePortrait live in portrait.ts (the respawn screen uses them too) ----------
type Preview = { select(id: OperatorId): void; dispose(): void };

// ---- home -------------------------------------------------------------------------------------------------
/** extras(root) runs after every redraw (the version corner, the pseudo-plant label): a redraw clears the root. */
export function home(shell: Shell, extras: (root: HTMLElement) => void = () => {}): Screen {
  const i = shell.i18n;
  let portrait: ReturnType<typeof livePortrait> | undefined;
  const s = mkScreen("menu", (root, m) => {
    portrait?.get()?.dispose();
    const logo = el("div", "mk-logo");
    logo.append(tl(i, "game.title", "mk-name", { name: GAME_NAME }), tl(i, "menu.tagline", "mk-tag"));
    const grid = el("div", "mk-grid mk-home");
    const play = tile(m, i, { id: "play", icon: "bolt", label: "mk.play", sub: "mk.play_sub", hero: true,
      accept: () => { shell.voice("menu_play"); shell.push(quickScreen(shell)); } });
    const make = tile(m, i, { id: "make", label: "mk.start_lobby", accept: () => shell.push(makeLobby(shell)) });
    const devices = el("div", "mk-lobby-devices");
    devices.append(icon("computer"), icon("pad"), icon("mobile"));
    make.el.prepend(devices);
    grid.append(
      play.el,
      make.el,
      tile(m, i, { id: "join", icon: "door", label: "mk.join", accept: () => shell.push(joinScreen(shell, false, false, "")) }).el,
      tile(m, i, { id: "settings", icon: "gear", label: "mk.settings", accept: () => shell.push(settingsHub(shell)) }).el,
    );
    // the operator tile shows who you are now: the operator's icon, its name, your name
    const profile = localProfile();
    const op = tile(m, i, { id: "operator", label: "mk.operator", accept: () => shell.push(operatorScreen(shell)) });
    sr(op.el.querySelector<HTMLElement>(".mk-word")!).classList.add("mk-hidden-label");
    const pic = el("div", "mk-portrait");
    op.el.prepend(pic);
    op.el.append(val(OPERATORS[profile.operator].name, "mk-opname", "operator.name"), val(profile.name, "mk-sub", "player.name"));
    grid.append(op.el);
    pic.append(operatorIcon(profile.operator, "op-icon mk-opicon"));
    portrait = livePortrait(pic, profile.operator, shell.params.has("noart"), () => shell.top === s && pic.isConnected, true);
    root.append(logo, grid);
    extras(root);
  }, {
    cancel: () => shell.reset(title(shell)),
    enter: () => { s.render?.(); }, // back from the operator screen: show the new pick
    leave: () => portrait?.get()?.dispose(),
  });
  return s;
}

// ---- hubs -------------------------------------------------------------------------------------------------
function hub(shell: Shell, id: string, heading: string, cols: string, tiles: Parameters<typeof tile>[2][]): Screen {
  return mkScreen(id, (root, m) => {
    const head = bar(m, shell.i18n, heading, () => shell.back());
    const grid = el("div", `mk-grid ${cols}`);
    for (const t of tiles) grid.append(tile(m, shell.i18n, t).el);
    root.append(head.el, grid);
  }, { cancel: () => shell.back() });
}

export function makeLobby(shell: Shell): Screen {
  return hub(shell, "make", "mk.make", "mk-cols-3 mk-rows-2", [
    { id: "online", icon: "globe", label: "mk.online_room", accept: () => shell.push(roomSetup(shell, "create")) },
    { id: "lan", icon: "screen", label: "mk.lan_room", accept: () => shell.push(roomSetup(shell, "create", 2, undefined, undefined, true)) },
    { id: "couch", icon: "couch", label: "mk.same_device", accept: () => shell.push(couchHub(shell)) },
    { id: "sandbox", icon: "cube", label: "mk.sandbox", accept: () => shell.push(practiceSetup(shell, "sandbox")) },
    { id: "tutorial", icon: "target", label: "mk.tutorial", accept: () => shell.push(practiceSetup(shell, "tutorial")) },
    { id: "solo", icon: "bot", label: "mk.practice_modes", accept: () => shell.push(soloHub(shell)) },
  ]);
}

function choice<T extends string>(m: GridMenu, id: string, label: string, values: readonly T[],
  labels: Record<T, string>, current: T, change: (value: T) => void): HTMLElement {
  const wrap = el("label", "mk-room-choice");
  const select = el("select");
  select.setAttribute("aria-label", label);
  for (const value of values) {
    const option = el("option", "", labels[value]);
    option.value = value; select.append(option);
  }
  select.value = current;
  select.addEventListener("change", () => change(select.value as T));
  const move = (by: number) => {
    select.selectedIndex = (select.selectedIndex + by + values.length) % values.length;
    change(select.value as T);
  };
  wrap.append(el("span", "", label), select);
  return m.add({ id, el: wrap, accept: () => select.focus(), left: () => move(-1), right: () => move(1) }).el;
}

const CONNECTIONS = ["couch", "lan", "online"] as const;
const CONNECTION_LABEL = { couch: "Same device", lan: "Local network", online: "Online" };
const START_INPUTS = INPUT_CHOICES;

function practiceSetup(shell: Shell, practice: "sandbox" | "tutorial"): Screen {
  const i = shell.i18n, controller = new AbortController();
  let connection: (typeof CONNECTIONS)[number] = "couch";
  let players = 1, invincible = practice === "tutorial", sharedOutput = false;
  let input: SeatInput = "auto";
  let busy = false, handedOff = false, status = "";
  const go = async () => {
    if (busy) return;
    busy = true; status = i.t("room.connecting"); screen.render?.();
    const local = connection === "couch", lan = connection === "lan";
    const options = roomOptions({ practice, invincible, capacity: local ? Math.max(players, 2) : 8 });
    const result = await launchRoom(shell, local ? players === 1 ? "solo" : "couch" : "create",
      { t: "create", options, display: sharedOutput ? "both" : "device" }, controller.signal,
      local && players > 1 ? { players, keyboard: input !== "gamepad" } : undefined, { lan, input, sharedOutput });
    if (result.ok) handedOff = true;
    else { busy = false; status = result.reason; screen.render?.(); }
  };
  const screen = mkScreen(`setup-${practice}`, (root, m, s) => {
    const head = bar(m, i, practice === "sandbox" ? "mk.sandbox" : "mk.tutorial", () => shell.back());
    const list = el("div", "mk-group");
    list.append(choice(m, "connection", "Connection", CONNECTIONS, CONNECTION_LABEL, connection, (v) => { connection = v; s.render?.(); }));
    list.append(choice(m, "input", "Controls", START_INPUTS, INPUT_LABEL, input, (v) => { input = v; }));
    if (connection === "couch") list.append(stepper(m, i, { id: "players", label: "mk.players", values: [1, 2, 3, 4], value: players,
      onChange: (count) => { players = count; } }).el);
    else {
      const shared = chip(m, i, "host-screen", "screen", "mk.host_screen");
      toggle(shared, sharedOutput, (on) => { sharedOutput = on; });
      list.append(shared.el);
    }
    if (practice === "sandbox") {
      const immune = chip(m, i, "invincibility", "lock", "mk.invincibility");
      toggle(immune, invincible, (on) => { invincible = on; });
      list.append(immune.el);
    }
    list.append(goButton(m, i, "mk.make", "plus", () => void go()).el);
    if (status) list.append(val(status, "mk-status", "room.status"));
    root.append(head.el, list);
  }, { cancel: () => shell.back(), leave: () => { if (!handedOff) controller.abort(); } });
  return screen;
}

export function soloHub(shell: Shell): Screen {
  const start = (option: string) => () => { shell.worldOption = option; shell.startGame("main"); };
  const tiles: Parameters<typeof tile>[2][] = [
    { id: "tutorial", icon: "star", label: "mk.tutorial", sub: "mk.tutorial_sub", accept: () => shell.startGame("tutorial") },
    { id: "bots", icon: "bot", label: "mk.bots", sub: "mk.bots_sub", accept: () => shell.push(roomSetup(shell, "solo")) },
    { id: "duel", icon: "vs", label: "mk.duel", sub: "mk.duel_sub", accept: () => shell.push(duelSetup(shell)) },
    { id: "fight", icon: "target", label: "mk.fight", sub: "mk.fight_sub", accept: start("") },
    { id: "sandbox", icon: "cube", label: "mk.sandbox", sub: "mk.sandbox_sub", accept: start("sandbox") },
  ];
  if (shell.debugBuild) tiles.push({ id: "juice", icon: "star", label: "mk.juice", accept: () => shell.startGame("juice") });
  return hub(shell, "solo", "mk.solo", tiles.length > 4 ? "mk-cols-3 mk-rows-2" : "mk-cols-4", tiles);
}

export function couchHub(shell: Shell): Screen {
  return mkScreen("couch", (root, m) => {
    const head = bar(m, shell.i18n, "mk.couch", () => shell.back());
    const grid = el("div", "mk-grid mk-cols-3");
    const split = tile(m, shell.i18n, { id: "couch-split", label: "mk.split", sub: "mk.split_sub",
      accept: () => shell.push(roomSetup(shell, "couch", 4)) }).el;
    const devices = el("div", "mk-split-devices");
    devices.append(icon("mouse"), icon("keyboard"), icon("pad"), icon("tablet"));
    split.prepend(devices);
    grid.append(split);
    // TV (ADR 0010): this screen, a cast TV or a TV browser hosts; phones scan in and the screen splits as they join
    grid.append(tile(m, shell.i18n, { id: "couch-tv", icon: "screen", label: "mk.tv", sub: "mk.tv_sub", accept: () => shell.push(roomSetup(shell, "tv")) }).el);
    // join a TV from inside the app: type its code or scan its QR code with the camera
    grid.append(tile(m, shell.i18n, { id: "couch-join", icon: "camera", label: "mk.join", sub: "mk.join_tv_sub", accept: () => shell.push(joinScreen(shell, false, true)) }).el);
    root.append(head.el, grid);
  }, { cancel: () => shell.back() });
}

/** A finger is the main pointer: this device is a phone or tablet, so it should be a controller, not the TV. */
const isPhone = (): boolean => !!window.matchMedia?.("(pointer: coarse)").matches;

/**
 * A phone that cannot cast (or whose cast failed): how to get the game on the TV, pseudocode:
 *   open the short link on the TV's browser (or a laptop on HDMI) -> scan the TV's code with this phone
 *   or: "This screen is the TV" (mirror this phone's screen with the system's Cast / AirPlay)
 */
export function tvConnect(shell: Shell, options: Partial<RoomOptions>, reason = ""): Screen {
  const i = shell.i18n;
  const controller = new AbortController();
  return mkScreen("tv-connect", (root, m) => {
    const head = bar(m, i, "mk.tv", () => shell.back());
    const body = el("div", "mk-group");
    body.style.cssText = "flex:1;justify-content:center;align-items:center;gap:1em;text-align:center";
    const link = el("div", "mk-bignum");
    link.textContent = `${location.host}${location.pathname.replace(/\/$/, "")}/?tv`;
    link.style.cssText = "font-size:clamp(22px,6vw,52px);word-break:break-all";
    body.append(tl(i, "mk.tv_open", "mk-status", {}, "div"), link, tl(i, "mk.tv_scan", "mk-status", {}, "div"));
    const here = goButton(m, i, "mk.tv_here", "screen", () => void launchRoom(shell, "tv", { t: "create", options }, controller.signal));
    body.append(here.el);
    if (reason) body.append(val(reason, "mk-status", "room.status"));
    root.append(head.el, body);
  }, { cancel: () => shell.back(), leave: () => controller.abort() });
}

export function settingsHub(shell: Shell): Screen {
  const tab = (name: (typeof TABS)[number]) => () => { shell.settingsTab = TABS.indexOf(name); shell.push(settingsScreen(shell)); };
  return hub(shell, "settings-hub", "mk.settings", "mk-cols-3 mk-rows-2", [
    { id: "sound", icon: "sound", label: "mk.sound", accept: tab("audio") },
    { id: "controls", icon: "pad", label: "mk.controls", accept: tab("controls") },
    { id: "display", icon: "screen", label: "mk.display", accept: tab("display") },
    { id: "access", icon: "access", label: "mk.access", accept: tab("access") },
    { id: "language", icon: "globe", label: "mk.language", accept: tab("language") },
    { id: "credits", icon: "info", label: "mk.credits", accept: () => shell.push(creditsScreen(shell)) },
  ]);
}

/** Offline duel against one bot: just how hard. */
export function duelSetup(shell: Shell): Screen {
  return hub(shell, "duel-bot", "mk.duel", "mk-cols-3", (["easy", "medium", "hard"] as const).map((skill) => ({
    id: `skill-${skill}`, icon: "bot", label: `mk.skill.${skill}`,
    accept: () => { shell.worldOption = `duel-bot-${skill}`; shell.startGame("main"); },
  })));
}

// ---- room setup (Make a room, Bots, Couch) ------------------------------------------------------------------
type SetupKind = "create" | "solo" | "couch" | "tv";

/**
 * `onGo`: instead of starting a room, hand the finished options to this (the TV captain's phone menu: PadWorld
 * sends them to the TV, which switches map and rules without dropping anyone, ADR 0010).
 */
export function roomSetup(shell: Shell, kind: SetupKind, couchPlayers = 2, onGo?: (options: RoomOptions) => void, start?: RoomOptions, lan = false): Screen {
  const i = shell.i18n;
  let draft: Draft = kind === "solo" ? { ...DEFAULT_DRAFT, family: "coliseum", capacity: 6, botSkill: "mixed" }
    : kind === "couch" || kind === "tv" ? { ...DEFAULT_DRAFT, family: "coliseum", botFill: kind === "couch" ? DEFAULT_DRAFT.botFill : false } : { ...DEFAULT_DRAFT };
  let keyboard = true, sharedOutput = false;
  let input: SeatInput = "auto";
  let status = "";
  // couch and TV: how many bots (TV: 0-7 next to up to 4 phones; couch: fills seats up to 8), and the map size
  // (only a 2-player couch game without bots can use the small duel maps: they have two spawns)
  let bots = kind === "couch" ? 8 - couchPlayers : 0;
  let large = false;
  if (start) {
    const family = MAP_FAMILIES.find((f) => start.level === f || start.level === `${f}-party`) ?? draft.family;
    draft = settle({ ...draft, family, mode: start.mode, scoreLimit: start.scoreLimit, lives: start.lives, minutes: start.minutes,
      botSkill: start.botSkill ?? "mixed" });
    bots = start.botCount ?? 0;
  }
  const controller = new AbortController();
  let busy = false, handedOff = false;
  const titleKey = kind === "create" ? lan ? "mk.lan_room" : "mk.make_room" : kind === "solo" ? "mk.bots" : kind === "tv" ? "mk.tv" : "mk.couch";

  const go = async () => {
    if (busy) return;
    busy = true; status = i.t("room.connecting"); s.render?.();
    let options = draftOptions(draft);
    if (lan) options = roomOptions({ ...options, visibility: "private" });
    if (kind === "tv") options = tvOptions({ ...options, botCount: bots });
    if (kind === "couch" && large) options = roomOptions({ ...options, level: levelFor(draft.family, 8) });
    if (onGo) { handedOff = true; onGo(options); return; }
    if (kind === "tv" && isPhone()) {
      // a phone is a controller: cast the TV page where the browser can, else explain how to open it on the TV
      const cast = canCast() ? await castToTv(shell, options, controller.signal) : { ok: false as const, reason: "" };
      if (cast.ok) { handedOff = true; return; }
      busy = false; status = ""; s.render?.();
      if (!controller.signal.aborted) shell.push(tvConnect(shell, options, cast.reason));
      return;
    }
    const result = await launchRoom(shell, kind as RoomKind, { t: "create", options, display: sharedOutput ? "both" : "device" }, controller.signal,
      kind === "couch" ? { players: couchPlayers, keyboard } : undefined, { lan, input, sharedOutput });
    if (result.ok) { handedOff = true; return; }
    busy = false; status = result.reason; s.render?.();
  };
  const change = (next: Partial<Draft>) => { draft = settle({ ...draft, ...next }); s.render?.(); };

  const s = mkScreen(`setup-${kind}`, (root, m) => {
    const head = bar(m, i, titleKey, () => shell.back());
    const goItem = goButton(m, i, "mk.go", "bolt", () => void go());
    goItem.el.classList.toggle("mk-off", busy);
    head.right.append(goItem.el);

    const layout = el("div", "mk-setup");
    // left: the map pictures
    const maps = group(i, "mk.map");
    const mapGrid = el("div", "mk-maps");
    const mapItems = MAP_FAMILIES.map((f) => {
      const it = pictureTile(m, i, `map-${f}`, mapScene(f), `mk.map.${f}`, () => {});
      it.el.classList.toggle("mk-off", !familyAllowed(f, draft.mode));
      mapGrid.append(it.el);
      return it;
    });
    pick(mapItems, MAP_FAMILIES.indexOf(draft.family), (k) => { if (MAP_FAMILIES[k] !== draft.family) change({ family: MAP_FAMILIES[k] }); });
    maps.append(mapGrid);

    // right: mode, then the counts, then the switches
    const opts = group(i, "mk.mode");
    const modes = el("div", "mk-chips");
    const modeIcons = { kills: "skull", lives: "heart", timed: "clock", ringout: "ring" } as const;
    const modeItems = MODES.map((mode) => { const it = chip(m, i, `mode-${mode}`, modeIcons[mode], `mk.mode.${mode}`); modes.append(it.el); return it; });
    pick(modeItems, MODES.indexOf(draft.mode), (k) => { if (MODES[k] !== draft.mode) change({ mode: MODES[k] }); });
    opts.append(modes);

    if (kind === "create") {
      opts.append(stepper(m, i, { id: "players", label: "mk.players", values: [2, 3, 4, 5, 6, 7, 8], value: draft.capacity, people: true,
        onChange: (v) => change({ capacity: v }) }).el);
    } else if (kind === "couch" || kind === "tv") {
      const most = kind === "tv" ? 7 : 8 - couchPlayers;
      opts.append(stepper(m, i, { id: "bots", label: "mk.bots", values: Array.from({ length: most + 1 }, (_, k) => k), value: Math.min(bots, most), icon: "bot", people: true,
        onChange: (v) => { bots = v; s.render?.(); } }).el);
    } else if (kind === "solo") {
      opts.append(stepper(m, i, { id: "opponents", label: "mk.bots", values: [1, 2, 3, 4, 5, 6, 7], value: draft.capacity - 1, icon: "bot", people: true,
        onChange: (v) => change({ capacity: v + 1 }) }).el);
    }
    const goal = GOAL[draft.mode];
    opts.append(stepper(m, i, { id: "goal", label: "mk.goal", values: goal.values, value: draft[goal.key], icon: goal.icon,
      onChange: (v) => change({ [goal.key]: v }) }).el);

    const switches = el("div", "mk-chips");
    if (kind === "create") {
      opts.append(choice(m, "host-input", "Controls", START_INPUTS, INPUT_LABEL, input, (v) => { input = v; }));
      const shared = chip(m, i, "host-screen", "screen", "mk.host_screen");
      toggle(shared, sharedOutput, (on) => { sharedOutput = on; });
      switches.append(shared.el);
    }
    if (kind === "create" && !lan) {
      const vis = [chip(m, i, "vis-private", "lock", "mk.code"), chip(m, i, "vis-public", "globe", "mk.open")];
      vis[1].el.classList.toggle("mk-off", !publicAllowed(draft));
      pick(vis, draft.visibility === "public" ? 1 : 0, (k) => { const v = k ? "public" : "private"; if (v !== draft.visibility) change({ visibility: v }); });
      switches.append(vis[0].el, vis[1].el);
    }
    if (kind === "solo" || ((kind === "couch" || kind === "tv") && bots > 0)) {
      const skills: BotSkillPick[] = ["easy", "medium", "hard", "mixed"];
      const items = skills.map((k) => { const it = chip(m, i, `skill-${k}`, k === "mixed" ? "party" : "bot", `mk.skill.${k}`); switches.append(it.el); return it; });
      pick(items, skills.indexOf(draft.botSkill), (k) => { draft.botSkill = skills[k]; });
    } else if (kind === "create") {
      const fill = chip(m, i, "botfill", "bot", "mk.botfill");
      toggle(fill, draft.botFill, (on) => { if (on !== draft.botFill) change({ botFill: on }); });
      switches.append(fill.el);
    }
    if (kind === "couch" && couchPlayers === 2 && bots === 0 && draft.family !== "coliseum") {
      const size = [chip(m, i, "size-small", "person", "mk.small"), chip(m, i, "size-large", "party", "mk.large")];
      pick(size, large ? 1 : 0, (k) => { large = k === 1; });
      switches.append(size[0].el, size[1].el);
    }
    if (kind === "couch") {
      const input = [chip(m, i, "input-keyboard", "keyboard", "mk.keyboard"), chip(m, i, "input-pads", "pad", "mk.pads")];
      pick(input, keyboard ? 0 : 1, (k) => { keyboard = k === 0; });
      switches.append(input[0].el, input[1].el);
      // couch capacity: the players plus the bots
      draft.capacity = couchPlayers + bots; draft.botFill = bots > 0;
    }
    if (kind === "tv") draft.capacity = 8; // up to four phones plus the bots (tvOptions)
    opts.append(switches);
    if (status) opts.append(val(status, "mk-status", "room.status"));
    layout.append(maps, opts);
    root.append(head.el, layout);
  }, {
    cancel: () => shell.back(),
    leave: () => { if (!handedOff) controller.abort(); },
  });
  return s;
}

/** A controller-accessible alphabet for the same four-letter codes accepted by keyboard. */
export function openRoomCodeEntry(shell: Shell, initial: string, submit: (code: string) => void): void {
  const i = shell.i18n;
  let code = cleanCode(initial);
  const screen = mkScreen("room-code-entry", (root, menu) => {
    const head = bar(menu, i, "room.code", () => shell.back());
    const body = el("div", "mk-group mk-code-entry");
    const display = el("output");
    display.className = "mk-code-preview";
    display.setAttribute("aria-live", "polite");
    const keyboard = el("div", "mk-code-keys");
    const refresh = () => {
      display.textContent = code.padEnd(4, "·");
      join.el.setAttribute("aria-disabled", String(code.length !== 4));
      join.el.classList.toggle("mk-off", code.length !== 4);
    };
    for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      const key = el("button", "bz-btn");
      key.type = "button";
      key.textContent = letter;
      keyboard.append(menu.add({ id: letter, el: key, accept: () => {
        if (code.length < 4) code += letter;
        refresh();
        if (code.length === 4) menu.focusId("enter-code");
      } }).el);
    }
    const actions = el("div", "row");
    const erase = goButton(menu, i, "room.eraseCode", "back", () => { code = code.slice(0, -1); refresh(); }, "erase-code");
    const join = goButton(menu, i, "room.join", "door", () => {
      if (code.length !== 4) return;
      shell.back();
      submit(code);
    }, "enter-code");
    actions.append(erase.el, join.el);
    refresh();
    body.append(display, keyboard, actions);
    root.append(head.el, body);
  }, {
    enter: () => { screen.menu?.focusId(code.length === 4 ? "enter-code" : "A"); },
    cancel: () => shell.back(),
  });
  shell.push(screen);
}

// ---- join / watch -----------------------------------------------------------------------------------------
/**
 * `tv`: join a TV couch game as a controller (ADR 0010) by its code, or by scanning its QR code with the camera
 * (the iPhone home-screen app cannot be opened by the camera app's link, so it scans here).
 */
export function joinScreen(shell: Shell, spectate: boolean, tv = false, roomCode = shell.params.get("room") ?? "", initialLocal = tv): Screen {
  const i = shell.i18n;
  const controller = new AbortController();
  let busy = false, handedOff = false, status = "";
  let code = cleanCode(roomCode);
  let localSplit = initialLocal;
  let stopScan: (() => void) | undefined;
  const roles = ["play", "controller", "spectate"] as const;
  let role: (typeof roles)[number] = spectate ? "spectate" : shell.params.has("controller") ? "controller" : "play";
  let display = seatDisplay(shell.params.get("display"));
  let input = seatInput(shell.params.get("input"));
  let connection: "lan" | "online" = code.length === 4 && shell.params.has("lan") ? "lan" : "online";
  const sharedOutput = shell.params.has("shared");
  let focusCode = true;
  const go = async () => {
    if (busy) return;
    if (code.length !== 4) { status = i.t("room.codeRequired"); s.render?.(); return; }
    if (localSplit) {
      // a fresh page, not an in-page switch: iOS offers "Undo Typing" on every shake while the typed code is in its
      // undo history (2026-11-29), which covered the controls during shake moves. Same-origin: stays in the home-screen app.
      handedOff = true;
      location.assign(padLink(location.origin + location.pathname, code, shell.params.has("local-link")));
      return;
    }
    busy = true; status = i.t("room.connecting"); s.render?.();
    const watching = role === "spectate";
    const result = await launchRoom(shell, watching ? "spectate" : "join", { t: "join", code, spectate: watching,
      display: role === "controller" ? "shared" : display }, controller.signal, undefined,
      { lan: connection === "lan", input: role === "controller" ? "touch" : input, sharedOutput });
    if (result.ok) { handedOff = true; return; }
    busy = false; status = result.reason; s.render?.();
  };
  const s = mkScreen(tv ? "join-tv" : spectate ? "watch" : "join", (root, m) => {
    const head = bar(m, i, tv ? "mk.tv" : spectate ? "mk.watch" : "mk.join", () => shell.back());
    const body = el("div", "mk-join-body");
    const boxes = el("div", "mk-code");
    boxes.setAttribute("aria-label", i.t("mk.code_hint"));
    const inputs = [0, 1, 2, 3].map((k) => {
      const box = el("input");
      box.id = `code-${k}`; box.name = `code-${k}`; box.maxLength = 1; box.autocomplete = "off"; box.value = code[k] ?? "";
      box.setAttribute("aria-label", `${i.t("mk.code_hint")} ${k + 1}`);
      box.addEventListener("input", () => {
        const all = cleanCode(inputs.map((b) => b.value).join(""));
        code = all;
        inputs.forEach((b, n) => { b.value = all[n] ?? ""; });
        inputs[Math.min(all.length, 3)].focus();
        if (tv && all.length === 4) void go();
      });
      box.addEventListener("keydown", (e) => { if (e.key === "Backspace" && !box.value && k > 0) inputs[k - 1].focus(); if (e.key === "Enter") void go(); });
      boxes.append(box);
      return box;
    });
    const codeItem = m.add({ id: "code", el: boxes, accept: () => {
      if (shell.input.lastDevice.startsWith("pad_")) {
        openRoomCodeEntry(shell, code, (entered) => { code = entered; s.render?.(); });
      } else inputs[Math.min(code.length, 3)].focus();
    } });
    codeItem.el.classList.add("mk-codeitem");
    const goItem = goButton(m, i, sharedOutput ? "mk.host_screen" : role === "spectate" ? "mk.watch" : "mk.join",
      role === "spectate" ? "eye" : "door", () => void go());
    const actions = el("div", "mk-join-actions");
    body.append(boxes);
    if (!tv && !sharedOutput) {
      const choices = el("div", "mk-join-choices");
      const iconRow = <T extends string>(id: string, label: string, values: readonly T[], names: Record<T, string>,
        images: Record<T, string>, current: T, set: (v: T) => void) => {
        const row = el("div", "mk-join-icons");
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", label);
        for (const value of values) {
          const button = el("button", "mk-tile");
          button.type = "button";
          button.setAttribute("aria-pressed", String(value === current));
          button.title = names[value];
          button.append(icon(images[value]), el("span", "mk-join-label", names[value]));
          row.append(m.add({ id: `${id}-${value}`, el: button, accept: () => { set(value); s.render?.(); } }).el);
        }
        return row;
      };
      choices.append(iconRow("join-role", "Join as", roles, { play: "Player", controller: "Controller", spectate: "Spectate" },
        { play: "bolt", controller: "mobile", spectate: "eye" }, role, (v) => { role = v; }));
      choices.append(iconRow("join-connection", "Connection", ["online", "lan"], { online: "Online", lan: "LAN" },
        { online: "globe", lan: "screen" }, connection, (v) => { connection = v; }));
      if (role === "play") {
        const preferences = el("div", "mk-join-options");
        preferences.append(choice(m, "join-input", "Controls", START_INPUTS, INPUT_LABEL, input, (v) => { input = v; }));
        preferences.append(choice(m, "join-display", "Screen", DISPLAY_CHOICES, DISPLAY_LABEL, display, (v) => { display = v; }));
        choices.append(preferences);
      }
      body.append(choices);
    }
    actions.append(goItem.el);
    {
      stopScan?.();
      const scan = goButton(m, i, "mk.scan", "camera", () => {
        stopScan = scanQr((c, kind) => {
          code = c;
          localSplit = tv || kind === "local";
          if (kind === "lan" || kind === "online") connection = kind;
          void go();
        }, (why) => { status = why; s.render?.(); }, !tv);
      }, "scan");
      actions.append(scan.el);
    }
    body.append(actions);
    if (status) body.append(val(status, "mk-status", "room.status"));
    root.append(head.el, body);
    if (focusCode) queueMicrotask(() => {
      if (!busy && root.isConnected && !shell.input.lastDevice.startsWith("pad_")) inputs[Math.min(code.length, 3)].focus();
      focusCode = false;
    });
  }, {
    cancel: () => shell.back(),
    enter: () => { if (code.length === 4 && !shell.params.has("choose") && !initialLocal) void go(); },
    leave: () => { stopScan?.(); if (!handedOff) controller.abort(); },
  });
  typingGuard(s.root);
  return s;
}

/** The invite is a normal online join link, using the same LAN address selection as the couch QR. */
export function codeLobby(shell: Shell, session: PartySession, play: () => void): Screen {
  const i = shell.i18n;
  const { warning } = joinBase(location.href, LAN_HOSTS);
  const invite = roomInvite(session.code, session.lan);
  const qr = roomQrSvg(invite);
  let handedOff = false, copied = false, starting = false, timer = 0;
  let host = session.slot === (session.latest?.owner ?? 0);
  let names: string[] = [];
  let connectionError = "";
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

    const panel = el("div", "mk-group mk-lobby");
    const codeRow = el("div", "mk-code mk-lobby-code");
    const code = document.createElement("input");
    code.readOnly = true;
    code.value = session.code;
    code.setAttribute("aria-label", i.t("room.code"));
    codeRow.append(code);
    const copy = goButton(menu, i, copied ? "room.codeCopied" : "room.copyCode", "lock", () => {
      const select = () => { code.focus(); code.select(); };
      if (navigator.clipboard) void navigator.clipboard.writeText(session.code).then(() => {
        copied = true;
        screen.render?.();
      }, select);
      else select();
    }, "copy-code");

    const inviteLink = document.createElement("a");
    inviteLink.href = invite;
    inviteLink.target = "_blank";
    inviteLink.rel = "noopener";
    inviteLink.className = "mk-lobby-qr";
    inviteLink.setAttribute("aria-label", i.t("room.scanToJoin"));
    inviteLink.innerHTML = qr;
    if (!qr) inviteLink.textContent = i.t("room.scanToJoin");

    const status = val(connectionError || i.t(host ? "room.canStart" : "room.waitHost"), "mk-status");
    status.setAttribute("role", "status");
    panel.append(codeRow, inviteLink, tl(i, "room.scanToJoin", "mk-status"), copy.el, roomPreferences(session), status);
    if (warning) panel.append(val(warning, "mk-status"));
    if (names.length) panel.append(tl(i, "room.joinedPlayers", "mk-status", { names: names.join(", ") }));
    root.append(head.el, panel);
  }, {
    cancel: () => shell.back(),
    enter: () => {
      timer = window.setInterval(() => {
        if (session.transport.status !== "closed") return;
        window.clearInterval(timer);
        connectionError = session.transport.failReason || i.t("room.failed");
        screen.render?.();
      }, 250);
      session.subscribe((message) => {
        if (message.t !== "snap" || handedOff) return;
        if (message.match?.launching || message.match?.phase === "playing") {
          handedOff = true;
          queueMicrotask(play);
          return;
        }
        const nextHost = message.owner === session.slot;
        const nextNames = message.present.flatMap((present, slot) => present ? [message.profiles?.[slot]?.name ?? `Player ${slot + 1}`] : []);
        if (host === nextHost && names.join("\n") === nextNames.join("\n")) return;
        host = nextHost;
        names = nextNames;
        starting = false;
        screen.render?.();
      });
    },
    leave: () => {
      window.clearInterval(timer);
      if (!handedOff) session.close();
    },
  });
  typingGuard(screen.root);
  return screen;
}

// ---- PLAY: Quick Play ---------------------------------------------------------------------------------------
export function quickScreen(shell: Shell): Screen {
  const i = shell.i18n;
  const controller = new AbortController();
  let handedOff = false, status = i.t("room.connecting"), started = false, offerOffline = false;
  const s = mkScreen("quick", (root, m) => {
    const head = bar(m, i, "mk.find", () => shell.back());
    const body = el("div", "mk-group");
    body.style.cssText = "flex:1;justify-content:center;align-items:center;gap:1em";
    const seats = el("div", "mk-people mk-seats");
    for (let k = 0; k < 8; k++) seats.append(icon("person", "mk-person"));
    body.append(seats, tl(i, "mk.quick_status", "mk-status", {}, "div"), val(status, "mk-status", "room.status"));
    if (offerOffline) body.append(goButton(m, i, "room.playOffline", "bolt", () => {
      handedOff = true;
      enterParty(shell, localParty());
    }).el);
    root.append(head.el, body);
  }, {
    cancel: () => shell.back(),
    enter: () => {
      if (started) return; started = true;
      void launchRoom(shell, "quick", { t: "quick" }, controller.signal).then((r) => {
        if (r.ok) { handedOff = true; return; }
        if (!controller.signal.aborted) { offerOffline = true; status = i.t("room.quickOffline"); s.render?.(); }
      });
    },
    leave: () => { if (!handedOff) controller.abort(); },
  });
  return s;
}

// ---- operator -------------------------------------------------------------------------------------------------
/** Pick an operator (arrows) and type a name; both save as you change them. */
export function operatorScreen(shell: Shell): Screen {
  const i = shell.i18n;
  let profile = localProfile();
  let open = true;
  let portrait: { get(): Preview | undefined } | undefined;
  const save = () => saveProfile(profile);
  const s = mkScreen("player-profile", (root, m) => {
    const head = bar(m, i, "mk.operator", () => shell.back());
    const stage = el("div", "mk-opstage");
    const prev = m.add({ id: "op-prev", el: el("div", "mk-arrow"), accept: () => step(-1) });
    prev.el.append(icon("back"), sr(tl(i, "mk.prev", "mk-hidden-label")));
    const next = m.add({ id: "op-next", el: el("div", "mk-arrow"), accept: () => step(1) });
    next.el.append(icon("next"), sr(tl(i, "mk.next", "mk-hidden-label")));
    const center = el("div", "mk-opcenter");
    const pic = el("div", "mk-portrait mk-bigportrait");
    const name = val(OPERATORS[profile.operator].name, "mk-opname", "operator.name");
    // every operator as a small icon: tap one to pick it; the current one is ringed
    const dots = el("div", "mk-opstrip");
    const variants = el("div", "mk-opstrip");
    const drawDots = () => {
      dots.replaceChildren(...OPERATOR_IDS.map((id) => {
      const b = el("div", id === operatorGroup(profile.operator) ? "mk-opchoice on" : "mk-opchoice");
      b.dataset.op = id; b.setAttribute("role", "button");
      b.append(operatorIcon(id));
      b.addEventListener("click", () => selectOperator(withKit(id, kitOf(profile.operator))));
      return b;
      }));
      variants.replaceChildren(...kitChoices(profile.operator).map((id) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = id === profile.operator ? "mk-opchoice on" : "mk-opchoice";
        b.setAttribute("aria-label", OPERATORS[id].name); b.title = OPERATORS[id].name;
        b.append(operatorIcon(id)); b.addEventListener("click", () => selectOperator(id));
        return b;
      }));
    };
    drawDots();
    const chipEl = el("label", "mk-namechip");
    const input = el("input");
    input.id = "player-name"; input.name = "playerName"; input.maxLength = 20; input.value = profile.name; input.setAttribute("autocomplete", "nickname");
    input.setAttribute("aria-label", i.t("mk.name"));
    input.addEventListener("input", () => { profile = playerProfile({ ...profile, name: input.value }); save(); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
    chipEl.append(input, icon("pencil"));
    m.add({ id: "name", el: chipEl, accept: () => input.focus() });
    center.append(pic, name, dots, variants, chipEl);
    stage.append(prev.el, center, next.el);
    const selectOperator = (id: OperatorId) => {
      const was = baseOf(profile.operator);
      profile = { ...profile, operator: id }; save();
      name.textContent = OPERATORS[profile.operator].name; drawDots();
      portrait?.get()?.select(profile.operator);
      if (baseOf(profile.operator) !== was) shell.voice(`operator:${profile.operator}`);
    };
    const step = (d: number) => {
      const k = (OPERATOR_IDS.indexOf(operatorGroup(profile.operator)) + d + OPERATOR_IDS.length) % OPERATOR_IDS.length;
      selectOperator(withKit(OPERATOR_IDS[k], kitOf(profile.operator)));
    };
    // the d-pad's left/right on the portrait row changes the operator directly
    prev.left = next.left = () => step(-1); prev.right = next.right = () => step(1);
    portrait?.get()?.dispose();
    portrait = livePortrait(pic, profile.operator, shell.params.has("noart"), () => open);
    root.append(head.el, stage);
  }, {
    cancel: () => shell.back(),
    enter: () => { open = true; },
    leave: () => { open = false; portrait?.get()?.dispose(); portrait = undefined; },
  });
  typingGuard(s.root);
  return s;
}

// ---------------------------------------------------------------------------
// End of iconMenus.ts
// ---------------------------------------------------------------------------
