// ---------------------------------------------------------------------------
// screens.ts
// Purpose : The front end's screens, built in code: boot, title (with the one-time telemetry question),
//           main menu, credits, loading, the gameplay HUD (play and juice demo), pause, quit and crash.
//           The settings screen lives in settingsScreen.ts.
// Usage   : shell.reset(screens.title(shell)) ; shell.push(screens.pause(shell)) ...
// Notes   : Browser only (DOM). Every string goes through tl() (tr) or val() (data), every panel is a
//           [data-box] for the pseudo-locale check. ui_cancel goes back one screen everywhere it can.
//           CREDITS.md at the project root (if present) is bundled and scrolls on the credits screen, without its
//           HTML comments (credits.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// Updated : 2026-11-11 with Claude (Opus 5.5, claude-opus-5-5): the loading screen starts the world through the
//           shell's GameHost, so web and web-3d share this file; pseudo-plant's label stays on one line, so the
//           pseudo check fails on it as it must (it wrapped and passed) (#175)
// Updated : 2026-11-13 with Claude (Opus 5.5, claude-opus-5-5): the HUD note: HTML follows ui_scale and text_scale through
//           the CSS, text the renderer draws uses core/hud.ts (#309)
// ---------------------------------------------------------------------------
import { canFullscreen } from "../game/fullscreen";
import * as iconMenus from "./iconMenus";
import { menuType } from "./menuType";
import { glyphName, glyphSet, promptBinding } from "../core/bindings";
import { roomQrSvg } from "../game/net/roomQr";
import type { Screen, Shell } from "./app";
import { creditsText } from "./credits";
import type { CouchMenu, GameKey } from "./host";
import { GAME_NAME, GAME_VERSION } from "./meta";
import { settingsScreen } from "./settingsScreen";
import { Menu, buttonItem, el, glyph, glyphText, tl, val } from "./ui";
import { LOADING_BAR, loadingShown } from "./loadingBar";
import { introWanted, PLATE_ART, titleIntroRun } from "./titleIntro/onTitle";

// ---- Tunables ----------------------------------------------------------------
const LOADING_ART = ["load_flames.webp", "title_burst.webp", "load_barrel.webp"]; // public/assets/ui/, shown in turn (ASSET_LOG A-0023)
let loadingTurn = 0; // the bar is visible at least this long (no flash of a loading screen)
const CREDITS_SPEED = 24; // pixels per second of auto-scroll (0 with reduce motion)
const HUD_ACTIONS = ["move_left", "move_right", "jump", "attack", "interact", "pause"];

const credits = import.meta.glob("/CREDITS.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function screenEl(id: string, cls = "dim"): HTMLElement {
  const s = el("section", ("screen " + cls).trim());
  s.dataset.screen = id;
  return s;
}

function panel(cls = ""): HTMLElement {
  const p = el("div", ("panel " + cls).trim());
  p.dataset.box = "";
  return p;
}

/** A screen whose content is rebuilt by build() (on language change too). */
function built(id: string, cls: string, build: (root: HTMLElement, menu: Menu) => void, extra: Partial<Screen> = {}): Screen {
  const root = screenEl(id, cls);
  const s: Screen = { id, root, ...extra };
  s.render = () => {
    root.replaceChildren();
    s.menu = new Menu();
    build(root, s.menu);
    s.menu.render();
  };
  s.render();
  return s;
}

export function boot(shell: Shell): Screen {
  return built("boot", "dim", (root) => {
    // metal art behind "Loading" too: the first screens never show the 3D backdrop's blue (playtest 2026-11-29)
    root.style.background = `#0e0c0a url(${PLATE_ART}) center / cover no-repeat`; // the bare metal: the intro brings the logo
    root.append(tl(shell.i18n, "boot.loading", "press muted", {}, "div"));
  });
}

