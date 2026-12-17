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
import { TUNING, firearmId, weaponInputSlot } from "../core/yeet/tuning";
import { shieldStatus } from "../core/yeet/equipment";
import { respawnView } from "../core/yeet/respawnView";
import { roomLevel, roomOptions, type RoomOptions } from "../net/roomOptions";
import { cleanCode, type NetInput, type ServerMsg, type Snapshot } from "../net/protocol";
import { seatName, tvViewSlots } from "../net/tvCouch";
import { OPERATORS, stepOperator as nextOperator, type PlayerProfile } from "../net/profile";
import { PeerGuest } from "./net/peerLink";
import { ownViewLink, viewChoice } from "./net/roomPresentation";
import { LocalGuest } from "./net/localLink";
import type { Transport } from "./net/transport";
import { joinStage } from "../net/joinStatus";
import { TouchControls, type TouchFrame } from "./touchControls";
import { YeetHud } from "./yeet/hud";
import { localProfile, saveProfile } from "./playerProfile";
import { readAuto, writeAuto } from "./respawnScreen";
import type { World } from "./threeHost";
import { planShakeMove, ShakeRunner, type ShakeDir } from "../core/yeet/shake";
import { anglesTo, pickTarget, turnToward } from "../core/yeet/aimAssist";
import { rayArena } from "../core/yeet/arena";
import { len, normalize, vec, type Vec3 } from "../core/yeet/vec";
import { PIVOT } from "./yeet/figures";
import { IdleBanner } from "./net/idleBanner";

const SEAT_COLORS = ["#1e88e5", "#fb8c00", "#e53935", "#43a047", "#8e24aa", "#fdd835", "#00acc1", "#d81b60"];

/** This tab's seat token for a TV room (kept across reloads of the tab, not shared with other tabs). */
function seatToken(code: string): string {
  const key = `yeet-tv-seat:${code}`;
  try {
    const old = sessionStorage.getItem(key);
    if (old) return old;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
    sessionStorage.setItem(key, token);
    return token;
  } catch {
    return ""; // private mode with storage blocked: no reclaim, a rejoin takes a fresh seat
  }
}

