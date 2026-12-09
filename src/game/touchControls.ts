// ---------------------------------------------------------------------------
// touchControls.ts
// Purpose : On-screen controls for phones and tablets: a floating move stick on the left half, look by dragging on
//           the right half, and buttons for fire, aim (a toggle), jump, slash (hold for the hook / dash stance),
//           reload, heal, respawn and pause. The HUD's weapon chip, picker and strip are tap targets (YeetHud.setTouch).
// Usage   : if (TouchControls.wanted(params)) touch = new TouchControls(host, onFirstTouch)
//           each frame: const t = touch.take(); merge into the frame's input; touch.dispose() when leaving
// Notes   : Shown when the main pointer is coarse (a finger) or with ?touch (try it with a mouse on the PC).
//           Pointer events with capture, so each finger keeps its own control however it wanders; touch-action
//           none stops the page scrolling or zooming under the thumbs. Dragging from the Fire button also looks, so
//           the right thumb can hold the Gatling and steer at once. The maths is in src/core/yeet/touch.ts.
//           Slash latches (tablet duel, 2026-11-22: the dash slash needed Slash held and Fire tapped, two right-hand
//           fingers): once the hold move is on (katana stance, scythe hook; the world says so through holdMove), lifting
//           the finger keeps it held, so Fire dashes or YEETREAPs; tapping Slash again lets go (the ULTRASLASH).
//           Sits at z-index 6: over the HUD (5, which holds the scope's black mask), under the HUD's tap layer (7: the
//           weapon chip, picker and strip) and the shell's screens (10), so the pause menu covers it.
//           Look (2026-11-28, ADR 0009): FIRE is a bullet hole in torn steel (yeet/bulletHole.ts); the other action
//           buttons are plain metal discs in the original places; top chips are plain metal with icons; Heal sits
//           right of the HUD's health chip.
//           DEBUG: ?debug logs each control's press on the "touch" channel.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { Log } from "../core/log";
import { knobOffset, stickFrom } from "../core/yeet/touch";
import { TUNING } from "../core/yeet/tuning";
import type { ShakeDir } from "../core/yeet/shake";
import { Gyro } from "./gyro";
import { canFullscreen, toggleFullscreen } from "./fullscreen";
import { buildTouchPanel, loadTouchSettings, PANEL_CSS, type TouchSettings } from "./touchSettings";
import { bulletHoleUrl, type HoleTone } from "./yeet/bulletHole";

/** Small icons for the top chips (16x16, filled with the text colour). */
const ICON = {
  pause: "M3 2h4v12H3zM9 2h4v12H9z",
  respawn: "M8 2a6 6 0 1 1-5.6 3.9l1.9.7A4 4 0 1 0 8 4v2.5L4.5 3.2 8 0z",
  gear: "M7 0h2l.4 2.1 1.5.6 1.8-1.2 1.4 1.4-1.2 1.8.6 1.5L16 7v2l-2.1.4-.6 1.5 1.2 1.8-1.4 1.4-1.8-1.2-1.5.6L9 16H7l-.4-2.1-1.5-.6-1.8 1.2-1.4-1.4 1.2-1.8-.6-1.5L0 9V7l2.1-.4.6-1.5L1.5 3.3l1.4-1.4 1.8 1.2 1.5-.6zM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  fullscreen: "M1 1h5v2H3v3H1zM10 1h5v5h-2V3h-3zM1 10h2v3h3v2H1zM13 10h2v5h-5v-2h3z",
};
const iconSvg = (d: string): string => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;

/** Buttons drawn as bullet holes: only FIRE (BAMF69, 2026-11-28); its rim seed and lit colour. */
export const HOLES: Record<string, { seed: number; tone: HoleTone }> = {
  "yt-fire": { seed: 41, tone: "fire" },
};

export interface TouchFrame {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  /** Look drag since the last take, in mouse-equivalent px (lookScale and the player's Look speed applied). */
  dx: number;
  dy: number;
  /** Gyro turn since the last take (rad, + left / + up; gyro tuning and the player's Gyro speed applied). */
  gyroYaw: number;
  gyroPitch: number;
  firePressed: boolean;
  fireHeld: boolean;
  /** The Aim toggle is on. */
  aimHeld: boolean;
  jump: boolean;
  slash: boolean;
  slashHeld: boolean;
  reload: boolean;
  heal?: boolean;
  reset: boolean;
  pause: boolean;
  /** A shake of the device since the last take (Shake moves on), or null. */
  shake: ShakeDir | null;
}