/** intro: play the animated title card; settled: called once the finished card is up (at once without an intro). */
export function title(shell: Shell, opts: { intro?: boolean; settled?: () => void } = {}): Screen {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let showCard = () => {};
  const playIntro = !!opts.intro && introWanted(shell.drive, shell.settings.access.reduce_motion, reduced);
  const intro = titleIntroRun(playIntro, { visible: () => shell.topId === "title", done: () => { showCard(); opts.settled?.(); } });
  if (!playIntro) queueMicrotask(() => opts.settled?.());
  let welcome: HTMLAudioElement | undefined;
  let voiceStarted = false;
  let startingVoice = false;
  function greet(fromGesture = false): void {
    if (voiceStarted || startingVoice && !fromGesture || shell.drive || shell.volume("voice") <= 0) return;
    welcome ??= new Audio(new URL("assets/audio/vo/announcer_welcome.mp3", document.baseURI).href);
    welcome.volume = shell.volume("voice");
    startingVoice = true;
    void welcome.play().then(() => {
      if (voiceStarted) return;
      voiceStarted = true;
      shell.subtitles.say("announcer.welcome", { typewriter: false });
    }).catch(() => { /* no autoplay permission yet; the next gesture retries */ })
      .finally(() => { startingVoice = false; });
  }
  let go = () => {};
  let joining = false;
  const s = built("title", "", (root) => {
    // Yeetpowder: the logo art is the title screen, full bleed (the logo sits in the middle, so a crop at the edges
    // only loses riveted metal); the game's name is the screen's aria-label for screen readers.
    // Art: public/assets/ui/title_metal.webp (docs/ASSET_LOG.md A-0023, chosen by BAMF69 2026-11-27).
    const art = (url: string) => { root.style.background = `#0e0c0a url(${url}) center / cover no-repeat`; };
    art(intro.running ? PLATE_ART : "assets/ui/title_metal.webp");
    root.classList.add("yp-title");
    root.style.alignItems = "flex-end";
    const col = el("div", "");
    col.style.textAlign = "center";
    col.style.marginBottom = "12vh";
    col.style.position = "relative"; // above the intro's layer
    root.setAttribute("role", "img"); // the logo picture carries the name for screen readers
    root.setAttribute("aria-label", shell.i18n.t("game.title", { name: GAME_NAME }));
    const press = tl(shell.i18n, "title.press", "press blink", {}, "div");
    col.append(press);
    col.style.visibility = intro.running ? "hidden" : ""; // no prompt over the explosion
    showCard = () => { art("assets/ui/title_metal.webp"); col.style.visibility = ""; };
    intro.mount(root);
    root.append(col, tl(shell.i18n, "version", "corner", { v: GAME_VERSION }, "div"));
    // the first press or tap drops into the Quick Play match the warm start is watching (warmStart.ts); after that,
    // or with no warm start, the title opens the menu
    go = () => {
      if (shell.topId !== "title" || joining) return;
      greet(true);
      if (intro.skip()) return; // the first press only finishes the intro; the next one starts
      const warm = shell.warm;
      warm?.start(true);
      if (!warm?.canDropIn()) { warm?.cancel(); shell.replace(menu(shell)); return; }
      joining = true;
      warm.dropIn(() => { press.textContent = shell.i18n.t("title.joining"); press.classList.remove("blink"); },
        () => { joining = false; shell.replace(menu(shell)); });
    };
    root.addEventListener("click", () => go());
  }, {
    enter: () => greet(),
    leave: () => intro.stop(),
    onAnyPress: () => {
      go();
      return true;
    },
    // No first-run "help improve the game" prompt (BAMF69, 2026-11-29): undecided means nothing is recorded, and
    // the choice stays in Settings for anyone who wants to opt in.
  });
  return s;
}

export function consent(shell: Shell): Screen {
  const choose = (value: "yes" | "no" | "unset") => {
    shell.settings.telemetry.consent = value;
    if (value !== "unset") shell.saveSettings();
    shell.back();
  };
  return built("consent", "dim", (root, m) => {
    const p = panel("narrow");
    p.append(tl(shell.i18n, "consent.title", "heading", {}, "div"), tl(shell.i18n, "consent.body", "text", {}, "div"));
    const row = el("div", "row");
    m.horizontal = true; // a row of buttons: left/right move between them too
    for (const [key, value] of [["consent.yes", "yes"], ["consent.no", "no"], ["consent.later", "unset"]] as const) {
      row.append(m.add(buttonItem(shell.i18n, key, () => choose(value))).el);
    }
    p.append(row);
    root.append(p);
  }, { cancel: () => choose("unset") });
}