/** Stunned, tumbling or down: no shake move (sim.helpless is about player 1; this is about this phone's player). */
const helpless = (p: { stun: number; tumbling: number; dead: number }): boolean => p.stun > 0 || p.tumbling > 0 || p.dead > 0;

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
.pw .lobby-head { font-size: calc(44px * var(--tk)); }
.pw .party { display: grid; gap: 2px; padding: 6px 14px; background: rgba(20, 20, 22, .82); min-width: 16em; }
.pw .party .member { font: 500 calc(20px * var(--tk))/1.1 Teko, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
.pw input.name { pointer-events: auto; font: 500 calc(22px * var(--tk))/1 Teko, sans-serif; width: 11em; padding: 8px 10px 6px;
  background: #141416; color: #e8dcc4; border: 1px solid #e8dcc4; }
.pw button.menu { position: fixed; top: calc(8px + env(safe-area-inset-top, 0px)); left: 50%; transform: translateX(-50%);
  font-size: calc(16px * var(--tk)); padding: 8px 18px 6px; }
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
  /** "Move or you'll be removed" before the TV drops this idle phone (idlePolicy.ts). */
  private readonly idleBanner = new IdleBanner();
  private seq = 0;
  private acc = 0;
  private tf: TouchFrame | null = null;
  private frameDt = 0;
  /** One-shot presses gathered between steps, so a tap shorter than a step still counts. */
  private carry = { jump: false, firePressed: false, reload: false, heal: false, slash: false, guardShake: false, spawn: false, select: -1, dYaw: 0, dPitch: 0 };
  private slotTap = -1;
  /** Shake moves (shake.ts), run here on the phone's copy of the match, as YeetWorld runs them in single player. */
  private readonly shakeRun = new ShakeRunner();
  /** Auto-spawn (this device's setting, shared with single player): SPAWN presses itself once it unlocks. */
  private auto = readAuto();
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
    this.touch = new TouchControls(host, () => {}, shell.params.has("debug"), false, true);
    this.hud.setTouch((i) => (this.slotTap = i));
    shell.touchSettings = () => this.touch.openSettings();
    this.style.textContent = CSS; document.head.append(this.style);
    this.card.className = "pw"; document.body.append(this.card);
    document.addEventListener("visibilitychange", this.hidden);
    window.addEventListener("pagehide", this.leaving);
    Log.info("net", `PAD_JOINING ${code}${shell.params.has("local-link") ? " (local link)" : ""}`);
  }

  resize(aspect: number): void { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  readonly liveWhilePaused = true;

  onlineMenu(): import("../shell/host").OnlineMenu | null {
    const view = this.latest?.localView;
    if (!view && !this.latest?.localWaiting) return null;
    const room = view?.room;
    // "My device" or "Both": leave the shared screen's controller seat and join its match as this phone
    const preferences = room ? document.createElement("div") : undefined;
    if (preferences) {
      preferences.className = "room-prefs";
      preferences.append(viewChoice("shared", () => {}, (v) => { if (v !== "shared") location.assign(ownViewLink(room!, v)); }));
    }
    return { room: "", invite: "", preferences };
  }

  onPause(): void {
    this.touch.letGo();
    this.tf = null;
    this.slotTap = -1;
    this.shakeRun.stop();
    this.carry = { jump: false, firePressed: false, reload: false, heal: false, slash: false, guardShake: false, spawn: false, select: -1, dYaw: 0, dPitch: 0 };
    this.sendQuiet();
  }

  update(dt: number, menuOpen = false): void {
    if (!this.joinSent && this.transport.status === "open") {
      this.joinSent = true;
      this.transport.send({ t: "join", code: this.code, profile: localProfile(), seat: seatToken(this.code) });
    }
    if (this.transport.status === "closed" && !this.error) this.error = this.transport.failReason || "Lost the TV.";
    if (this.slot < 0 && !this.error && !this.askingHost) this.joinFrame();
    this.frameDt = dt;
    if (!menuOpen) this.readTouch();
    const me = this.me();
    if (me && this.slot >= 0) {
      this.acc = Math.min(0.25, this.acc + dt);
      while (this.acc >= TUNING.step) { this.acc -= TUNING.step; this.transport.queue(this.stepInput()); }
      this.transport.flush();
      if (this.latest?.localWaiting || this.betweenMatches) this.hud.setVisible(false);
      else this.drawHud(dt, me);
    } else this.hud.setVisible(false);
    // between matches the card is a party lobby: the fight controls would cover it
    const lobby = this.betweenMatches;
    if (lobby !== this.lobbyShown) { this.lobbyShown = lobby; this.touch.setShown(!lobby); }
    this.drawCard();
  }

  /**
   * Still joining: the stage in words, and give up after JOIN_TIMEOUT_MS with advice instead of hanging (the
   * 2026-11-29 Fire TV test sat on "Joining TV" forever: the direct link to the TV never opened).
   */
  /** Set while the shared screen's host has not answered this phone's join yet (their Allow / Deny). */
  private askingHost = "";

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
    if (me && t.shake) {
      if (me.weapon === "shield" || me.weapon === "grenade" && me.owned.includes("shield")) c.guardShake = true;
      else this.startShake(t.shake, me);
    }
    if (me && helpless(me)) this.shakeRun.stop();
    this.shakeRun.update(this.frameDt);
    const endLock = t.firePressed && !this.shakeRun.active && this.shakeRun.locking > 0; // your shot ends the lock-on
    const goal = me ? this.shakeRun.look() : null;
    if (me && goal) { const turn = this.shakeTurn(goal, me); if (turn) { c.dYaw += turn[0]; c.dPitch += turn[1]; } }
    if (endLock) this.shakeRun.cancelLock();
    if (me) this.touch.holdMove(me.stance || me.hook >= 0);
    if (me) this.touch.setZoneFires(me.weapon === "copter");
    if (t.pause && shell.top?.gameplay) { this.touch.letGo(); this.sendQuiet(); shell.pauseGame(); }
  }

  private aiming(): boolean { return !!this.tf?.aimHeld; }

  private stepInput(): NetInput {
    const t = this.tf, c = this.carry, me = this.me();
    const shaken = me ? this.shakeRun.step(TUNING.step, me) : null; // a shake move's controls over yours
    const input: NetInput = { ...NO_INPUT, round: this.latest?.round ?? 1, seq: ++this.seq, dYaw: c.dYaw, dPitch: c.dPitch,
      moveX: t?.moveX ?? 0, moveZ: t?.moveZ ?? 0, sprint: !!t?.sprint, fireHeld: !!t?.fireHeld, aiming: this.aiming(),
      slashHeld: !!t?.slashHeld, touch: true, jump: c.jump, firePressed: c.firePressed, reload: c.reload, heal: c.heal,
      slash: c.slash, guardShake: c.guardShake, spawn: c.spawn, select: weaponInputSlot(c.select), ...(shaken ?? {}) };
    this.carry = { jump: false, firePressed: false, reload: false, heal: false, slash: false, guardShake: false, spawn: false, select: -1, dYaw: 0, dPitch: 0 };
    return input;
  }

  /** The other living players as the TV draws them (chest height), and a clear-line check from my eye. */
  private targets(me: NonNullable<ReturnType<PadWorld["me"]>>): { eye: Vec3; targets: Vec3[]; visible: (i: number) => boolean } {
    const sim = this.sim!, active = this.latest?.active ?? this.latest?.present ?? [];
    const eye = { x: me.pos.x, y: me.pos.y + TUNING.player.eyeHeight, z: me.pos.z };
    const targets = sim.players.flatMap((p, j) => j !== this.slot && active[j] && p.dead === 0 && !p.swallowed ? [{ x: p.pos.x, y: p.pos.y + PIVOT, z: p.pos.z }] : []);
    const visible = (i: number) => {
      const p = targets[i], d = vec(p.x - eye.x, p.y - eye.y, p.z - eye.z), dist = len(d);
      return rayArena(sim.arena, eye, normalize(d), dist) >= dist - 0.4;
    };
    return { eye, targets, visible };
  }

  /** A shake: the move it makes with the gun in hand. Reaper's Kick checks for someone in hook range first. */
  private startShake(dir: ShakeDir, me: NonNullable<ReturnType<PadWorld["me"]>>): void {
    if (this.shakeRun.active || helpless(me)) return;
    let reapInRange = false, reapDash = 0;
    if (me.weapon === "reaper") {
      const h = TUNING.reaper.hook, reach = h.range + TUNING.player.halfWidth;
      const { targets, visible } = this.targets(me);
      let best = Infinity;
      targets.forEach((p, i) => { const flat = Math.hypot(p.x - me.pos.x, p.z - me.pos.z); if (Math.abs(p.y - (me.pos.y + PIVOT)) < 1.9 && visible(i)) best = Math.min(best, flat); });
      reapInRange = best <= reach + TUNING.touch.shake.reapReach;
      if (reapInRange && best > reach - 0.5) reapDash = (best - reach + 0.5) / TUNING.sprint.speed;
    }
    const move = planShakeMove(me.weapon, dir, { reapInRange, reapDash }, TUNING);
    if (!move) return;
    this.shakeRun.start(move);
    Log.debug("touch", `pad shake ${dir}: ${move.name}`);
  }

  /** This frame's turn toward a shake move's look goal (homing in, the lock-on, the down shake's dip). */
  private shakeTurn(goal: NonNullable<ReturnType<ShakeRunner["look"]>>, me: NonNullable<ReturnType<PadWorld["me"]>>): [number, number] | null {
    const s = TUNING.touch.shake, dt = this.frameDt;
    if (goal.kind === "pitch") { const t = turnToward(me.yaw, me.pitch, { yaw: me.yaw, pitch: goal.pitch }, s.homeRate * dt); return [t.dYaw, t.dPitch]; }
    const { eye, targets, visible } = this.targets(me);
    const i = pickTarget(eye, me.yaw, me.pitch, targets, visible, s.homeCone, s.homeRange);
    if (i < 0) return null;
    const t = turnToward(me.yaw, me.pitch, anglesTo(eye, targets[i]), (this.shakeRun.active ? s.homeRate : s.lockRate) * dt);
    return [t.dYaw, t.dPitch];
  }

  /** One empty input, sent now: the room repeats the last one it has, and a held trigger must not keep firing. */
  private sendQuiet(): void {
    if (this.slot < 0) return;
    const quiet: NetInput = { ...(NO_INPUT as YeetInput), round: this.latest?.round ?? 1, seq: ++this.seq, dYaw: 0, dPitch: 0, touch: true };
    this.transport.queue(quiet); this.transport.flush();
  }

  private receive(m: ServerMsg): void {
    if (m.t === "error") { this.error = m.reason; return; }
    // the TV's host decides (couchGuard.ts): no join timeout while the question is on their screen
    if (m.t === "pending") { this.askingHost = m.reason; this.stage = m.reason; return; }
    if (m.t === "kicked") { this.error = m.reason; this.idleBanner.update(undefined, -1); return; }
    if (m.t === "joined") {
      this.latest = null;
      this.slot = m.slot; this.options = roomOptions(m.options ?? {});
      this.sim = new YeetSim(TUNING, roomLevel(this.options), this.options.capacity);
      Log.info("net", `PAD_JOINED ${m.code} slot=${m.slot}`);
      return;
    }
    if (m.t === "round") {
      // the captain changed map or rules: a fresh copy of the new level (snapshots of the old one no longer fit)
      this.options = roomOptions(m.options); this.latest = null;
      this.sim = new YeetSim(TUNING, roomLevel(this.options), this.options.capacity);
      Log.info("net", `PAD_ROUND ${m.round} ${this.options.level}`);
      return;
    }
    if (m.t !== "snap" || !this.sim) return;
    this.idleBanner.update(m.afk, this.slot);
    this.latest = m; this.sim.importState(m.state);
    for (const e of m.events) this.event(e);
  }

  private event(e: TaggedEvent): void {
    if (e.type === "pvpHit" && e.target === this.slot) navigator.vibrate?.(35);
    if (e.type === "pvpHit" && e.by === this.slot) this.hud.hitMarker();
    if (e.type === "shieldBash" && e.charged && (e.p === this.slot || e.victims.includes(this.slot))) this.hud.pop("BASHED!", true);
    if (e.type === "pvpHit" && e.by === this.slot && e.headshot) this.hud.pop("HEADSHOT", true);
    if (e.type === "pvpDown" && e.by === this.slot && !e.headshot) this.hud.pop("KNOCKOUT!", true);
    if (e.type === "pvpDown" && e.target === this.slot) navigator.vibrate?.([60, 40, 120]);
    if (e.p !== this.slot) return;
    if (e.type === "pickup") this.hud.feedNote(`PICKED UP · ${TUNING.weapons[e.weapon].name}`);
    if (e.type === "healthPack") this.hud.notice("TAP + TO HEAL");
    if (e.type === "grenadePrimed") this.hud.notice(shell.i18n.t("hud.grenadePrimed"));
    if (e.type === "heal") this.hud.notice(e.ringOut ? `−${Math.round(e.amount)}% DAMAGE` : `+${Math.round(e.amount)} HEALTH`);
  }

  private me() { return this.sim && this.slot >= 0 ? this.sim.players[this.slot] : null; }

  private drawHud(dt: number, p: NonNullable<ReturnType<PadWorld["me"]>>): void {
    const down = p.dead > 0;
    this.hud.setVisible(!down);
    if (p.grenadeCook === undefined) this.hud.clearNotice(shell.i18n.t("hud.grenadePrimed"));
    const ringOut = this.options?.mode === "ringout";
    this.touch.setHealth(p.healthUses, p.healing, p.healCooldown, ringOut ? p.damage <= 0 : p.hp >= TUNING.player.hp, ringOut || !this.sim!.level.infiniteHp);
    this.hud.update(dt, {
      weapon: TUNING.weaponOrder.indexOf(p.weapon), heat: p.heat / TUNING.copter.heatMax, overheated: p.overheated,
      showHeat: p.weapon === "copter" || p.heat > 0, speed: 0, stunned: false, locked: true, autoplay: false, rush: 0,
      reduceMotion: shell.settings.access.reduce_motion, scoped: false, owned: TUNING.weaponOrder.map((w) => p.owned.includes(w)),
      damagePercent: this.options?.mode === "ringout" ? p.damage : undefined,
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
    const viewIndex = snap?.localView?.index ?? views.indexOf(this.slot);
    const viewCount = snap?.localView?.count ?? views.length;
    const humans = snap ? snap.present.filter(Boolean).length : 0;
    const captain = snap ? snap.owner === this.slot : false;
    const phase = snap?.localWaiting ? "waiting" : snap?.match?.phase ?? "waiting";
    const down = !snap?.localWaiting && !!p && p.dead > 0 && p.dead <= TUNING.player.respawnAuto && p.sharkT === 0;
    const rv = down && p ? respawnView(downFor(p, TUNING), TUNING.player, false) : null;
    if (down && rv && !rv.locked && this.auto) this.carry.spawn = true;
    const state = this.error ? `e|${this.error}` : this.slot < 0 ? `joining|${this.stage}`
      : down ? `down|${rv!.locked}|${rv!.seconds}|${profile.operator}`
      : phase === "waiting" ? `wait|${captain}|${humans >= 2}|${profile.operator}`
      : phase === "finished" ? `fin|${captain}|${Math.ceil(snap?.match?.nextRoundIn ?? -1)}|${profile.operator}|${JSON.stringify(this.party(snap))}` : "play";
    const key = `${snap?.localWaiting ?? ""}|${state}|${this.slot}|${viewIndex}|${viewCount}|${profile.name}|${captain}`;
    if (key === this.cardKey) return;
    // typing a name: the countdown must not rebuild the card (and drop the keyboard) under the player's thumb
    if (this.card.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return;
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
    if (state.startsWith("fin")) { this.drawLobby(snap, profile, captain, add, button); return; }
    if (captain) button("MENU", () => void this.openMenu(), "menu");
    add("seat", `P${this.slot + 1}`);
    add("who", profile.name);
    if (!snap?.localWaiting) add("where", `Your view on the shared screen: ${seatName(viewIndex, viewCount)}`);
    if (down && rv) {
      button(rv.locked ? `SPAWN ${rv.seconds}` : "SPAWN", () => { this.carry.spawn = true; }, "go").disabled = rv.locked;
      button(`${shell.i18n.t("mk.autospawn")} · ${shell.i18n.t(this.auto ? "opt.on" : "opt.off")}`, () => { this.auto = !this.auto; writeAuto(this.auto); this.cardKey = ""; }, "auto");
      const row = document.createElement("div"); row.className = "row"; this.card.append(row);
      button("◀", () => this.stepOperator(profile, -1), "arrow", row);
      const name = document.createElement("div"); name.className = "who"; name.textContent = OPERATORS[profile.operator].name; row.append(name);
      button("▶", () => this.stepOperator(profile, 1), "arrow", row);
    } else if (state.startsWith("wait")) {
      const row = document.createElement("div"); row.className = "row"; this.card.append(row);
      button("◀", () => this.stepOperator(profile, -1), "arrow", row);
      const operator = document.createElement("div");
      operator.textContent = OPERATORS[profile.operator].name;
      row.append(operator);
      button("▶", () => this.stepOperator(profile, 1), "arrow", row);
      if (captain && humans >= 2) button("START MATCH", () => this.transport.send({ t: "start" }), "go");
      else add("msg", snap?.localWaiting ?? (captain ? "Waiting for the match to start" : `Warm-up · ${snap?.profiles?.[snap.owner ?? 0]?.name ?? "the captain"} starts the match`));
    } else if (state.startsWith("fin")) this.drawLobby(snap, profile, captain, add, button);
    else add("msg", "Look at the shared screen");
  }

  /**
   * The captain's menu: the TV room setup (map, mode, goal, bots), opened over the controls. GO sends the choices
   * to the TV (Room.reconfigure there); everyone stays connected and the TV rebuilds on the new map.
   * Loaded when tapped: the menus import this file, so a static import would be a cycle.
   */
  private async openMenu(): Promise<void> {
    this.sendQuiet(); this.touch.letGo();
    const { roomSetup } = await import("../shell/iconMenus");
    shell.push(roomSetup(shell, "tv", 2, (options) => {
      this.transport.send({ t: "setup", options });
      shell.back();
    }, this.options ?? undefined));
  }

  private lobbyShown = false;
  /** The name this phone last saved, until the room's roster carries it. */
  private sentName: string | null = null;
  /** A finished match on a split screen or TV, waiting for the next: the phone shows its party lobby. */
  private get betweenMatches(): boolean {
    return this.slot >= 0 && !this.error && !this.latest?.localWaiting && this.latest?.match?.phase === "finished";
  }

  /** Who to list in the lobby: the split screen's party when the host sends it, else every human in the match. */
  private party(snap: Snapshot | null): { name: string; operator: PlayerProfile["operator"] }[] {
    if (snap?.localView?.party) return snap.localView.party;
    return (snap?.profiles ?? []).filter((_, s) => snap?.present[s]);
  }

  /**
   * Between matches (playtest 2026-12-08: the phone dropped out instead): a party lobby, pseudocode:
   *   MATCH OVER, the countdown to the next match (or who starts it), the party on this screen with their operators,
   *   your name (type and SAVE) and operator (arrows); both reach the room at once and are saved on this phone
   */
  private drawLobby(snap: Snapshot | null, profile: PlayerProfile, captain: boolean,
    add: (cls: string, text: string) => HTMLDivElement, button: (text: string, action: () => void, cls?: string, parent?: HTMLElement) => HTMLButtonElement): void {
    add("seat lobby-head", "MATCH OVER");
    const next = snap?.match?.nextRoundIn;
    if (next !== undefined) add("msg", next > 0 ? `Next match in ${Math.ceil(next)} s` : "Next match loading...");
    else if (captain) button("REMATCH", () => this.transport.send({ t: "rematch" }), "go");
    else add("msg", "Waiting for the next match");
    const list = document.createElement("div"); list.className = "party"; this.card.append(list);
    for (const member of this.party(snap)) {
      const row = document.createElement("div"); row.className = "member";
      row.textContent = `${member.name} · ${OPERATORS[member.operator]?.name ?? ""}`;
      list.append(row);
    }
    const nameRow = document.createElement("div"); nameRow.className = "row"; this.card.append(nameRow);
    const input = document.createElement("input");
    input.className = "name"; input.maxLength = 20; input.value = this.sentName ?? profile.name; input.setAttribute("aria-label", "Your name");
    const save = () => {
      const name = input.value.trim();
      if (!name || name === profile.name) { input.blur(); return; }
      const next = { ...profile, name };
      saveProfile(next);
      this.sentName = name;
      this.transport.send({ t: "profile", profile: next });
      input.blur(); this.cardKey = "";
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
    nameRow.append(input);
    button("SAVE", save, "", nameRow);
    const opRow = document.createElement("div"); opRow.className = "row"; this.card.append(opRow);
    button("◀", () => this.stepOperator(profile, -1), "arrow", opRow);
    const op = document.createElement("div"); op.className = "who"; op.textContent = OPERATORS[profile.operator].name; opRow.append(op);
    button("▶", () => this.stepOperator(profile, 1), "arrow", opRow);
  }

  /** Knocked out: the arrows step your operator; the TV shows it on your next spawn (and it is saved here). */
  private stepOperator(cur: PlayerProfile, d: number): void {
    // a name saved a moment ago may not be in the snapshot yet (the room spaces renames): send it, not the old one
    if (this.sentName && cur.name === this.sentName) this.sentName = null;
    const next = { ...cur, name: this.sentName ?? cur.name, operator: nextOperator(cur.operator, d) };
    saveProfile(next);
    this.transport.send({ t: "profile", profile: next });
  }

  dispose(): void {
    this.sendQuiet();
    document.removeEventListener("visibilitychange", this.hidden);
    window.removeEventListener("pagehide", this.leaving);
    this.transport.close(); this.touch.dispose(); this.hud.dispose(); this.idleBanner.dispose(); this.card.remove(); this.style.remove();
  }
}

// ---------------------------------------------------------------------------
// End of PadWorld.ts
// ---------------------------------------------------------------------------