/** Button size: the original layout's (about 56 px on a 375 px tall phone), capped on tablets. */
const B = "min(calc(15 * var(--play-vmin, 1vmin)), 96px)";
/** How far from the right edge the HUD's weapon strip ends, so it clears Jump (hud.ts uses it). */
export const TOUCH_STRIP_RIGHT = `calc(4vmin + ${B} * 1.9 + 6px)`;
/** The HUD's touch health chip width (it grows with text size); Heal sits right after it. */
export const TOUCH_HP_WIDTH = "calc(52px * var(--ui-scale, 1) * var(--text-scale, 1) + 98px * var(--ui-scale, 1))";

const CSS = `
.yt { position: fixed; inset: var(--play-top, 0px) auto auto var(--play-left, 0px); width: var(--play-width, 100%); height: var(--play-height, 100%); z-index: 6; touch-action: none; user-select: none; -webkit-user-select: none;
  -webkit-touch-callout: none; font-family: "Saira Stencil One", "Black Ops One", Impact, sans-serif; --b: ${B};
  --k: var(--ui-scale, 1); --cream: #e8dcc4; --pink: #ff2e88;
  --sl: env(safe-area-inset-left, 0px); --sr: env(safe-area-inset-right, 0px); --st: env(safe-area-inset-top, 0px); --sb: env(safe-area-inset-bottom, 0px); }
.yt-zone { position: absolute; top: 0; bottom: 0; }
.yt-left { left: 0; width: 50%; }
.yt-right { left: 50%; right: 0; }
.yt-stick { position: absolute; width: calc(${TUNING.touch.stickRadius * 2}px); height: calc(${TUNING.touch.stickRadius * 2}px);
  margin: -${TUNING.touch.stickRadius}px 0 0 -${TUNING.touch.stickRadius}px; border-radius: 50%; display: none;
  border: 2px solid rgba(232, 220, 196, 0.35); background: rgba(14, 14, 16, 0.25); pointer-events: none; }
.yt-knob { position: absolute; left: 50%; top: 50%; width: 46%; height: 46%; margin: -23% 0 0 -23%; border-radius: 50%;
  background: rgba(232, 220, 196, 0.5); }
.yt-stick.sprint .yt-knob { background: var(--pink); }
/* action buttons: plain metal discs with a thin cream ring, in the original layout's places and sizes (BAMF69,
   2026-11-28: the torn rims on every button were too much). Only FIRE is a bullet hole (bulletHole.ts). */
.yt-btn { position: absolute; display: flex; align-items: center; justify-content: center; border-radius: 50%;
  width: calc(var(--b) * 0.68); height: calc(var(--b) * 0.68); color: var(--cream); letter-spacing: .06em;
  font-size: calc(var(--b) * 0.15); text-shadow: 0 1px 0 #000;
  background: radial-gradient(circle at 50% 35%, rgba(62,64,70,.82), rgba(20,21,24,.82) 72%);
  box-shadow: inset 0 0 0 1.5px rgba(232,220,196,.5), 0 1px 0 rgba(0,0,0,.6); }
.yt-btn.down, .yt-btn.on { background: radial-gradient(circle at 50% 35%, #e8dcc4, #a9a08d 75%); color: #141416; text-shadow: none; }
.yt-fire { width: calc(var(--b) * 1.1); height: calc(var(--b) * 1.1); right: calc(4vmin - var(--b) * 0.05 + var(--sr));
  bottom: calc(var(--b) * 0.85 + var(--sb)); font-size: calc(var(--b) * 0.2);
  background: var(--hole) center / 100% 100% no-repeat; box-shadow: none; }
.yt-fire.down { background: var(--hole-on) center / 100% 100% no-repeat; }
.yt-aim { right: calc(4vmin + var(--b) * 0.16 + var(--sr)); bottom: calc(var(--b) * 2.05 + var(--sb)); }
.yt-jump { right: calc(4vmin + var(--b) * 1.15 + var(--sr)); bottom: calc(var(--b) * 0.45 + var(--sb)); }
.yt-slash { right: calc(4vmin + var(--b) * 1.1 + var(--sr)); bottom: calc(var(--b) * 1.4 + var(--sb)); }
.yt-reload { right: calc(4vmin + var(--b) * 1.05 + var(--sr)); bottom: calc(var(--b) * 2.35 + var(--sb)); width: calc(var(--b) * 0.55);
  height: calc(var(--b) * 0.55); font-size: calc(var(--b) * 0.12); }
/* top-left chips: Pause, then the HUD's health chip, then Heal; Respawn, settings and fullscreen in a row below */
.yt-bar { position: absolute; left: 0; top: 0; width: 0; height: 0; }
.yt-top { position: absolute; border-radius: 0; width: calc(34px * var(--k)); height: calc(34px * var(--k)); font-size: calc(15px * var(--k));
  color: var(--cream); background: linear-gradient(180deg, rgba(40,42,46,.9), rgba(20,21,24,.9));
  box-shadow: inset 0 0 0 1px rgba(232,220,196,.35); font-family: Teko, "Arial Narrow", sans-serif; font-weight: 600;
  clip-path: polygon(4px 0,100% 0,100% calc(100% - 4px),calc(100% - 4px) 100%,0 100%,0 4px); }
.yt-top.down { background: var(--cream); color: #141416; }
.yt-top svg { width: 46%; height: 46%; fill: currentColor; }
.yt-pause { left: calc(10px + var(--sl)); top: calc(10px + var(--st)); }
.yt-heal { left: calc(56px * var(--k) + ${TOUCH_HP_WIDTH} + var(--sl)); top: calc(10px + var(--st)); width: auto; min-width: calc(48px * var(--k)); padding: 0 calc(7px * var(--k));
  gap: 4px; font-size: calc(19px * var(--k)); letter-spacing: .04em; }
.yt-heal::before { content: ""; width: calc(11px * var(--k)); height: calc(11px * var(--k)); flex: none;
  background: linear-gradient(var(--pink), var(--pink)) center / 34% 100% no-repeat, linear-gradient(var(--pink), var(--pink)) center / 100% 34% no-repeat; }
.yt-respawn, .yt-gear, .yt-fs { top: calc(48px * var(--k) + var(--st)); width: calc(30px * var(--k)); height: calc(30px * var(--k)); opacity: .8; }
.yt-respawn { left: calc(10px + var(--sl)); }
.yt-gear { left: calc(44px * var(--k) + var(--sl)); }
.yt-fs { left: calc(78px * var(--k) + var(--sl)); }
.yt-rotate { display: none; position: fixed; left: 50%; top: 42%; transform: translateX(-50%); padding: 8px 14px 5px;
  background: rgba(14, 14, 16, 0.85); color: var(--cream); font: 500 18px/1 Teko, sans-serif; letter-spacing: .06em; text-transform: uppercase;
  pointer-events: none; white-space: nowrap; animation: yt-hint-fade 6s forwards; }
@media (orientation: portrait) { .yt-rotate { display: block; }
  /* narrow: Heal joins the second row so the weapon chip keeps the top right */
  .yt-heal { left: calc(112px * var(--k) + var(--sl)); top: calc(48px * var(--k) + var(--st)); height: calc(30px * var(--k)); } }
/* fades after a few seconds (showing it again on each turn to portrait restarts the fade) */
@keyframes yt-hint-fade { 0%, 75% { opacity: 1; } 100% { opacity: 0; } }
/* the shell's "Esc Pause" prompt means nothing on a tablet: the Pause button replaces it */
body.yt-touch .hudbar { display: none; }
${PANEL_CSS}`;