/**
 * The main menu: the icon-first home screen (iconMenus.ts, six choices). The old 15-button list and the
 * Arenas / opponents / bot-difficulty lists it led to were folded into Party, Solo and Couch (2026-11-26).
 */
export function menu(shell: Shell): Screen {
  return iconMenus.home(shell, (root) => {
    if (shell.drive === "pseudo-plant") {
      // a label far too small for its text, on one line: .label wraps anywhere, and a wrapped label fits (#175)
      const planted = tl(shell.i18n, "menu.settings", "label", {}, "div");
      planted.dataset.id = "plant.too_small"; // the name every engine's pseudo-plant drive reports
      planted.style.cssText = "width:2.5em;white-space:nowrap;overflow:hidden";
      root.append(planted);
    }
    root.append(tl(shell.i18n, "version", "corner", { v: GAME_VERSION }, "div"));
  });
}

export function creditsScreen(shell: Shell): Screen {
  let box: HTMLElement | null = null;
  return built("credits", "dim", (root, m) => {
    const p = panel();
    p.append(tl(shell.i18n, "credits.title", "heading", {}, "div"));
    box = el("div", "credits");
    const text = creditsText(Object.values(credits)[0]); // HTML comments out (#279)
    box.append(text ? val(text, "credits-body", "credits.body") : tl(shell.i18n, "credits.placeholder", "credits-body", {}, "div"));
    p.append(box, m.add(buttonItem(shell.i18n, "credits.back", () => shell.back())).el);
    root.append(p);
  }, {
    cancel: () => shell.back(),
    onAction: (a) => {
      if (!box || (a !== "ui_up" && a !== "ui_down")) return false;
      box.scrollTop += a === "ui_down" ? 40 : -40;
      return true;
    },
    tick: (dt) => {
      if (!box || shell.settings.access.reduce_motion) return;
      box.scrollTop += CREDITS_SPEED * dt;
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 1) box.scrollTop = 0;
    },
  });
}

/** Loading-screen tips: data/i18n loading.tip1..tip<count>; a new one every `every` s. */
const LOADING_TIPS = { count: 12, every: 4.5 };
/** The heading over the bar: data/i18n loading.fun1..fun<count>, a new one every `every` s (BAMF69, 2026-12-10). */
const LOADING_FUN = { count: 12, every: 1.6 };

export function loading(shell: Shell, key: GameKey): Screen {
  let fill: HTMLElement | null = null;
  let pct: HTMLElement | null = null;
  let t = 0;
  let loaded = 0;
  let shown = 0;
  let started = false;
  let created = false;
  // gameplay tips, a random one every LOADING_TIPS.every s, never the same twice in a row (BAMF69, 2026-11-29)
  let tip: HTMLElement | null = null;
  let tipT = 0, tipAt = -1;
  const nextTip = () => {
    let k = Math.floor(Math.random() * LOADING_TIPS.count);
    if (k === tipAt) k = (k + 1) % LOADING_TIPS.count;
    tipAt = k;
    if (tip) tip.textContent = shell.i18n.t(`loading.tip${k + 1}`);
  };
  let heading: HTMLElement | null = null;
  // starts anywhere in the list and walks it, so a short load still differs from the last one
  let funT = 0, funAt = Math.floor(Math.random() * LOADING_FUN.count);
  const nextFun = () => {
    funAt = (funAt + 1) % LOADING_FUN.count;
    if (heading) heading.textContent = `${shell.i18n.t(`loading.fun${funAt + 1}`)}…`;
  };
  const s = built("loading", "yp-loading", (root) => {
    // full-bleed art behind the bar, one of two pictures in turn (A-0023)
    root.style.backgroundImage = `url(assets/ui/${LOADING_ART[loadingTurn++ % LOADING_ART.length]})`;
    shell.voice("loading");
    root.dataset.type = menuType(shell.params); // Blast Zone lettering (menuType.ts)
    const p = panel("narrow");
    const bar = el("div", "bar");
    fill = el("div", "fill");
    bar.append(fill);
    pct = val(`${Math.round(LOADING_BAR.start * 100)} %`, "muted");
    fill.style.width = `${Math.round(LOADING_BAR.start * 100)}%`;
    heading = val("", "heading");
    nextFun();
    p.append(heading, bar, pct);
    const tipBox = el("div", "yp-tip");
    tipBox.append(tl(shell.i18n, "loading.tip_label", "yp-tiplabel", {}, "span"));
    tip = val("", "yp-tiptext");
    tipBox.append(tip);
    nextTip();
    root.append(p, tipBox); // the tip sits at the top of the screen, clear of the loading art (BAMF69, 2026-11-29)
  }, {
    enter: () => {
      const host = shell.host;
      if (!host || started) return;
      started = true;
      host.start(key, (v) => (loaded = v), () => {
        loaded = 1;
        created = true;
      });
    },
    tick: (dt) => {
      t += dt;
      tipT += dt;
      funT += dt;
      if (funT >= LOADING_FUN.every) { funT = 0; nextFun(); }
      if (tipT >= LOADING_TIPS.every) { tipT = 0; nextTip(); }
      shown = loadingShown(shown, loaded, t);
      if (fill) fill.style.width = `${Math.round(shown * 100)}%`;
      if (pct) pct.textContent = `${Math.round(shown * 100)} %`;
      if (created && shown >= 1) shell.enterGame(key);
    },
  });
  return s;
}

