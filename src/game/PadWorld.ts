// ---------------------------------------------------------------------------
// PadWorld.ts
// Purpose : A phone as a TV couch controller (ADR 0010): the touch controls you already know, sending inputs to
//           the TV that hosts the room, and on the phone itself only your own health, ammo and weapons (the Blast
//           Zone HUD without its crosshair). Everyone watches the TV; the phone draws no 3D view.
// Usage   : opened by the TV's QR link, ?pad=CODE (main.ts); preparePad(code) from a menu does the same.
// Notes   : Joins over PeerJS like an invite room (PeerGuest, ADR 0004), or the same-browser test link with
//           ?local-link (localLink.ts). Inputs go one per sim step (TUNING.step) with look deltas, as every client
//           sends them; look speed follows the aim zoom the TV shows. Pausing or hiding the page sends one
//           empty input first: the room repeats your last held input, so a held trigger would keep firing.
//           The card says which view on the TV is yours ("TOP RIGHT"), and carries START (the first phone, the
//           captain, once two are in), REMATCH, SPAWN and the operator arrows while you are knocked out.
//           Hits on you buzz the phone (navigator.vibrate, where the browser has it). DEBUG: ?debug logs on "net".
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { shell } from "../shell/app";
import { Log } from "../core/log";
import { YeetSim, NO_INPUT, downFor, type TaggedEvent, type YeetInput } from "../core/yeet/sim";
import { TUNING, firearmId } from "../core/yeet/tuning";
import { shieldStatus } from "../core/yeet/equipment";
import { respawnView } from "../core/yeet/respawnView";
import { roomLevel, roomOptions, type RoomOptions } from "../net/roomOptions";
import { cleanCode, type NetInput, type ServerMsg, type Snapshot } from "../net/protocol";
import { seatName, tvViewSlots } from "../net/tvCouch";
import { OPERATORS, type PlayerProfile } from "../net/profile";
import { PeerGuest } from "./net/peerLink";
import { LocalGuest } from "./net/localLink";
import type { Transport } from "./net/transport";
import { joinStage } from "../net/joinStatus";
import { TouchControls, type TouchFrame } from "./touchControls";
import { YeetHud } from "./yeet/hud";
import { localProfile, saveProfile } from "./playerProfile";
import type { World } from "./threeHost";

const SEAT_COLORS = ["#1e88e5", "#fb8c00", "#e53935", "#43a047", "#8e24aa", "#fdd835", "#00acc1", "#d81b60"];

/** This tab's seat token for a TV room (kept across reloads of the tab, not shared with other tabs). */
function seatToken(code: string): string {
  const key = `yeet-tv-seat:${code}`;
  try {
    const old = sessionStorage.getItem(key);
    if (old) return old;
    const token = Math.random().toString(36).slice(2, 12);
    sessionStorage.setItem(key, token);
    return token;
  } catch {
    return ""; // private mode with storage blocked: no reclaim, a rejoin takes a fresh seat
  }
}

let prepared = "";
/** A menu hands over the TV's code (after casting) before starting the "main" world. */
export function preparePad(code: string): void { prepared = cleanCode(code); }
export function takePad(): string { const c = prepared || cleanCode(shell.params.get("pad") ?? ""); prepared = ""; return c; }
export function hasPad(): boolean { return !!prepared || shell.params.has("pad"); }