export class TouchControls {
  /** A finger is the main pointer, or ?touch asks for the controls anyway. */
  static wanted(params: URLSearchParams): boolean {
    return params.has("touch") || (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
  }

  private readonly style: HTMLStyleElement;
  private readonly root: HTMLDivElement;
  /** Hide the fight controls (a phone controller's lobby between matches) or show them again. */
  setShown(on: boolean): void { if (!on) this.letGo(); this.root.style.display = on ? "" : "none"; }
  private readonly stick: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly aimBtn: HTMLDivElement;
  private readonly slashBtn: HTMLDivElement;
  private readonly off: Array<() => void> = [];
  private readonly debug: boolean;

  // the move stick's finger and where it landed
  private stickId = -1;
  private stickX = 0;
  private stickY = 0;
  private moveX = 0;
  private moveZ = 0;
  private sprint = false;
  // fingers that look (the right half, or the Fire button): id -> last position
  private readonly lookers = new Map<number, { x: number; y: number }>();
  private dx = 0;
  private dy = 0;
  // buttons
  /** Fingers holding fire: the Fire button, or (Gatling) anywhere on the right half. */
  private readonly fireIds = new Set<number>();
  /** The right half fires while held (the world turns it on while the Gatling is in hand). */
  private zoneFires = false;
  private readonly zoneFireIds = new Set<number>();
  /** The player's options (⚙) and the gyro. */
  readonly settings: TouchSettings = loadTouchSettings();
  private openPanel: () => void = () => {};
  private panelRoot: HTMLElement | null = null;
  private readonly gyro = new Gyro();
  private firePressed = false;
  private aim = false;
  private jump = false;
  private slashId = -1;
  private slash = false;
  /** The hold move is on in the sim (stance or hook), and the Slash finger has lifted: still held. */
  private latched = false;
  private fireBtn: HTMLElement | null = null;
  private holdActive = false;
  /** The finger whose tap ended the latch: its lift does nothing. */
  private unlatchId = -1;
  private reload = false;
  private heal = false;
  private healButton: HTMLElement | null = null;
  private reset = false;
  private pause = false;

  constructor(host: HTMLElement, private readonly onTouch: () => void, debug = false, private deferShake = false, online = false) {
    this.debug = debug;
    this.style = document.createElement("style");
    this.style.textContent = CSS;
    document.head.append(this.style);
    document.body.classList.add("yt-touch");
    this.root = div("yt", host);
    const left = div("yt-zone yt-left", this.root);
    const right = div("yt-zone yt-right", this.root);
    this.stick = div("yt-stick", this.root);
    this.knob = div("yt-knob", this.stick);

    // left half: the floating stick appears under the thumb
    this.capture(left, (e) => {
      if (this.stickId >= 0) return;
      this.stickId = e.pointerId;
      this.stickX = e.clientX;
      this.stickY = e.clientY;
      const bounds = this.root.getBoundingClientRect();
      this.stick.style.left = `${e.clientX - bounds.left}px`;
      this.stick.style.top = `${e.clientY - bounds.top}px`;
      this.stick.style.display = "block";
      this.moveStick(e);
    });
    this.on(left, "pointermove", (e) => e.pointerId === this.stickId && this.moveStick(e));
    this.release(left, (e) => e.pointerId === this.stickId && this.dropStick());

    // right half: look; with the Gatling, a press there also fires until lifted (playtest 2026-11-22)
    this.capture(right, (e) => {
      this.lookers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.zoneFires) {
        this.fireIds.add(e.pointerId);
        this.zoneFireIds.add(e.pointerId);
        this.firePressed = true;
      }
    });
    this.on(right, "pointermove", (e) => this.look(e));
    this.release(right, (e) => {
      this.lookers.delete(e.pointerId);
      this.fireIds.delete(e.pointerId);
      this.zoneFireIds.delete(e.pointerId);
    });

    // buttons (added after the zones, so they sit on top)
    const fire = this.fireBtn = this.button("yt-fire", "FIRE", (e) => {
      this.fireIds.add(e.pointerId);
      this.firePressed = true;
      this.lookers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }, (e) => {
      this.fireIds.delete(e.pointerId);
      this.lookers.delete(e.pointerId);
    });
    this.on(fire, "pointermove", (e) => this.look(e));
    this.aimBtn = this.button("yt-aim", "AIM", () => {
      this.aim = !this.aim;
      this.aimBtn.classList.toggle("on", this.aim);
    });
    this.button("yt-jump", "JUMP", () => (this.jump = true));
    this.slashBtn = this.button("yt-slash", "SLASH", (e) => {
      if (this.latched) {
        this.unlatchId = e.pointerId; // the tap that lets go (ULTRASLASH, drop the hooked enemy)
        this.setLatched(false);
        return;
      }
      this.slashId = e.pointerId;
      this.slash = true;
    }, (e) => {
      if (e.pointerId === this.unlatchId) this.unlatchId = -1;
      if (e.pointerId !== this.slashId) return;
      this.slashId = -1;
      if (this.holdActive) this.setLatched(true);
    });
    this.button("yt-reload", "RELOAD", () => (this.reload = true));
    const bar = div("yt-bar", this.root);
    this.icon(this.button("yt-top yt-pause", online ? "Menu" : "Pause", () => (this.pause = true), undefined, bar), online ? "M2 3h12v2H2zm0 4h12v2H2zm0 4h12v2H2z" : ICON.pause);
    this.icon(this.button("yt-top yt-respawn", "Respawn", () => (this.reset = true), undefined, bar), ICON.respawn);
    this.healButton = this.button("yt-top yt-heal", "", () => (this.heal = true), undefined, bar);
    const panel = buildTouchPanel(document.body, this.settings, (s) => this.applySettings(s), () => this.gyro.blockedReason);
    this.icon(this.button("yt-top yt-gear", "Touch settings", () => panel.show(panel.root.style.display === "none"), undefined, bar), ICON.gear);
    // fullscreen from a tap (Android, iPad): the finger lifting counts as the tap browsers require
    if (canFullscreen()) this.icon(this.button("yt-top yt-fs", "Fullscreen", () => {}, () => toggleFullscreen(), bar), ICON.fullscreen);
    // held upright the view is narrow: say so (only shown in portrait, by CSS)
    div("yt-rotate", this.root).textContent = "Turn sideways for the best view";
    this.openPanel = () => panel.show(true);
    this.panelRoot = panel.root;
    this.off.push(() => panel.root.remove());
    this.syncMotion();
    // iOS only grants motion from a tap: the first touch anywhere asks, if gyro aiming or shake moves want it
    const ask = () => {
      if ((this.settings.gyro || this.gyro.shakes) && !this.gyro.running) void this.gyro.enable();
    };
    this.on(window, "pointerup", ask);

    // a finger lifted while the page was away never sends pointerup: let go of everything
    this.on(window, "blur", () => this.letGo());
    this.on(document, "visibilitychange", () => this.letGo());
    // Safety nets (tablet duel, 2026-11-22: Fire stayed held after the finger lifted, so the Gatling kept spinning
    // until a respawn swapped guns). Every lift is seen at the window, wherever the browser delivered it, and frees
    // that finger's control; no finger left on the glass at all frees every control.
    const lift = (e: Event) => this.fingerUp((e as PointerEvent).pointerId);
    window.addEventListener("pointerup", lift, true);
    window.addEventListener("pointercancel", lift, true);
    this.off.push(() => window.removeEventListener("pointerup", lift, true));
    this.off.push(() => window.removeEventListener("pointercancel", lift, true));
    this.on(window, "touchend", (e) => (e as unknown as TouchEvent).touches.length === 0 && this.allFingersUp());
    this.on(window, "touchcancel", (e) => (e as unknown as TouchEvent).touches.length === 0 && this.allFingersUp());
  }