/**
 * The HUD over a running world: prompts with glyphs for the current device. It is HTML, so display.ui_scale and
 * access.text_scale reach it through the CSS (--ui-scale, --text-scale; the .hudbar rule). Text the renderer draws
 * (Phaser text, a Three.js label) does not get them that way: size it with hudFontPx(base, shell.settings) from
 * core/hud.ts and redo it in shell.onLook(...) (#309).
 */
export function gameplay(shell: Shell, key: GameKey): Screen {
  let lastSet = "";
  let lastPrompt = "";
  let route: HTMLElement | undefined;
  let lesson: HTMLButtonElement | undefined;
  let menuLocked = false;
  const lessonAction = () => shell.input.lastDevice.startsWith("pad") ? "ui_right" : "interact";
  const s = built(key === "juice" ? "juice" : "play", "hud", (root) => {
    const hud = el("div", "hudbar");
    const set = glyphSet(shell.settings.input.glyphs, shell.input.lastDevice);
    lastSet = set;
    for (const action of key === "juice" ? HUD_ACTIONS : ["pause"]) {
      const pr = el("span", "prompt");
      pr.append(glyph(shell.i18n, glyphName(set, promptBinding(shell.settings.input.bindings, action, set))), tl(shell.i18n, action === "pause" && shell.host?.onlineMenu?.() ? "tutorial.menu" : `action.${action}`, ""));
      hud.append(pr);
    }
    // a PC has no touch bar: this chip is its way into fullscreen during play (hidden on touch with the bar itself)
    if (key !== "juice" && canFullscreen()) {
      const fs = el("button", "hud-fs") as HTMLButtonElement;
      fs.type = "button";
      const label = () => shell.i18n.t(document.fullscreenElement ? "hud.fullscreen_exit" : "hud.fullscreen");
      fs.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 1h5v2H3v3H1zM10 1h5v5h-2V3h-3zM1 10h2v3h3v2H1zM13 10h2v5h-5v-2h3z"/></svg>`;
      fs.title = label();
      fs.setAttribute("aria-label", label());
      fs.addEventListener("click", (e) => { e.stopPropagation(); shell.toggleFullscreen(); });
      fs.addEventListener("pointerenter", () => { fs.title = label(); fs.setAttribute("aria-label", label()); }); // no document listener to leak per rerender
      hud.append(fs);
    }
    root.append(hud);
    if (shell.tutorial) {
      lastPrompt = shell.tutorial.prompt();
      const prompt = el("div", "visually-hidden");
      prompt.setAttribute("role", "status");
      prompt.textContent = lastPrompt;
      const menu = el("button", "tutorial-menu");
      menuLocked = !!document.pointerLockElement;
      menu.hidden = menuLocked;
      menu.textContent = shell.i18n.t("tutorial.menu");
      menu.addEventListener("click", () => shell.pauseGame());
      route = el("div", "tutorial-route");
      lesson = el("button", "tutorial-lesson") as HTMLButtonElement;
      lesson.type = "button";
      lesson.hidden = true;
      lesson.addEventListener("click", () => shell.tutorial?.offer()?.run());
      const guide = el("div", "tutorial-guide");
      guide.append(route, lesson);
      root.append(prompt, guide, menu);
    }
  }, {
    gameplay: true,
    onAction: (a) => {
      const offer = a === lessonAction() ? shell.tutorial?.offer() : null;
      if (offer) {
        offer.run();
        return true;
      }
      if (a !== "pause") return false;
      shell.pauseGame();
      return true;
    },
    tick: () => {
      if (route && shell.tutorial) {
        const text = shell.tutorial.route();
        if (route.textContent !== text) route.textContent = text;
        route.hidden = !text;
      }
      if (lesson) {
        const offer = shell.tutorial?.offer();
        lesson.hidden = !offer;
        if (offer) {
          const label = shell.i18n.t(offer.label);
          const pad = shell.input.lastDevice.startsWith("pad");
          const touch = !pad && document.body.classList.contains("yt-touch");
          const set = glyphSet(shell.settings.input.glyphs === "keyboard" && pad ? "auto" : shell.settings.input.glyphs, shell.input.lastDevice);
          const binding = promptBinding(shell.settings.input.bindings, lessonAction(), set);
          const input = glyphText(shell.i18n, glyphName(set, binding));
          const text = touch || !binding ? label : shell.i18n.t("tutorial.lesson_prompt", { label, input });
          if (lesson.textContent !== text) lesson.textContent = text;
        }
      }
      // prompts follow the last device used (keyboard <-> gamepad)
      if (glyphSet(shell.settings.input.glyphs, shell.input.lastDevice) !== lastSet
        || (shell.tutorial?.prompt() ?? "") !== lastPrompt
        || (shell.tutorial && !!document.pointerLockElement !== menuLocked)) shell.rerender();
    },
  });
  return s;
}

