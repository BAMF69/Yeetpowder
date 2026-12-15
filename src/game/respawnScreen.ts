// ---------------------------------------------------------------------------
// respawnScreen.ts
// Purpose : The respawn screen (mockup docs/mockups/menu-redesign.html, BAMF69 2026-11-26): it comes up over the
//           live game while you are knocked out. Who got you, one big SPAWN ring (locked 10 s, then yours to press
//           until the 30 s auto-respawn), the scores, an operator carousel with the operator icons, your name, an
//           Auto-spawn toggle and Leave.
// Usage   : const rs = new RespawnScreen(host, { i18n, noart, onProfile, onLeave });
//           every frame: const press = rs.update(dead ? { downFor, killer, scores, goal } : null)  // true = SPAWN
// Notes   : DOM only, plus the operator preview (three) loaded on demand. Timing comes from core respawnView.ts;
//           the sim enforces the rule, so this only presses. Controls while it is up: Jump / Enter / a click on the
//           ring spawn, move left/right switch operator, Interact (E, pad Y) edits the name. Auto-spawn is
//           remembered per browser (try/catch: storage may be blocked). Debug: ?debug logs RESPAWN_* lines.
//           Join mode (options.join, the landing page's drop-in, warmStart.ts): the same screen over a match you
//           are WATCHING: "Watching live" with the map in the top chip, the ring full and ready (no countdown, no
//           Auto-spawn), JOIN on the ring, Menu instead of Leave. updateJoin() each frame; true = take a seat.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-26
// ---------------------------------------------------------------------------
import type { I18n } from "../core/i18n";
import { Log } from "../core/log";
import { TUNING } from "../core/yeet/tuning";
import { respawnView } from "../core/yeet/respawnView";
import { baseOf, KITS, kitOf, OPERATORS, playerProfile, withKit, type OperatorId, type PlayerProfile } from "../net/profile";
import { icon } from "../shell/icons";
import { kitChoices, OPERATOR_IDS, operatorGroup } from "../shell/portrait";
import { operatorIcon } from "../shell/operatorIcons";
import { bulletHoleUrl } from "./yeet/bulletHole";

/** Bullet holes in the dotted line between the operators and their colours (picker). */
const PICKER_HOLES = 11;
import { menuType } from "../shell/menuType";
import { shell } from "../shell/app";
import { openRoomCodeEntry } from "../shell/iconMenus";
import { requireFreshClick } from "./freshClick";
import { cleanCode } from "../net/protocol";
import { localProfile, saveProfile } from "./playerProfile";

const AUTO_KEY = "yeetpowder.autoSpawn";
const RING_R = 46; // the ring's radius in its 100x100 viewBox

export interface ScoreRow { name: string; score: number; me: boolean }
export interface DownState {
  /** Seconds since the knockout (sim.ts downFor). */
  downFor: number;
  killer: string;
  /** The killer's operator (their icon in the chip), when a player got you. */
  killerOperator?: OperatorId;
  scores: ScoreRow[];
  /** "First to 10" and the like, or "" */
  goal: string;
}

export interface RespawnOptions {
  i18n: I18n;
  noart: boolean;
  /** Your name or operator changed: tell the room (online) or the local world. */
  onProfile: (p: PlayerProfile) => void;
  onLeave: () => void;
  /** Join mode: over a watched match, SPAWN takes a seat (the landing page's drop-in). */
  join?: boolean;
  onTutorial?: () => void;
  onSpectate?: () => void;
  onRoomCode?: (code: string, local: boolean) => void;
  manualRespawn?: boolean;
  onOperatorStep?: () => void;
}

/** The auto-spawn setting (this device): the single-player respawn screen, couch seats and TV phones share it. */
export function readAuto(): boolean { try { return localStorage.getItem(AUTO_KEY) === "1"; } catch { return false; } }
export function writeAuto(on: boolean): void { try { localStorage.setItem(AUTO_KEY, on ? "1" : "0"); } catch { /* blocked: the toggle still works now */ } }