  /** The world, each frame: is the hold move (katana stance, scythe hook) on? It ending by itself ends the latch. */
  holdMove(active: boolean): void {
    this.holdActive = active;
    if (!active && this.latched) this.setLatched(false);
  }

  /** The world, each frame: does a press on the right half fire (the Gatling in hand)? */
  setZoneFires(on: boolean): void {
    this.zoneFires = on;
    if (!on) for (const id of this.zoneFireIds) this.fireIds.delete(id); // switched away: the right half only looks
    if (!on) this.zoneFireIds.clear();
  }

  /** Aim assist is switched on (⚙). */
  get assist(): boolean {
    return this.settings.assist;
  }

  /** Everything since the last call; one-shot presses reset. */
  take(): TouchFrame {
    // FIRE looks pressed whenever any finger fires: the Gatling also fires from the right half (tablet playtest 2026-11-28)
    this.fireBtn?.classList.toggle("down", this.fireIds.size > 0);
    const scale = TUNING.touch.lookScale * this.settings.look;
    const g = this.gyro.running ? this.gyro.take() : { yaw: 0, pitch: 0 };
    const gs = TUNING.touch.gyro * this.settings.gyroSpeed;
    const f: TouchFrame = {
      moveX: this.moveX, moveZ: this.moveZ, sprint: this.sprint,
      dx: this.dx * scale, dy: this.dy * scale, gyroYaw: g.yaw * gs, gyroPitch: g.pitch * gs,
      shake: this.gyro.running && this.settings.shake ? this.gyro.takeShake() : null,
      firePressed: this.firePressed, fireHeld: this.fireIds.size > 0, aimHeld: this.aim, jump: this.jump,
      slash: this.slash, slashHeld: this.slashId >= 0 || this.latched, reload: this.reload, reset: this.reset, pause: this.pause,
      heal: this.heal,
    };
    this.dx = this.dy = 0;
    this.firePressed = this.jump = this.slash = this.reload = this.reset = this.pause = false;
    this.heal = false;
    return f;
  }