export function pause(shell: Shell): Screen {
  if (shell.tutorial) {
    const tutorial = shell.tutorial;
    return built("pause", "dim", (root, m) => {
      const p = panel("narrow");
      p.append(tl(shell.i18n, "mk.tutorial", "heading", {}, "div"));
      const prompt = el("div", "text");
      prompt.textContent = tutorial.prompt();
      p.append(prompt);
      const list = el("div", "list");
      for (const action of tutorial.actions()) list.append(m.add(buttonItem(shell.i18n, action.label, action.run)).el);
      list.append(m.add(buttonItem(shell.i18n, "pause.settings", () => shell.push(settingsScreen(shell)))).el);
      if (canFullscreen()) list.append(m.add(buttonItem(shell.i18n, "pause.fullscreen", () => shell.toggleFullscreen())).el);
      p.append(list);
      root.append(p);
    }, { cancel: () => shell.resumeGame() });
  }
  let couchStamp = "", ticks = 0;
  return built("pause", "dim", (root, m) => {
    const p = panel("narrow");
    const online = shell.host?.onlineMenu?.();
    const side = online?.room || online?.preferences ? el("aside", "online-match-side") : null;
    if (side) p.classList.add("online-match-menu");
    p.append(tl(shell.i18n, online ? "tutorial.menu" : "pause.title", "heading", {}, "div"));
    const list = el("div", "list");
    list.append(
      m.add(buttonItem(shell.i18n, "pause.resume", () => shell.resumeGame())).el,
      m.add(buttonItem(shell.i18n, "pause.settings", () => shell.push(settingsScreen(shell)))).el,
      ...(canFullscreen() ? [m.add(buttonItem(shell.i18n, "pause.fullscreen", () => shell.toggleFullscreen())).el] : []),
      m.add(buttonItem(shell.i18n, "pause.quit", () => shell.quitToMenu())).el,
    );
    if (online?.openVoiceChat) {
      list.append(m.add(buttonItem(shell.i18n, "room.voiceChat", online.openVoiceChat)).el);
    }
    if (online?.chat) {
      const chat = online.chat;
      list.append(m.add(buttonItem(shell.i18n, chat.on ? "room.chatOn" : "room.chatOff", () => { chat.toggle(); shell.rerender(); }, "chat-toggle")).el);
      for (const [index, who] of (chat.muted ?? []).entries()) {
        const item = m.add(buttonItem(shell.i18n, "room.unmute", () => { who.unmute(); shell.rerender(); }, `unmute-${index}`));
        item.el.textContent = `${shell.i18n.t("room.unmute")} · ${who.name}`;
        list.append(item.el);
      }
    }
    if (online?.addLocal) {
      list.append(m.add(buttonItem(shell.i18n, "room.addLocal", online.addLocal)).el);
    }
    if (online?.localQr) {
      const qr = online.localQr;
      list.append(m.add(buttonItem(shell.i18n, qr.shown ? "room.hideLocalQr" : "room.showLocalQr", () => { qr.toggle(); shell.resumeGame(); }, "local-qr")).el);
    }
    for (const [index, player] of (online?.localPlayers ?? []).entries()) {
      const remove = m.add(buttonItem(shell.i18n, "room.removeLocal", () => { player.remove(); if (shell.topId === "pause") shell.rerender(); }, `remove-local-${index}`));
      remove.el.textContent = `${shell.i18n.t("room.removeLocal")} · ${player.name}`;
      list.append(remove.el);
    }
    if (online?.couch) {
      const couch = online.couch, again = () => { if (shell.topId === "pause") shell.rerender(); };
      for (const r of couch.requests) {
        for (const [key, run] of [["room.allow", r.allow], ["room.deny", r.deny]] as const) {
          const item = m.add(buttonItem(shell.i18n, key, () => { run(); again(); }, `${key === "room.allow" ? "allow" : "deny"}-${r.id}`));
          item.el.textContent = `${shell.i18n.t(key)} · ${shell.i18n.t("room.wantsJoin", { name: r.name })}`;
          list.append(item.el);
        }
      }
      list.append(m.add(buttonItem(shell.i18n, couch.locked ? "room.unlock" : "room.lock", () => { couch.toggleLock(); again(); }, "room-lock")).el);
      for (const [index, phone] of (couch.phones ?? []).entries()) {
        const kick = m.add(buttonItem(shell.i18n, "room.kick", () => { phone.kick(); again(); }, `kick-${index}`));
        kick.el.textContent = `${shell.i18n.t("room.kick")} · ${phone.name}`;
        list.append(kick.el);
      }
    }
    if (shell.localSeatOptions || shell.enableLocalPlayers) {
      list.append(m.add(buttonItem(shell.i18n, "mk.manage_players", () => shell.manageLocalPlayers(), "mk.players")).el);
    }
    p.append(list);
    if (online?.room) {
      const invite = el("a", "online-match-invite");
      invite.href = online.invite;
      invite.target = "_blank";
      invite.rel = "noopener";
      invite.setAttribute("aria-label", `Join game · ${online.room}`);
      const qr = el("div");
      qr.innerHTML = roomQrSvg(online.invite);
      const code = el("strong");
      code.textContent = online.room;
      invite.append(qr, code);
      side?.append(invite);
    }
    if (online?.preferences) side?.append(online.preferences);
    if (side) p.append(side);
    root.append(p);
    couchStamp = stampOf(online?.couch);
  }, {
    cancel: () => shell.resumeGame(),
    // a phone asking to join while the menu is open shows up here (twice a second: onlineMenu builds DOM)
    tick: () => {
      if (++ticks % 30 || shell.topId !== "pause") return;
      if (stampOf(shell.host?.onlineMenu?.()?.couch) !== couchStamp) shell.rerender();
    },
  });
}