function div(cls: string, parent?: HTMLElement, text?: string): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls;
  if (text !== undefined) d.textContent = text;
  parent?.append(d);
  return d;
}

export class RespawnScreen {
  readonly root: HTMLDivElement;
  private open = false;
  private auto = readAuto();
  private pressed = false;
  private profile = localProfile();
  private readonly killer: HTMLElement;
  private readonly killerPic: HTMLElement;
  private shownKiller: string | undefined = "";
  private picker: HTMLElement | null = null;
  private readonly ring: SVGCircleElement;
  private readonly spawnBtn: HTMLButtonElement;
  private readonly spawnLabel: HTMLElement;
  private readonly scores: HTMLElement;
  private readonly goal: HTMLElement;
  private readonly pic: HTMLElement;
  private readonly opName: HTMLElement;
  private readonly name: HTMLInputElement;
  private readonly autoBtn?: HTMLButtonElement;
  private readonly tutorialBtn?: HTMLButtonElement;
  private readonly roomCode?: HTMLInputElement;
  private readonly roomSubmit?: HTMLButtonElement;
  private lastScores = "";

  constructor(host: HTMLElement, private readonly o: RespawnOptions) {
    const t = (k: string, a: Record<string, unknown> = {}) => o.i18n.t(k, a);
    this.root = div("rs");
    this.root.hidden = true;
    this.root.dataset.padMenu = "respawn";
    this.root.dataset.screen = "respawn";
    this.root.dataset.type = menuType(new URLSearchParams(location.search)); // Blast Zone lettering (menuType.ts)

    const top = div("rs-killer", this.root);
    this.killerPic = div("rs-killerpic", top);
    top.append(icon(o.join ? "eye" : "gun", "rs-gun"));
    this.killer = div("rs-killername", top);
    div("rs-yeeted", top, t(o.join ? "mk.watching" : "mk.yeeted"));

    const main = div("rs-main", this.root);
    // left: scores
    const left = div("rs-side", main);
    this.scores = div("rs-scores", left);
    this.goal = div("rs-goal", left);
    // centre: the SPAWN ring
    this.spawnBtn = document.createElement("button");
    this.spawnBtn.className = "rs-spawn"; this.spawnBtn.type = "button"; this.spawnBtn.dataset.item = "spawn";
    this.spawnBtn.setAttribute("aria-label", t("mk.spawn"));
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg"); svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("class", "rs-ring");
    const track = document.createElementNS(ns, "circle");
    for (const c of [track]) { c.setAttribute("cx", "50"); c.setAttribute("cy", "50"); c.setAttribute("r", String(RING_R)); c.setAttribute("class", "rs-track"); }
    this.ring = document.createElementNS(ns, "circle");
    this.ring.setAttribute("cx", "50"); this.ring.setAttribute("cy", "50"); this.ring.setAttribute("r", String(RING_R));
    this.ring.setAttribute("class", "rs-arc"); this.ring.setAttribute("pathLength", "100");
    svg.append(track, this.ring);
    const face = div("rs-face");
    face.append(icon("respawn", "rs-icon"));
    div("rs-word", face, t(o.join ? "mk.join" : "mk.spawn"));
    this.spawnLabel = div("rs-count", face);
    this.spawnBtn.append(svg, face);
    this.spawnBtn.addEventListener("click", () => { this.pressed = true; });
    if (o.onTutorial || o.onRoomCode || o.onSpectate) {
      const entry = div("rs-entry", main);
      entry.append(this.spawnBtn);
      if (o.onSpectate) {
        const spectate = this.iconButton("eye", t("mk.spectate"), "spectate", o.onSpectate, true);
        spectate.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") e.stopPropagation();
        });
        entry.append(spectate);
      }
      if (o.onTutorial) {
        this.tutorialBtn = this.iconButton("star", t("mk.tutorial"), "tutorial", o.onTutorial, true);
        this.tutorialBtn.classList.add("rs-tutorial");
        this.tutorialBtn.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") e.stopPropagation();
        });
        entry.append(this.tutorialBtn);
      }
      if (o.onRoomCode) {
        const form = document.createElement("form");
        form.className = "rs-room-code";
        const input = this.roomCode = document.createElement("input");
        const label = document.createElement("label");
        label.htmlFor = input.id = "spectate-room-code";
        label.textContent = t("room.enterCode");
        input.dataset.padEntry = "";
        input.addEventListener("click", (event) => {
          if (event.detail !== 0 || !shell.input.lastDevice.startsWith("pad_")) return;
          openRoomCodeEntry(shell, input.value, (code) => {
            input.value = code;
            submit();
          });
        });
        input.autocomplete = "off";
        input.autocapitalize = "characters";
        input.spellcheck = false;
        input.maxLength = 4;
        input.required = true;
        input.pattern = "[A-Z]{4}";
        input.addEventListener("input", () => { input.value = cleanCode(input.value); });
        form.addEventListener("keydown", (event) => event.stopPropagation());
        const go = this.roomSubmit = document.createElement("button");
        go.className = "bz-btn";
        // never a form submission: OpenGame's frame has no allow-forms and form-action 'none', so the browser drops
        // submit events there and the code went nowhere (2026-12-14). Click and Enter call submit() directly.
        go.type = "button";
        go.setAttribute("aria-label", t("room.join"));
        go.append(icon("next"));
        const submit = (): void => {
          if (input.value.length === 4 && !go.disabled) o.onRoomCode?.(input.value, toggle.checked);
        };
        go.addEventListener("click", submit);
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") { event.preventDefault(); submit(); }
        });
        form.addEventListener("submit", (event) => event.preventDefault()); // any submission that does fire stays put
        const split = document.createElement("label");
        split.className = "rs-local-split";
        const toggle = document.createElement("input");
        toggle.type = "checkbox";
        split.append(toggle, t("room.localSplit"));
        form.append(label, input, go, split);
        entry.append(form);
      }
    } else main.append(this.spawnBtn);
    // right: operator carousel and name
    const right = div("rs-side", main);
    const car = div("rs-car", right);
    const prev = this.iconButton("back", t("mk.prev"), "op-prev", () => this.stepOperator(-1));
    this.pic = div("rs-portrait");
    // tap the portrait: every operator at once (tablet playtest 2026-11-28)
    this.pic.setAttribute("role", "button"); this.pic.tabIndex = 0; this.pic.dataset.item = "op-all";
    this.pic.setAttribute("aria-label", t("mk.operator"));
    this.pic.addEventListener("click", (e) => { e.stopPropagation(); this.openPicker(); });
    const next = this.iconButton("next", t("mk.next"), "op-next", () => this.stepOperator(1));
    car.append(prev, this.pic, next);
    this.opName = div("rs-opname", right);
    const chip = document.createElement("label"); chip.className = "mk-namechip rs-name";
    this.name = document.createElement("input");
    this.name.id = "respawn-name"; this.name.name = "playerName"; this.name.maxLength = 20;
    this.name.setAttribute("aria-label", t("mk.name"));
    this.name.addEventListener("input", () => this.setProfile({ ...this.profile, name: this.name.value }, false));
    this.name.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") this.name.blur(); });
    chip.append(this.name, icon("pencil", "mk-icon"));
    right.append(chip);

    // bottom row: auto-spawn, control hints, leave
    const bottom = div("rs-bottom", this.root);
    if (!o.join && !o.manualRespawn) {
      this.autoBtn = this.iconButton("auto", t("mk.autospawn"), "auto", () => this.setAuto(!this.auto), true);
      this.autoBtn.classList.add("rs-toggle");
      bottom.append(this.autoBtn);
      this.setAuto(this.auto);
    }
    const hints = div("rs-hints", bottom);
    for (const [keys, word] of [["Space · Cross / A", o.join ? "mk.join" : "mk.spawn"], ["A D", "mk.operator"], ["E · Triangle / Y", "mk.name"]] as const) {
      const h = div("rs-hint", hints); div("rs-keys", h, keys); div("", h, t(word));
    }
    const leave = this.iconButton(o.join ? "back" : "door", t(o.join ? "mk.menu" : "mk.leave"), "leave", () => o.onLeave(), true);
    requireFreshClick(leave);
    bottom.append(leave);
    if (o.join) {
      this.root.classList.add("rs-join");
      this.spawnBtn.setAttribute("aria-label", t("mk.join"));
    }
    host.append(this.root);
  }

  private iconButton(name: string, label: string, id: string, onClick: () => void, withWord = false): HTMLButtonElement {
    const b = document.createElement("button");
    b.type = "button"; b.className = "rs-btn"; b.dataset.item = id;
    b.setAttribute("aria-label", label);
    b.append(icon(name, "rs-btnicon"));
    if (withWord) div("rs-btnword", b, label);
    b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
    return b;
  }

  private setAuto(on: boolean): void {
    this.auto = on; writeAuto(on);
    this.autoBtn?.setAttribute("aria-pressed", String(on));
  }

  /**
   * The full operator picker over the respawn screen. Playtest 2026-12-08: picks are staged, not worn at once: the
   * operator portraits, a dotted line of bullet holes, then the five colours of the staged operator (Original and the
   * four kits), and CONFIRM wears the choice. Tapping outside (or B) closes without changing anything.
   */
  private openPicker(): void {
    this.closePicker();
    let pending: OperatorId = this.profile.operator;
    const veil = div("rs-picker");
    veil.dataset.screen = "respawn-operators";
    const panel = div("rs-pickpanel", veil);
    panel.addEventListener("click", (e) => e.stopPropagation());
    const grid = div("rs-pickgrid", panel);
    const divider = div("rs-pickholes", panel);
    divider.setAttribute("aria-hidden", "true");
    for (let i = 0; i < PICKER_HOLES; i++) {
      const hole = div("rs-pickhole", divider);
      hole.style.backgroundImage = bulletHoleUrl({ seed: 40 + i });
      hole.style.transform = `rotate(${(i * 67) % 360}deg) scale(${0.75 + ((i * 37) % 10) / 40})`;
    }
    const kits = div("rs-pickgrid rs-pickkits", panel);
    const confirm = document.createElement("button");
    confirm.type = "button"; confirm.className = "rs-pickconfirm bz-btn"; confirm.dataset.item = "op-confirm";
    confirm.textContent = "Confirm";
    panel.append(confirm);
    const pick = (id: OperatorId, label: string, on: boolean, choose: () => void): HTMLButtonElement => {
      const b = document.createElement("button");
      b.type = "button"; b.className = on ? "rs-pick on" : "rs-pick"; b.dataset.op = id;
      b.append(operatorIcon(id), Object.assign(div("rs-pickname"), { textContent: label }));
      b.addEventListener("click", (e) => { e.stopPropagation(); choose(); });
      return b;
    };
    const draw = (): void => {
      const focused = (document.activeElement as HTMLElement | null)?.dataset.op;
      grid.replaceChildren(...OPERATOR_IDS.map((id) => pick(id, OPERATORS[id].name, id === operatorGroup(pending),
        () => { pending = withKit(id, kitOf(pending)); draw(); })));
      kits.replaceChildren(...kitChoices(pending).map((id) => {
        const kit = kitOf(id);
        return pick(id, kit ? KITS[kit].name : "Original", id === pending, () => { pending = id; draw(); });
      }));
      // keep the pad's focus on the button it pressed, now redrawn
      if (focused) panel.querySelector<HTMLElement>(`[data-op="${focused}"]`)?.focus({ preventScroll: true });
    };
    draw();
    confirm.addEventListener("click", (e) => {
      e.stopPropagation();
      if (pending !== this.profile.operator) this.setProfile({ ...this.profile, operator: pending }, true);
      this.closePicker();
    });
    veil.addEventListener("click", () => this.closePicker());
    this.root.append(veil);
    this.picker = veil;
    Log.debug("ui", "RESPAWN_PICKER_OPEN");
  }

  private closePicker(): void { this.picker?.remove(); this.picker = null; }

  private stepOperator(d: number): void {
    this.o.onOperatorStep?.();
    const k = (OPERATOR_IDS.indexOf(operatorGroup(this.profile.operator)) + d + OPERATOR_IDS.length) % OPERATOR_IDS.length;
    this.setProfile({ ...this.profile, operator: withKit(OPERATOR_IDS[k], kitOf(this.profile.operator)) }, true);
  }

  private setProfile(p: PlayerProfile, redrawName: boolean): void {
    const was = baseOf(this.profile.operator);
    this.profile = playerProfile(p);
    saveProfile(this.profile);
    if (baseOf(this.profile.operator) !== was) shell.voice(`operator:${this.profile.operator}`);
    this.opName.textContent = OPERATORS[this.profile.operator].name;
    if (redrawName) this.name.value = this.profile.name;
    this.pic.replaceChildren(operatorIcon(this.profile.operator));
    Log.debug("ui", `RESPAWN_PROFILE ${this.profile.operator} "${this.profile.name}"`);
    this.o.onProfile(this.profile);
  }

  /** Call every frame with the down state (null while alive). Returns true when SPAWN should be pressed. */
  update(state: DownState | null, allowInput = true): boolean {
    if (!state) { if (this.open) this.close(); return false; }
    if (!this.open) {
      if (this.o.manualRespawn) shell.input.clearPresses();
      this.show();
    }
    const v = this.o.manualRespawn ? { locked: false, ring: 1, seconds: 0, spawnNow: false }
      : respawnView(state.downFor, TUNING.player, this.auto);
    this.killer.textContent = state.killer;
    this.killer.hidden = !state.killer; // a fall or the shark: no name, just "yeeted you"
    if (state.killerOperator !== this.shownKiller) {
      this.shownKiller = state.killerOperator;
      this.killerPic.replaceChildren(...(state.killerOperator ? [operatorIcon(state.killerOperator)] : []));
    }
    this.spawnBtn.classList.toggle("ready", !v.locked);
    this.spawnBtn.disabled = v.locked;
    this.ring.setAttribute("stroke-dasharray", `${(v.ring * 100).toFixed(1)} 100`);
    this.spawnLabel.textContent = this.o.manualRespawn ? "" : v.locked ? String(v.seconds) : this.o.i18n.t("mk.auto_in", { n: v.seconds });
    const rows = JSON.stringify(state.scores);
    if (rows !== this.lastScores) {
      this.lastScores = rows;
      this.scores.replaceChildren(...state.scores.map((r) => { const row = div(r.me ? "rs-row me" : "rs-row"); div("", row, r.name); div("rs-score", row, String(r.score)); return row; }));
    }
    this.goal.textContent = state.goal;
    // controls (the name field has the keyboard while it is focused)
    if (!allowInput) this.pressed = false;
    if (allowInput && document.activeElement !== this.name) {
      const input = shell.input;
      // A/D still held or tapped from the fight must not switch operator (playtest 2026-11-29: Robot became
      // Black Ops on death): the keys only count once the screen has been up a moment
      const left = input.takePress("move_left"), right = input.takePress("move_right");
      if (state.downFor >= TUNING.player.respawnOpGrace) { if (left) this.stepOperator(-1); if (right) this.stepOperator(1); }
      if (input.takePress("interact")) { this.name.focus(); this.name.select(); }
      if (input.takePress("jump") || input.takePress("ui_accept")) this.pressed = true;
    }
    const press = (this.pressed && !v.locked) || v.spawnNow;
    if (this.pressed && v.locked) this.pressed = false; // too early: forget it (the ring shows why)
    if (press) { this.pressed = false; Log.debug("ui", `RESPAWN_PRESS at ${state.downFor.toFixed(1)}s${v.spawnNow ? " (auto)" : ""}`); }
    return press;
  }

  /**
   * Join mode, every frame while watching: the map in the top chip, the scores, the ring full and ready. Returns
   * true once when the player presses JOIN (the ring, Space / Enter / pad A). `busy` greys it while a seat is asked.
   */
  updateJoin(state: { where: string; scores: ScoreRow[]; goal: string; busy: boolean; note: string }): boolean {
    if (!this.open) this.show();
    this.killer.textContent = state.where;
    this.killer.hidden = !state.where;
    if (this.shownKiller !== undefined) { this.shownKiller = undefined; this.killerPic.replaceChildren(); }
    this.spawnBtn.classList.toggle("ready", !state.busy);
    this.spawnBtn.disabled = state.busy;
    if (this.tutorialBtn) this.tutorialBtn.disabled = state.busy;
    if (this.roomSubmit) this.roomSubmit.disabled = state.busy;
    if (this.roomCode) this.roomCode.disabled = state.busy;
    this.ring.setAttribute("stroke-dasharray", "100 100");
    this.spawnLabel.textContent = state.note;
    const rows = JSON.stringify(state.scores);
    if (rows !== this.lastScores) {
      this.lastScores = rows;
      this.scores.replaceChildren(...state.scores.map((r) => { const row = div(r.me ? "rs-row me" : "rs-row"); div("", row, r.name); div("rs-score", row, String(r.score)); return row; }));
    }
    this.goal.textContent = state.goal;
    if (document.activeElement !== this.name && document.activeElement !== this.tutorialBtn && document.activeElement !== this.roomCode && document.activeElement !== this.roomSubmit) {
      const input = shell.input;
      if (input.takePress("move_left")) this.stepOperator(-1);
      if (input.takePress("move_right")) this.stepOperator(1);
      if (input.takePress("interact")) { this.name.focus(); this.name.select(); }
      if (input.takePress("jump") || input.takePress("ui_accept")) this.pressed = true;
    }
    const press = this.pressed && !state.busy;
    this.pressed = false;
    if (press) Log.info("ui", "JOIN_PRESS");
    return press;
  }

  /** The profile the screen shows (what a JOIN press takes into the match). */
  get chosen(): PlayerProfile { return this.profile; }

  get visible(): boolean { return this.open; }

  private show(): void {
    this.open = true;
    this.root.hidden = false;
    this.profile = localProfile();
    this.name.value = this.profile.name;
    this.opName.textContent = OPERATORS[this.profile.operator].name;
    this.pressed = false;
    this.pic.replaceChildren(operatorIcon(this.profile.operator));
    Log.debug("ui", "RESPAWN_OPEN");
  }

  close(): void {
    this.closePicker();
    this.open = false;
    this.root.hidden = true;
    this.name.blur();
    Log.debug("ui", "RESPAWN_CLOSE");
  }

  dispose(): void {
    this.close();
    this.root.remove();
  }
}