const CSS = `
.pw { position: fixed; inset: 0; z-index: 8; pointer-events: none; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 10px; color: #e8dcc4; font-family: Teko, "Arial Narrow", sans-serif; text-align: center;
  --stencil: "Saira Stencil One", "Black Ops One", Impact, sans-serif; --tk: calc(var(--ui-scale, 1) * var(--text-scale, 1)); }
.pw .seat { font: 400 calc(64px * var(--tk))/.9 var(--stencil); color: var(--seat, #e8dcc4); text-shadow: 0 3px 0 #000; }
.pw .who { font: 600 calc(24px * var(--tk))/1 Teko, sans-serif; letter-spacing: .06em; text-transform: uppercase; }
.pw .where { font: 400 calc(18px * var(--tk))/1.1 var(--stencil); letter-spacing: .08em; text-transform: uppercase; color: #a9a08d; }
.pw .msg { font: 500 calc(20px * var(--tk))/1.15 Teko, sans-serif; letter-spacing: .04em; text-transform: uppercase; max-width: 36ch; }
.pw .row { display: flex; gap: 10px; align-items: center; }
.pw button { pointer-events: auto; font: 400 calc(22px * var(--tk))/1 var(--stencil); letter-spacing: .06em; text-transform: uppercase;
  color: #141416; background: #e8dcc4; border: 0; padding: 12px 22px 9px; touch-action: manipulation;
  clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px); }
.pw button.go { background: #ff2e88; color: #fff; font-size: calc(30px * var(--tk)); padding: 16px 34px 12px; }
.pw button:disabled { opacity: .45; }
.pw button.arrow { padding: 10px 16px 7px; }
`;