  /** Turns the Aim toggle off (knocked out of aim, weapon switched, respawned). */
  setHealth(uses: number, applying: number, cooldown: number, full: boolean, shown = true): void {
    if (!this.healButton) return;
    this.healButton.style.display = shown ? "" : "none"; // nothing can hurt you (Sandbox): no health chip, no Heal
    // the chip: a pink cross (CSS) and the uses left, or the seconds of the treatment / cooldown
    this.healButton.textContent = applying > 0 ? `${applying.toFixed(1)}s` : cooldown > 0 ? `${Math.ceil(cooldown)}s` : `${uses}`;
    this.healButton.style.opacity = uses === 0 || cooldown > 0 || applying > 0 || full ? "0.5" : "1";
    this.healButton.setAttribute("aria-label", `Health pack: ${uses} uses, ${Math.ceil(cooldown)} second cooldown`);
  }

  clearAim(): void {
    this.aim = false;
    this.aimBtn.classList.remove("on");
  }

  /** ⚙ changed something: the gyro follows its switch (the tap that flipped it lets iOS ask permission). */
  private applySettings(_s: TouchSettings): void {
    this.syncMotion();
  }

  /** The motion sensor listens while gyro aiming or shake moves want it (asking iOS's permission on a tap). */
  private syncMotion(): void {
    const s = this.settings;
    this.gyro.aim = s.gyro;
    this.gyro.shakes = s.shake && !this.deferShake;
    this.gyro.detector.strength = s.shakeStrength;
    const wanted = s.gyro || this.gyro.shakes;
    if (wanted && !this.gyro.running) void this.gyro.enable();
    if (!wanted && this.gyro.running) this.gyro.disable();
  }