function stampOf(couch: CouchMenu | undefined): string {
  return couch ? JSON.stringify([couch.locked, couch.requests.map((r) => r.id), couch.phones?.map((p) => p.name)]) : "";
}

export function localPlayers(shell: Shell): Screen {
  const screen = built("local-players", "dim", (root, menu) => {
    const p = panel("narrow");
    const list = el("div", "list");
    for (const option of shell.localSeatOptions?.() ?? []) {
      const button = el("div", "", option.label);
      list.append(menu.add({ id: option.id, el: button, accept: () => { option.run(); screen.render?.(); } }).el);
    }
    list.append(menu.add(buttonItem(shell.i18n, "credits.back", () => shell.back())).el);
    p.append(tl(shell.i18n, "mk.manage_players", "heading"), list);
    root.append(p);
  }, { cancel: () => shell.back() });
  screen.tick = () => {
    const keys = (shell.localSeatOptions?.() ?? []).map((option) => option.id).join();
    if (keys !== previous) { previous = keys; screen.render?.(); }
  };
  let previous = "";
  return screen;
}

/** A page of wrapped lines that up and down scroll, with Back: "What now?" and the dialogue history (#167). */
function textPage(shell: Shell, id: string, titleKey: string, fill: (box: HTMLElement) => void, atEnd = false): Screen {
  let box: HTMLElement | null = null;
  return built(id, "dim", (root, m) => {
    const p = panel();
    p.append(tl(shell.i18n, titleKey, "heading", {}, "div"));
    box = el("div", "pagebox");
    fill(box);
    p.append(box, m.add(buttonItem(shell.i18n, "credits.back", () => shell.back())).el);
    root.append(p);
    if (atEnd) queueMicrotask(() => { if (box) box.scrollTop = box.scrollHeight; });
  }, {
    cancel: () => shell.back(),
    onAction: (a) => {
      if (!box || (a !== "ui_up" && a !== "ui_down")) return false;
      box.scrollTop += a === "ui_down" ? 40 : -40;
      return true;
    },
  });
}