export class PadWorld implements World {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 10);
  private readonly transport: Transport;
  private readonly hud: YeetHud;
  private readonly touch: TouchControls;
  private readonly style = document.createElement("style");
  private readonly card = document.createElement("div");
  private sim: YeetSim | null = null;
  private latest: Snapshot | null = null;
  private options: RoomOptions | null = null;
  private slot = -1;
  private joinSent = false;
  private readonly started = performance.now();
  /** While joining: where the connection is ("Connecting to the host..."), from joinStatus.ts. */
  private stage = "";
  private error = "";
  private seq = 0;
  private acc = 0;
  private tf: TouchFrame | null = null;
  /** One-shot presses gathered between steps, so a tap shorter than a step still counts. */
  private carry = { jump: false, firePressed: false, reload: false, heal: false, slash: false, spawn: false, select: -1, dYaw: 0, dPitch: 0 };
  private slotTap = -1;
  private cardKey = "";
  /**
   * Hidden: stop any held trigger. Back again after the link dropped (a locked phone loses it: 2026-11-29 test):
   * reconnect by reloading the page; the seat token takes the same seat back if the TV still holds it.
   */
  private readonly hidden = () => {
    if (document.hidden) { this.sendQuiet(); return; }
    if (this.error || this.transport.status === "closed") { Log.info("net", "PAD_RECONNECT (back on the page, link was down)"); location.reload(); }
  };
  /** The page is going away (tab closed, browser left): say goodbye so the TV frees the seat now, not on a timeout. */
  private readonly leaving = () => { this.sendQuiet(); this.transport.close(); };

  constructor(private readonly code: string) {
    this.scene.background = new THREE.Color("#141416");
    const host = document.getElementById("game")!;
    this.transport = shell.params.has("local-link") ? new LocalGuest((m) => this.receive(m)) : new PeerGuest((m) => this.receive(m));
    this.hud = new YeetHud(host, TUNING.weaponOrder, { pad: true });
    this.touch = new TouchControls(host, () => {}, shell.params.has("debug"));
    this.hud.setTouch((i) => (this.slotTap = i));
    shell.touchSettings = () => this.touch.openSettings();
    this.style.textContent = CSS; document.head.append(this.style);
    this.card.className = "pw"; document.body.append(this.card);
    document.addEventListener("visibilitychange", this.hidden);
    window.addEventListener("pagehide", this.leaving);
    Log.info("net", `PAD_JOINING ${code}${shell.params.has("local-link") ? " (local link)" : ""}`);
  }

  resize(aspect: number): void { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  update(dt: number): void {
    if (!this.joinSent && this.transport.status === "open") {
      this.joinSent = true;
      this.transport.send({ t: "join", code: this.code, profile: localProfile(), seat: seatToken(this.code) });
    }
    if (this.transport.status === "closed" && !this.error) this.error = this.transport.failReason || "Lost the TV.";
    if (this.slot < 0 && !this.error) this.joinFrame();
    this.readTouch();
    const me = this.me();
    if (me && this.slot >= 0) {
      this.acc = Math.min(0.25, this.acc + dt);
      while (this.acc >= TUNING.step) { this.acc -= TUNING.step; this.transport.queue(this.stepInput()); }
      this.transport.flush();
      this.drawHud(dt, me);
    } else this.hud.setVisible(false);
    this.drawCard();
  }

  /**
   * Still joining: the stage in words, and give up after JOIN_TIMEOUT_MS with advice instead of hanging (the
   * 2026-11-29 Fire TV test sat on "Joining TV" forever: the direct link to the TV never opened).
   */
  private joinFrame(): void {
    const progress = this.transport.joinProgress?.() ?? { brokerOpen: this.transport.status === "open" };
    const s = joinStage({ ...progress, elapsedMs: performance.now() - this.started });
    this.stage = progress.ice ? `${s.text} (link: ${progress.ice})` : s.text;
    if (s.failed) {
      this.error = s.text.replace("host's game", "TV");
      Log.warn("net", `PAD_JOIN_FAILED ${this.code}: ${JSON.stringify(progress)}`);
    }
  }

  /** The thumbs this frame: look turns into look deltas now; presses wait in carry for the next step. */
  private readTouch(): void {
    const t = (this.tf = this.touch.take());
    const me = this.me();
    const aim = this.aiming() && me ? TUNING.aim.fov[me.weapon] : TUNING.aim.hipFov;
    const half = (deg: number) => Math.tan((deg * Math.PI) / 360);
    const zoom = half(aim) / half(TUNING.aim.hipFov); // look speed follows the zoom the TV shows
    const c = this.carry;
    c.dYaw += (-t.dx * TUNING.mouseSensitivity + t.gyroYaw) * zoom;
    c.dPitch += (-t.dy * TUNING.mouseSensitivity * (shell.settings.input.invert_y ? -1 : 1) + t.gyroPitch) * zoom;
    c.jump ||= t.jump; c.firePressed ||= t.firePressed; c.reload ||= t.reload; c.heal ||= !!t.heal; c.slash ||= t.slash;
    if (this.slotTap >= 0) { c.select = this.slotTap; this.slotTap = -1; }
    if (me) this.touch.holdMove(me.stance || me.hook >= 0);
    if (me) this.touch.setZoneFires(me.weapon === "copter");
    if (t.pause && shell.top?.gameplay) { this.touch.letGo(); this.sendQuiet(); shell.pauseGame(); }
  }

  private aiming(): boolean { return !!this.tf?.aimHeld; }

  private stepInput(): NetInput {
    const t = this.tf, c = this.carry;
    const input: NetInput = { ...NO_INPUT, round: this.latest?.round ?? 1, seq: ++this.seq, dYaw: c.dYaw, dPitch: c.dPitch,
      moveX: t?.moveX ?? 0, moveZ: t?.moveZ ?? 0, sprint: !!t?.sprint, fireHeld: !!t?.fireHeld, aiming: this.aiming(),
      slashHeld: !!t?.slashHeld, touch: true, jump: c.jump, firePressed: c.firePressed, reload: c.reload, heal: c.heal,
      slash: c.slash, spawn: c.spawn, select: c.select };
    this.carry = { jump: false, firePressed: false, reload: false, heal: false, slash: false, spawn: false, select: -1, dYaw: 0, dPitch: 0 };
    return input;
  }

  /** One empty input, sent now: the room repeats the last one it has, and a held trigger must not keep firing. */
  private sendQuiet(): void {
    if (this.slot < 0) return;
    const quiet: NetInput = { ...(NO_INPUT as YeetInput), round: this.latest?.round ?? 1, seq: ++this.seq, dYaw: 0, dPitch: 0, touch: true };
    this.transport.queue(quiet); this.transport.flush();
  }

  private receive(m: ServerMsg): void {
    if (m.t === "error") { this.error = m.reason; return; }
    if (m.t === "joined") {
      this.slot = m.slot; this.options = roomOptions(m.options ?? {});
      this.sim = new YeetSim(TUNING, roomLevel(this.options), this.options.capacity);
      Log.info("net", `PAD_JOINED ${m.code} slot=${m.slot}`);
      return;
    }
    if (m.t !== "snap" || !this.sim) return;
    this.latest = m; this.sim.importState(m.state);
    for (const e of m.events) this.event(e);
  }

  private event(e: TaggedEvent): void {
    if (e.type === "pvpHit" && e.target === this.slot) navigator.vibrate?.(35);
    if (e.type === "pvpHit" && e.by === this.slot) this.hud.hitMarker();
    if (e.type === "pvpDown" && e.by === this.slot) this.hud.pop("KNOCKOUT!", true);
    if (e.type === "pvpDown" && e.target === this.slot) navigator.vibrate?.([60, 40, 120]);
    if (e.p !== this.slot) return;
    if (e.type === "pickup") this.hud.feedNote(`PICKED UP · ${TUNING.weapons[e.weapon].name}`);
    if (e.type === "healthPack") this.hud.notice("TAP + TO HEAL");
    if (e.type === "heal") this.hud.notice(`+${Math.round(e.amount)} HEALTH`);
  }

  private me() { return this.sim && this.slot >= 0 ? this.sim.players[this.slot] : null; }

  private drawHud(dt: number, p: NonNullable<ReturnType<PadWorld["me"]>>): void {
    const down = p.dead > 0;
    this.hud.setVisible(!down);
    this.touch.setHealth(p.healthUses, p.healing, p.healCooldown, p.hp >= TUNING.player.hp, !this.sim!.level.infiniteHp);
    this.hud.update(dt, {
      weapon: TUNING.weaponOrder.indexOf(p.weapon), heat: p.heat / TUNING.copter.heatMax, overheated: p.overheated,
      showHeat: p.weapon === "copter" || p.heat > 0, speed: 0, stunned: false, locked: true, autoplay: false, rush: 0,
      reduceMotion: shell.settings.access.reduce_motion, scoped: false, owned: TUNING.weaponOrder.map((w) => p.owned.includes(w)),
      hp: this.sim!.level.infiniteHp ? null : p.hp / TUNING.player.hp, banner: "", kos: null, level: "",
      stamina: p.stamina / TUNING.sprint.stamina, winded: p.winded, tumbling: false, ammo: p.mag[firearmId(p.weapon)],
      magSize: TUNING.weapons[firearmId(p.weapon)].mag, reload: p.reloading > 0 ? p.reloading / TUNING.weapons[firearmId(p.weapon)].reload : 0,
      extra: shieldStatus(p) + (p.weapon === "axe" ? `GRENADES ${p.axeGrenades}/${TUNING.axe.grenadeMag}` : ""),
      heal: { uses: p.healthUses, max: TUNING.supplies.healthUses, applying: p.healing, cooldown: p.healCooldown },
      mags: TUNING.weaponOrder.map((w) => p.mag[firearmId(w)]),
    });
  }

  /**
   * The card in the middle of the phone, pseudocode:
   *   error          -> the reason and BACK
   *   not joined yet -> "Joining TV ABCD"
   *   joined         -> P2 in your colour, your name, which view is yours on the TV, then by state:
   *                     knocked out -> SPAWN (counts down until it unlocks) and the operator arrows
   *                     warm-up     -> captain: START once 2+ phones are in; others: waiting for the captain
   *                     finished    -> captain: REMATCH; others: waiting
   * Rebuilt only when what it shows changes (buttons must survive a tap).
   */
  private drawCard(): void {
    const snap = this.latest, p = this.me();
    const profile = snap?.profiles?.[this.slot] ?? localProfile();
    const views = snap ? tvViewSlots(snap.present) : [];
    const humans = snap ? snap.present.filter(Boolean).length : 0;
    const captain = snap ? snap.owner === this.slot : false;
    const phase = snap?.match?.phase ?? "waiting";
    const down = !!p && p.dead > 0 && p.dead <= TUNING.player.respawnAuto && p.sharkT === 0;
    const rv = down && p ? respawnView(downFor(p, TUNING), TUNING.player, false) : null;
    const state = this.error ? `e|${this.error}` : this.slot < 0 ? `joining|${this.stage}`
      : down ? `down|${rv!.locked}|${rv!.seconds}|${profile.operator}`
      : phase === "waiting" && !this.options?.botFill ? `wait|${captain}|${humans >= 2}` : phase === "finished" ? `fin|${captain}` : "play";
    const key = `${state}|${this.slot}|${views.indexOf(this.slot)}|${views.length}|${profile.name}`;
    if (key === this.cardKey) return;
    this.cardKey = key;
    this.card.replaceChildren();
    const add = (cls: string, text: string) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; this.card.append(d); return d; };
    const button = (text: string, action: () => void, cls = "", parent: HTMLElement = this.card) => {
      const b = document.createElement("button"); b.textContent = text; b.className = cls;
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); action(); });
      parent.append(b); return b;
    };
    if (this.error) {
      add("msg", this.error);
      const row = document.createElement("div"); row.className = "row"; this.card.append(row);
      button("Try again", () => location.reload(), "go", row);
      button("Back", () => shell.quitToTitle(), "", row);
      return;
    }
    if (this.slot < 0) { add("where", `Joining TV ${this.code}...`); add("msg", this.stage); return; }
    this.card.style.setProperty("--seat", SEAT_COLORS[this.slot % SEAT_COLORS.length]);
    add("seat", `P${this.slot + 1}`);
    add("who", profile.name);
    add("where", `Your view on the TV: ${seatName(views.indexOf(this.slot), views.length)}`);
    if (down && rv) {
      button(rv.locked ? `SPAWN ${rv.seconds}` : "SPAWN", () => { this.carry.spawn = true; }, "go").disabled = rv.locked;
      const row = document.createElement("div"); row.className = "row"; this.card.append(row);
      button("◀", () => this.stepOperator(profile, -1), "arrow", row);
      const name = document.createElement("div"); name.className = "who"; name.textContent = OPERATORS[profile.operator].name; row.append(name);
      button("▶", () => this.stepOperator(profile, 1), "arrow", row);
    } else if (state.startsWith("wait")) {
      if (captain && humans >= 2) button("START MATCH", () => this.transport.send({ t: "start" }), "go");
      else add("msg", captain ? "Warm-up · waiting for a second phone" : `Warm-up · ${snap?.profiles?.[snap.owner ?? 0]?.name ?? "the captain"} starts the match`);
    } else if (state.startsWith("fin")) {
      if (captain) button("REMATCH", () => this.transport.send({ t: "rematch" }), "go");
      else add("msg", "Match over · the captain starts the rematch");
    } else add("msg", "Look at the TV");
  }

  /** Knocked out: the arrows step your operator; the TV shows it on your next spawn (and it is saved here). */
  private stepOperator(cur: PlayerProfile, d: number): void {
    const ids = Object.keys(OPERATORS) as PlayerProfile["operator"][];
    const next = { ...cur, operator: ids[(ids.indexOf(cur.operator) + d + ids.length) % ids.length] };
    saveProfile(next);
    this.transport.send({ t: "profile", profile: next });
  }

  dispose(): void {
    this.sendQuiet();
    document.removeEventListener("visibilitychange", this.hidden);
    window.removeEventListener("pagehide", this.leaving);
    this.transport.close(); this.touch.dispose(); this.hud.dispose(); this.card.remove(); this.style.remove();
  }
}

// ---------------------------------------------------------------------------
// End of PadWorld.ts
// ---------------------------------------------------------------------------