// ---------------------------------------------------------------------------
// End of respawnScreen.ts
// ---------------------------------------------------------------------------

/**
 * Couch split-screen: a compact respawn badge in one player's quarter of the screen (no mouse, no keyboard
 * per player). The ring and count are the same as the full screen; A spawns and LB / RB switch operator,
 * handled by ArenaWorld through that player's pad.
 */
export class CouchRespawnBadge {
  readonly root = div("rs-couch");
  private readonly ring: SVGCircleElement;
  private readonly count: HTMLElement;
  private readonly killer: HTMLElement;
  private readonly op: HTMLElement;
  private readonly opPic: HTMLElement;
  private shownOp = "";
  private readonly face: HTMLElement;
  private readonly auto: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly padHint: string;
  private mouse = false;
  /**
   * Set by the world for the seat on mouse and keyboard (playtest 2026-12-08: the host could not spawn, toggle
   * auto-spawn or change operator): the ring spawns, the auto line toggles, the arrows step the operator.
   */
  onAction: ((action: "spawn" | "auto" | "prev" | "next") => void) | null = null;

  /** `hint`: the line under the ring (default: the pad's A / LB RB; a TV couch view says SPAWN on your phone). */
  constructor(parent: HTMLElement, private readonly i18n: I18n, hint?: string) {
    this.root.hidden = true;
    this.killer = div("rs-yeeted", this.root);
    const ns = "http://www.w3.org/2000/svg";
    const wrap = div("rs-couchring", this.root);
    const svg = document.createElementNS(ns, "svg"); svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("class", "rs-ring");
    const track = document.createElementNS(ns, "circle");
    this.ring = document.createElementNS(ns, "circle");
    for (const c of [track, this.ring]) { c.setAttribute("cx", "50"); c.setAttribute("cy", "50"); c.setAttribute("r", String(RING_R)); }
    track.setAttribute("class", "rs-track"); this.ring.setAttribute("class", "rs-arc"); this.ring.setAttribute("pathLength", "100");
    svg.append(track, this.ring);
    this.face = div("rs-face");
    div("rs-word", this.face, i18n.t("mk.spawn"));
    this.count = div("rs-count", this.face);
    wrap.append(svg, this.face);
    this.opPic = div("rs-couchpic", this.root);
    this.op = div("rs-opname", this.root);
    this.auto = div("rs-hints rs-couchauto", this.root);
    this.padHint = hint ?? `Cross / A · ${i18n.t("mk.spawn")}   Circle / B · ${i18n.t("mk.autospawn")}   LB RB · ${i18n.t("mk.operator")}`;
    this.hint = div("rs-hints rs-couchhint", this.root, this.padHint);
    const click = (el: HTMLElement, action: "spawn" | "auto" | "prev" | "next") => el.addEventListener("click", (e) => {
      if (!this.mouse) return;
      e.stopPropagation();
      this.onAction?.(action);
    });
    click(wrap, "spawn"); click(this.auto, "auto");
    this.op.addEventListener("click", (e) => {
      if (!this.mouse) return;
      e.stopPropagation();
      const r = this.op.getBoundingClientRect();
      this.onAction?.(e.clientX < r.left + r.width / 2 ? "prev" : "next");
    });
    parent.append(this.root);
  }