  /** A finger lifted (seen at the window): free whatever it held. The latch stays (it outlives the finger). */
  private fingerUp(id: number): void {
    this.fireIds.delete(id);
    this.zoneFireIds.delete(id);
    if (id === this.slashId) {
      this.slashId = -1;
      if (this.holdActive) this.setLatched(true);
    }
    if (id === this.unlatchId) this.unlatchId = -1;
    if (id === this.stickId) this.dropStick();
    this.lookers.delete(id);
  }

  /** No finger on the glass: nothing can still be held (the latch stays). */
  private allFingersUp(): void {
    for (const id of [...this.fireIds, this.slashId, this.stickId, ...this.lookers.keys()]) if (id >= 0) this.fingerUp(id);
    for (const b of this.root.querySelectorAll(".yt-btn.down")) b.classList.remove("down");
  }

  private dropStick(): void {
    this.stickId = -1;
    this.moveX = this.moveZ = 0;
    this.sprint = false;
    this.stick.style.display = "none";
  }

  /** Pause opened: fingers on the glass are no longer ours. */
  letGo(): void {
    this.stickId = this.slashId = this.unlatchId = -1;
    this.fireIds.clear();
    this.zoneFireIds.clear();
    this.setLatched(false);
    this.lookers.clear();
    this.moveX = this.moveZ = 0;
    this.sprint = false;
    this.stick.style.display = "none";
    for (const b of this.root.querySelectorAll(".yt-btn.down")) b.classList.remove("down");
  }