/** "What now?" (#167, cognitive access): the goal, the last line said, and the controls for play. */
export function helpScreen(shell: Shell): Screen {
  return textPage(shell, "help", "help.title", (box) => {
    box.append(shell.objective ? tl(shell.i18n, "help.objective", "text", { text: shell.objective }, "div")
      : tl(shell.i18n, "help.no_objective", "text", {}, "div"));
    const last = shell.history[shell.history.length - 1];
    if (last) box.append(tl(shell.i18n, "help.last_line", "text", { name: last.name, text: last.text }, "div"));
    box.append(tl(shell.i18n, "help.controls", "text muted", {}, "div"));
    const set = glyphSet(shell.settings.input.glyphs, shell.input.lastDevice);
    for (const action of HUD_ACTIONS) {
      const key = glyphText(shell.i18n, glyphName(set, promptBinding(shell.settings.input.bindings, action, set)));
      box.append(val(`${shell.i18n.t(`action.${action}`)}: ${key}`, "text", `help.${action}`));
    }
  });
}

/** "Dialogue history" (#167, cognitive access): every line said so far, newest last, opened at the newest. */
export function historyScreen(shell: Shell): Screen {
  return textPage(shell, "history", "history.title", (box) => {
    if (!shell.history.length) box.append(tl(shell.i18n, "history.empty", "text", {}, "div"));
    for (const h of shell.history) box.append(tl(shell.i18n, "help.last_line", "text", { name: h.name, text: h.text }, "div"));
  }, true);
}

export function quit(shell: Shell): Screen {
  return built("quit", "dim", (root, m) => {
    const p = panel("narrow");
    p.append(tl(shell.i18n, "quit.title", "heading", {}, "div"), tl(shell.i18n, "quit.body", "text", {}, "div"));
    p.append(m.add(buttonItem(shell.i18n, "quit.again", () => shell.reset(title(shell)))).el);
    root.append(p);
  });
}

/** The crash screen; `detail` (crashSummary) is shown as is, selectable, so a phone player can screenshot or copy it. */
export function crashed(shell: Shell, file: string, detail = ""): Screen {
  return built("crash", "dim", (root) => {
    const p = panel("narrow");
    p.append(tl(shell.i18n, "crash.title", "heading", {}, "div"), tl(shell.i18n, "crash.body", "text", { file }, "div"));
    if (detail) {
      const pre = el("pre", "crash-detail");
      pre.textContent = detail; // text, never HTML: an error message can hold anything
      p.append(pre);
    }
    root.append(p);
  });
}

export { iconMenus };