  /** This badge's seat plays on mouse and keyboard: its parts take clicks, and the hint names keys. */
  setMouse(on: boolean): void {
    if (on === this.mouse) return;
    this.mouse = on;
    this.root.classList.toggle("rs-mouse", on);
    this.hint.textContent = on
      ? `Click / Space · ${this.i18n.t("mk.spawn")}   R · ${this.i18n.t("mk.autospawn")}   ◀ ▶ / Wheel · ${this.i18n.t("mk.operator")}`
      : this.padHint;
  }

  /** `auto`: this seat spawns by itself once SPAWN unlocks (shown under the ring; undefined hides the line). */
  update(state: { downFor: number; killer: string; operator: OperatorId; auto?: boolean } | null): void {
    this.root.hidden = !state;
    if (!state) return;
    this.auto.hidden = state.auto === undefined;
    this.auto.textContent = `${this.i18n.t("mk.autospawn")} · ${this.i18n.t(state.auto ? "opt.on" : "opt.off")}`;
    const v = respawnView(state.downFor, TUNING.player, false);
    this.root.classList.toggle("ready", !v.locked);
    this.ring.setAttribute("stroke-dasharray", `${(v.ring * 100).toFixed(1)} 100`);
    this.count.textContent = v.locked ? String(v.seconds) : this.i18n.t("mk.auto_in", { n: v.seconds });
    this.killer.textContent = state.killer ? `${state.killer} · ${this.i18n.t("mk.yeeted")}` : this.i18n.t("mk.yeeted");
    this.op.textContent = `◀ ${OPERATORS[state.operator].name} ▶`;
    if (state.operator !== this.shownOp) { this.shownOp = state.operator; this.opPic.replaceChildren(operatorIcon(state.operator)); }
  }
}