  /** Opens the touch options (the ⚙ panel); the Settings screen's "Touch controls" row calls it. */
  openSettings(): void {
    this.openPanel();
  }

  get slashLatched(): boolean { return this.latched; }

  get shakeStatus(): "off" | "unavailable" | "pending" | "ready" {
    if (!this.settings.shake) return "off";
    return this.gyro.blockedReason ? "unavailable" : this.deferShake ? "pending" : "ready";
  }

  /** Requests motion from the tutorial's Enable shake moves action. */
  async tryShake(): Promise<boolean> {
    if (!this.settings.shake) return false;
    if ((!this.gyro.running || this.gyro.blockedReason) && !await this.gyro.enable()) return false;
    this.deferShake = false;
    this.gyro.shakes = this.settings.shake;
    return this.gyro.shakes;
  }

  resetDrillInput(): void {
    this.letGo();
    this.clearAim();
    this.take();
    this.gyro.detector.reset();
  }

  dispose(): void {
    this.panelRoot?.remove(); // it lives on document.body, outside root
    for (const f of this.off) f();
    this.off.length = 0;
    this.gyro.dispose();
    this.root.remove();
    this.style.remove();
    document.body.classList.remove("yt-touch");
  }

  // ---- helpers ------------------------------------------------------------------
  private setLatched(on: boolean): void {
    this.latched = on;
    this.slashBtn.classList.toggle("on", on);
    this.slashBtn.textContent = on ? "LET GO" : "SLASH";
  }

  private moveStick(e: PointerEvent): void {
    const dx = e.clientX - this.stickX;
    const dy = e.clientY - this.stickY;
    const s = stickFrom(dx, dy, { ...TUNING.touch, deadzone: this.settings.deadzone });
    this.moveX = s.x;
    this.moveZ = s.z;
    this.sprint = s.sprint;
    const k = knobOffset(dx, dy, TUNING.touch.stickRadius);
    this.knob.style.transform = `translate(${k.x}px, ${k.y}px)`;
    this.stick.classList.toggle("sprint", s.sprint);
  }

  private look(e: PointerEvent): void {
    const last = this.lookers.get(e.pointerId);
    if (!last) return;
    this.dx += e.clientX - last.x;
    this.dy += e.clientY - last.y;
    last.x = e.clientX;
    last.y = e.clientY;
  }

  private button(
    cls: string, label: string, down: (e: PointerEvent) => void, up?: (e: PointerEvent) => void, parent: HTMLElement = this.root,
  ): HTMLDivElement {
    const b = div(`yt-btn ${cls}`, parent);
    b.textContent = label;
    const hole = HOLES[cls];
    if (hole) {
      b.style.setProperty("--hole", bulletHoleUrl(hole));
      b.style.setProperty("--hole-on", bulletHoleUrl({ seed: hole.seed, tone: "on" }));
    }
    this.capture(b, (e) => {
      b.classList.add("down");
      if (this.debug) Log.debug("touch", label);
      down(e);
    });
    this.release(b, (e) => {
      b.classList.remove("down");
      up?.(e);
    });
    return b;
  }

  /** An icon-only chip: the label becomes its accessible name, the icon its face. */
  private icon(b: HTMLDivElement, path: string): void {
    b.setAttribute("aria-label", b.textContent ?? "");
    b.setAttribute("role", "button");
    b.innerHTML = iconSvg(path);
  }

  /** pointerdown that keeps the finger: later moves and the lift come to this element wherever the finger goes. */
  private capture(el: HTMLElement, fn: (e: PointerEvent) => void): void {
    this.on(el, "pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic or already-gone pointer: the control still works for this press
      }
      this.onTouch();
      fn(e);
    });
  }

  private release(el: HTMLElement, fn: (e: PointerEvent) => void): void {
    this.on(el, "pointerup", fn);
    this.on(el, "pointercancel", fn);
  }

  private on(target: EventTarget, type: string, fn: (e: PointerEvent) => void): void {
    const h = fn as (e: Event) => void;
    target.addEventListener(type, h);
    this.off.push(() => target.removeEventListener(type, h));
  }
}

function div(cls: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls;
  parent.append(d);
  return d;
}
