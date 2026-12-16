// ---------------------------------------------------------------------------
// ArenaWorld.ts
// Purpose : The shared screen: couch split-screen on one computer, TV couch (phones as controllers) and read-only
//           online spectators. Couch and TV run one authoritative Room here; each view has its own camera, gun,
//           grenade guide and Blast Zone HUD (yeet/hud.ts in split mode, ADR 0009 look).
// Usage   : new ArenaWorld(aspect, couchSetup | tvSetup | spectatorSession)   (src/main.ts picks the source)
// Notes   : Views follow SEATS. Local couch: seats 0..n-1, fixed. TV (ADR 0010): one view per joined phone, in slot
//           order (tvCouch.ts tvViewSlots), re-laid out as phones join or leave: 1 full, 2 stacked, 3-4 in a 2x2.
//           With no phone yet the TV orbits the arena under a big join QR (arenaOverlay.ts). The TV's phones send
//           inputs through TvHost (net/tvHost.ts); each snapshot the TV takes goes back to them.
//           Snapshots (and the events in them) are taken every SNAP_EVERY steps, not every step: events reach the
//           views at most 33 ms late, and the TV's phones get the same snapshot.
//           DEBUG: ?debug logs view changes on "yeet"; ?local-link runs the TV and phones as tabs of one browser.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// Updated : 2026-11-28 with Claude (Opus 5.5, claude-opus-5-5): seats and live re-layout for TV couch, per-view
//           Blast Zone HUDs, aim zoom per view, overlay restyle (ADR 0010)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { shell } from "../shell/app";
import { getUpSeconds } from "../core/yeet/operatorMoves";
import { Shake } from "../core/shake";
import { effectiveShake } from "../core/settings";
import { Log } from "../core/log";
import { koRoll } from "../core/yeet/koRoll";
import { couchViews, splitFov, type CouchFrame } from "../core/yeet/couch";
import { YeetSim, downFor, NO_INPUT, type TaggedEvent, type YeetInput } from "../core/yeet/sim";
import { ShakeRunner } from "../core/yeet/shake";
import { vec } from "../core/yeet/vec";
import { combatAimAssist, combatShake, combatShakeLook, combatSight, sakuraComboTurn } from "./combatAssistance";
import { TUNING, firearmId } from "../core/yeet/tuning";
import { shieldStatus } from "../core/yeet/equipment";
import { buildSurroundings } from "./yeet/surroundings";
import { levelLookFor } from "../core/yeet/levelLook";
import { SceneryViews } from "./yeet/scenery";
import { Room } from "../net/room";
import { trackLocalWeaponKos } from "./weaponKos";
import { SNAP_EVERY } from "../net/protocol";
import { ChatPanel } from "./net/chatPanel";
import { roomLevel, type MatchStatus, type RoomOptions } from "../net/roomOptions";
import { joinBase, padLink, tvHasSeat, tvViewSlots, TV_MAX_LAG, TV_SEATS } from "../net/tvCouch";
import LAN_HOSTS from "virtual:lan-hosts";
import { KillcamRecorder, type ReplayClip } from "../net/highlight";
import { cycleWeapon, weaponInputSlot } from "../core/yeet/tuning";
import { CopterCamera, drawnCameraArena } from "./yeet/copterCamera";
import type { Arena } from "../core/yeet/arena";
import { displayedSeats } from "../net/roomSeats";
import { roomInvite, roomPreferences } from "./net/roomPresentation";
import { DummyViews } from "./yeet/dummyViews";
import { OnlineSplit, type SplitGuest } from "./net/onlineSplit";
import { PartySession } from "./net/partySession";
import { couchMenu, TvHost } from "./net/tvHost";
import { reportTvCode } from "./net/tvCast";
import { prepareTv, type CouchSetup } from "./couchSetup";
import { CouchControls } from "./couchControls";
import type { World } from "./threeHost";
import { buildRoom } from "./yeet/room";
import { buildProps } from "./yeet/props";
import { makeOperative, type Operative } from "./yeet/operative";
import { PIVOT } from "./yeet/figures";
import { FIRST_PERSON_GRIPS } from "./yeet/firstPersonGrips";
import { blendGrip } from "./yeet/thirdPersonGrips";
import { inputFromPlayer, weaponAnimationState } from "./yeet/operativePose";
import { Viewmodel } from "./yeet/viewmodel";
import { alignReaperScope } from "./yeet/scopedAim";
import { PickupViews } from "./yeet/pickups";
import { Effects } from "./yeet/effects";
import { YeetSound } from "./yeet/sound";
import { Barks } from "./yeet/barks";
import { MovementSounds } from "./yeet/movementSounds";
import { GunSounds } from "./yeet/gunSounds";
import { falloffDb } from "../core/soundFalloff";
import { loadVinishVfx, disposeVinishVfx } from "./yeet/vinishVfx";
import { loadTerrainTextures } from "./yeet/terrainMaterials";
import { loadMeshyArt, operativeArt, ART_WEAPONS } from "./yeet/meshyArt";
import { joinScreen } from "../shell/iconMenus";
import { captureReplayFrame } from "../net/highlight";
import { MatchReplay, followCamera } from "./yeet/matchReplay";
import { RemoteBuffer, INTERP_MS } from "./net/remote";
import { GrenadeGuide } from "./yeet/grenadeGuide";
import { YeetHud, type HudState } from "./yeet/hud";
import { renderBudget, splitScale } from "../core/quality";
import { HUD_TUNING, hitBearing } from "./yeet/hudLayout";
import { localProfile, saveProfile } from "./playerProfile";
import { CouchRespawnBadge, RespawnScreen, readAuto, writeAuto, type ScoreRow } from "./respawnScreen";
import { ArenaOverlay, BAR_ICONS, type BarButton } from "./arenaOverlay";
import { sharedCues, worstGaps, type SharedMatch } from "../core/announcerCues";
import { KillStreaks } from "../core/killStreak";
import { replaySoundNames } from "./yeet/replaySounds";
import { OPERATORS, type PlayerProfile, KIT_IDS, withKit, stepOperator } from "../net/profile";

/** A TV couch game (ADR 0010): this screen hosts the room; phones join it as controllers. */
export interface TvSetup {
  tv: true;
  options: RoomOptions;
  /** After the captain changed map or rules: the same room and phone connections carry into the rebuilt world. */
  keep?: { room: Room; host: TvHost };
}

/** Seat colours: the view's name chip and the body colour of that slot's operative. */
/** Least time between lead calls on the shared screen (seconds). */
const LEAD_VOICE_GAP = 8;
const SEAT_COLORS = ["#1e88e5", "#fb8c00", "#e53935", "#43a047", "#8e24aa", "#fdd835", "#00acc1", "#d81b60"];
const SHOT_SOUND = { pistol: "pea", shotgun: "boom", sniper: "krak", copter: "brrt", reaper: "krak", sakura: "revolver", rocket: "lob", grenade: "lob", axe: "lob", shield: "bonk" } as const;

/** One split-screen view: everything drawn for one seat. */
interface View { squeezed?: boolean; copter: CopterCamera; replay?: MatchReplay; camera: THREE.PerspectiveCamera; gun: Viewmodel; guide: GrenadeGuide; region: HTMLDivElement; hud: YeetHud; badge: CouchRespawnBadge; shake: Shake; aim: number; weapon: string; lobby: HTMLDivElement }

export class ArenaWorld implements World {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly mode: "couch" | "tv" | "spectator";
  private readonly mixed: boolean;
  private readonly onlineSplit;
  private splitGuests: SplitGuest[] = [];
  private splitInputs = new Map<PartySession, CouchFrame>();
  private showLocalQr: boolean;
  private readonly localSeats: number[] = [];
  private readonly couchSeatOptions = () => {
    const room = this.room;
    if (!room || !this.controls || this.mode !== "couch" || this.mixed) return [];
    const max = Math.min(TV_SEATS, room.options.capacity);
    return Array.from({ length: max }, (_, device) => {
      const slot = this.localSeats[device];
      const input = device === 0 && this.controls!.keyboard ? "Mouse / keyboard" : `Gamepad ${device + Number(!this.controls!.keyboard)}`;
      return {
        id: `${slot === undefined ? "add" : "remove"}-local-${device}`,
        label: `${slot === undefined ? "Add" : "Remove"} ${input}`,
        run: () => {
          if (slot === undefined) { this.addCouchSeat(device); return; }
          room.leave(slot);
          this.padMoves[slot]?.stop();
          delete this.pending[slot];
          delete this.localSeats[device];
          this.layout(this.localSeats.filter(slot => slot !== undefined));
          this.showBar();
        },
      };
    });
  };
  /** Seats a local device (the menu's Add, or a controller's A: press to join, playtest 2026-12-06). */
  private addCouchSeat(device: number): boolean {
    const room = this.room;
    if (!room || this.localSeats[device] !== undefined) return false;
    const joined = room.join(device === 0 ? localProfile() : undefined, true);
    if (joined < 0) return false;
    this.localSeats[device] = joined;
    this.layout(this.localSeats.filter(slot => slot !== undefined));
    this.showBar();
    Log.info("yeet", `COUCH_PRESS_JOIN device=${device} slot=${joined + 1}`);
    return true;
  }
  private couchLobby = false;
  private lobbyTime = 0;
  private readonly streaks = new KillStreaks();
  private lobbyStamp = "";
  private readonly padMoves: ShakeRunner[] = [];
  private readonly views: View[] = [];
  /** The slot each view shows right now (couch: fixed; TV: joined phones). */
  private slots: number[] = [];
  private readonly actors: Operative[] = [];
  private readonly dummyViews = new DummyViews(this.scene);
  private readonly room: Room | null;
  private readonly session: PartySession | null;
  private readonly tv: TvHost | null;
  private readonly sim: YeetSim;
  private readonly controls: CouchControls | null;
  private readonly hudLayer = document.createElement("div");
  private readonly overlay = new ArenaOverlay();
  private readonly cinema: MatchReplay;
  private readonly killcams = new KillcamRecorder();
  /** Each figure's head-over-heels roll (koRoll.ts). */
  private readonly rolls: number[] = [];
  private readonly sound: YeetSound;
  private readonly barks: Barks;
  private readonly moves: MovementSounds;
  private readonly gunSounds: GunSounds;
  private readonly fx: Effects;
  private readonly pickups: PickupViews;
  private readonly props: ReturnType<typeof buildProps>;
  private readonly surroundings: ReturnType<typeof buildSurroundings>;
  private readonly scenery: SceneryViews;
  private readonly roomView: ReturnType<typeof buildRoom>;
  private readonly remote = new RemoteBuffer();
  private readonly lastKiller: string[] = [];
  /** Local couch: auto-spawn per seat (X / keyboard R toggles it while knocked out; starts from this device's setting). */
  private readonly autoSpawn: boolean[] = Array(8).fill(readAuto());
  private match: MatchStatus;
  private active: boolean[];
  private replay: ReplayClip | null = null;
  private lastPhase: "waiting" | "playing" | "finished" = "waiting";
  /** The shared-screen announcer (sharedCues): the last status it compared, each seat's worst deficit. */
  private cueMatch: SharedMatch | null = null;
  private cueGaps: number[] = [];
  private leadVoiceAt = 0;
  private acc = 0;
  private seq: number[];
  private pending: CouchFrame[] = [];
  private connected: boolean[] = [];
  private finished = false;
  private highlightQueued = false;
  private target = 0;
  private overview = false;
  private spectatorYaw = Math.PI / 4;
  private spectatorPitch = .48;
  private spectatorDistance = 13;
  private spectating = false;
  private queued = false;
  private queuedProfile: PlayerProfile | null = null;
  private readonly flyKeys = new Set<string>();
  private readonly stopFlying = () => this.flyKeys.clear();
  private readonly moveSpectator = (e: PointerEvent) => {
    if (!this.canMoveSpectator() || !(e.buttons & 1)) return;
    this.spectatorYaw -= e.movementX * .005;
    this.spectatorPitch = THREE.MathUtils.clamp(this.spectatorPitch + e.movementY * .005, -1.5, 1.5);
  };
  private readonly zoomSpectator = (e: WheelEvent) => {
    if (!this.canMoveSpectator()) return;
    e.preventDefault();
    this.spectatorDistance = THREE.MathUtils.clamp(this.spectatorDistance * Math.exp(e.deltaY * .002), 2, 70);
  };
  private orbit = 0;
  private scoresHeld = false;
  /** The landing page's drop-in (warmStart.ts): the join screen over the watched match, and its claim state. */
  private readonly joinScreen: RespawnScreen | null = null;
  private claiming = false;
  private joinNote = "";
  private stopCastReport = () => {};
  private readonly count: number;
  private readonly canvas: HTMLElement;
  private readonly resumeSound = () => this.sound.resume();
  private readonly key = (e: KeyboardEvent) => {
    if (e.code === "Tab" && shell.top?.gameplay && !this.joinScreen?.visible) { e.preventDefault(); this.scoresHeld = true; return; }
    if (!this.canMoveSpectator()) return;
    if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE"].includes(e.code)) this.flyKeys.add(e.code); // the join screen uses the arrows (operator)
    if (e.repeat) return;
    if (e.code === "ArrowRight") this.cycle(1);
    if (e.code === "ArrowLeft") this.cycle(-1);
  };
  private readonly keyUp = (e: KeyboardEvent) => { this.flyKeys.delete(e.code); if (e.code === "Tab") { this.scoresHeld = false; this.overlay.board(null); } };

  constructor(aspect: number, source: CouchSetup | TvSetup | PartySession) {
    this.session = source instanceof PartySession ? source : null;
    this.queued = this.session?.waitingForSeat ?? false;
    this.onlineSplit = this.session?.split ?? null;
    this.showLocalQr = this.onlineSplit?.openQrOnEntry ?? false;
    if (this.onlineSplit) this.onlineSplit.openQrOnEntry = false;
    this.sound = new YeetSound(this.session?.dropIn === true);
    this.barks = new Barks(this.sound);
    this.moves = new MovementSounds(this.sound);
    this.gunSounds = new GunSounds(this.sound);
    this.mode = this.session ? "spectator" : "tv" in source ? "tv" : "couch";
    this.mixed = this.mode === "couch" && (source as CouchSetup).mixed === true;
    this.couchLobby = this.mixed;
    const options = source.options;
    const kept = !this.session && "tv" in source ? source.keep : undefined;
    this.room = this.session ? null : kept?.room ?? new Room(this.mode === "tv" ? "TV" : "COUCH", options);
    if (this.room) trackLocalWeaponKos(this.room, shell.store);
    this.count = source instanceof PartySession ? 0 : "tv" in source ? 0 : source.players;
    this.sim = this.room?.sim ?? new YeetSim(TUNING, roomLevel(options), options.capacity);
    this.match = this.room?.match ?? { phase: "waiting", elapsed: 0, remaining: 0, lives: [], winners: [] };
    this.active = Array(options.capacity).fill(true);
    this.seq = Array(options.capacity).fill(0);
    if (this.room && this.mixed) this.room.mixedCouch = true;
    if (this.room && this.mode === "couch" && !this.mixed) {
      for (let i = 0; i < this.count; i++) this.localSeats[i] = this.room.join(i === 0 ? localProfile() : { name: `Player ${i + 1}`, operator: withKit("navy", KIT_IDS[(i - 1) % KIT_IDS.length]) });
      shell.localSeatOptions = this.couchSeatOptions;
    }
    if (this.room && this.mode === "tv") this.room.maxLag = TV_MAX_LAG; // phones never queue more than 0.1 s of input
    this.tv = this.room && (this.mode === "tv" || this.mixed) ? kept?.host ?? new TvHost(this.room, shell.params.has("local-link")) : null;
    if (this.tv && !this.mixed) this.tv.onSetup = (slot, o) => this.captainSetup(slot, o);
    if (this.tv) { const tv = this.tv; this.stopCastReport = reportTvCode(() => tv.code); }
    this.canvas = document.querySelector("#game canvas") as HTMLElement;
    this.controls = this.onlineSplit ? new CouchControls(this.canvas, this.onlineSplit.keyboard) : this.mode === "couch" ? new CouchControls(this.canvas, (source as CouchSetup).keyboard) : null;
    const look = levelLookFor(this.sim.level.id);
    this.scene.background = new THREE.Color(look.background);
    this.scene.fog = new THREE.Fog(look.fog.colour, Math.max(90, look.fog.near), look.fog.far);
    this.scene.add(new THREE.HemisphereLight(look.hemi.sky, look.hemi.ground, look.hemi.intensity * 1.24));
    const sun = new THREE.DirectionalLight(look.sun.colour, look.sun.intensity); sun.position.set(...look.sun.position); this.scene.add(sun);
    this.roomView = buildRoom(this.sim.arena); this.scene.add(this.roomView.group);
    this.props = buildProps(this.sim.level, this.sim.explosives, this.sim.projectiles); this.scene.add(this.props.group);
    this.surroundings = buildSurroundings(this.sim.level); this.scene.add(this.surroundings.group);
    this.scenery = new SceneryViews(this.sim.level, this.sim.explosives, this.props); this.scene.add(this.scenery.group);
    this.pickups = new PickupViews(this.scene, this.sim.pickups); this.fx = new Effects(this.scene);
    this.hudLayer.style.cssText = "position:fixed;inset:var(--play-top, 0px) auto auto var(--play-left, 0px);width:var(--play-width, 100%);height:var(--play-height, 100%);pointer-events:none;z-index:5";
    document.body.append(this.hudLayer);
    const viewCount = this.mode === "tv" || this.onlineSplit ? TV_SEATS : this.mode === "couch" ? Math.min(TV_SEATS, options.capacity) : this.count;
    for (let v = 0; v < Math.max(1, viewCount); v++) this.views.push(this.makeView(aspect, v < viewCount));
    this.camera = this.views[0].camera; this.cinema = this.makeReplay(this.camera);
    this.sim.players.forEach((_, i) => {
      const op = makeOperative(SEAT_COLORS[i % SEAT_COLORS.length]);
      this.actors.push(op); this.scene.add(op.root);
    });
    if (this.onlineSplit && this.session && !this.session.watching) this.layout([this.session.slot]);
    else if (this.mode === "couch" && !this.mixed) this.layout(Array.from({ length: this.count }, (_, i) => i));
    else this.layout([]);
    if (!this.onlineSplit && this.session?.dropIn && this.session.watching) {
      this.joinScreen = new RespawnScreen(document.getElementById("game")!, {
        i18n: shell.i18n, noart: shell.params.has("noart"), join: true,
        onOperatorStep: () => this.sound.play("popin"),
        onSpectate: () => {
          this.spectating = true;
          this.session!.dropIn = false;
          this.joinScreen?.close();
          this.showBar();
        },
        onProfile: profile => { if (this.queued) this.session?.updateClaimProfile(profile); },
        onLeave: () => shell.quitToMenu(),
        onRoomCode: (code, local) => { if (!this.claiming) shell.push(joinScreen(shell, false, false, code, local)); },
        onTutorial: () => {
          if (this.claiming) return;
          shell.stopGame();
          shell.startGame("tutorial");
        },
      });
    }
    this.showBar();
    this.canvas.addEventListener("click", this.resumeSound); window.addEventListener("keydown", this.key); window.addEventListener("keyup", this.keyUp);
    if (this.session) {
      this.canvas.addEventListener("pointermove", this.moveSpectator);
      this.canvas.addEventListener("wheel", this.zoomSpectator, { passive: false });
      window.addEventListener("blur", this.stopFlying);
    }
    // spectators read the chat (the room delivers it to them) but cannot write; split screens have no chat
    const watched = this.session && !this.onlineSplit && !this.session.offline ? this.session : null;
    if (watched) this.chat = new ChatPanel({ send: () => {}, canChat: () => false, canRead: () => watched.watching && !!shell.top?.gameplay });
    this.session?.subscribe((m) => {
      if (m.t === "chat") { this.chat?.receive(m); return; }
      if (m.t === "chatNote") { this.chat?.note(m.text); return; }
      if (m.t !== "snap") return;
      this.chat?.seats(m.present);
      this.sim.importState(m.state); this.remote.push(performance.now(), m.state.players);
      this.active = m.active ?? m.present; this.match = m.match ?? this.match;
      if (m.replay !== undefined) this.replay = m.replay;
      if (this.match.phase !== "finished") this.replay = null;
      this.killcams.record(m.state.time, m.state.players, this.active, m.events, this.slots, m.held);
      for (const e of m.events) this.event(e);
      this.matchChanged();
    });
    this.resize(aspect);
  }

  /** A view's camera, gun, guide, HUD region and respawn badge (`seat`: false for the spectator's lone camera). */
  private makeView(aspect: number, seat: boolean): View {
    const camera = new THREE.PerspectiveCamera(TUNING.aim.hipFov, aspect, 0.05, 350); camera.rotation.order = "YXZ";
    this.scene.add(camera);
    const gun = new Viewmodel(); camera.add(gun.root); gun.root.visible = false;
    const guide = new GrenadeGuide(this.scene, TUNING.projectile.grenade.blast.radius);
    const region = document.createElement("div");
    region.style.cssText = "position:absolute;box-sizing:border-box;display:none;outline:1px solid #0b0b0c";
    this.hudLayer.append(region);
    const hud = new YeetHud(region, TUNING.weaponOrder, { split: true, pad: !seat });
    const badge = new CouchRespawnBadge(region, shell.i18n, this.mode === "tv" ? `${shell.i18n.t("mk.spawn")} · ${shell.i18n.t("mk.on_phone")}` : undefined);
    const lobby = document.createElement("div");
    lobby.style.cssText = "display:none;position:absolute;inset:0;place-content:center;text-align:center;background:#141416e8;color:#e8dcc4;font:600 clamp(12px,3vmin,24px) Teko,sans-serif;white-space:pre-line;padding:8px";
    region.append(lobby);
    return { camera, gun, guide, region, hud, badge, copter: new CopterCamera(),
      replay: seat ? this.makeReplay(camera, region) : undefined, shake: new Shake(), aim: 0, weapon: "", lobby };
  }

  private makeReplay(camera: THREE.PerspectiveCamera, region?: HTMLElement): MatchReplay {
    const replay = new MatchReplay(this.scene, camera, this.sim.arena, region);
    replay.onCue = (id) => this.voice(id) > 0;
    replay.onSound = (s) => { for (const name of replaySoundNames(s)) this.sound.play(name); };
    return replay;
  }

  /**
   * Puts the views where couchViews says for this many seats, pseudocode:
   *   for each view v: if v < seats -> place its region, scale its HUD for the count, forget the gun it showed
   *                    else         -> hide it (and its gun and guide)
   */
  private layout(slots: number[]): void {
    this.slots = slots;
    renderBudget.split = splitScale(slots.length, renderBudget.tier); // fewer pixels per view when the screen splits
    const rects = couchViews(slots.length);
    const k = slots.length <= 1 ? HUD_TUNING.split.one : slots.length === 2 ? HUD_TUNING.split.two : HUD_TUNING.split.four;
    this.views.forEach((view, v) => {
      const r = rects[v];
      view.region.style.display = r ? "block" : "none";
      if (r) view.region.dataset.player = String(slots[v] + 1); else delete view.region.dataset.player; // browser helpers
      if (r) Object.assign(view.region.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
      view.hud.setSplitScale(k);
      view.weapon = ""; view.aim = 0;
      if (!r) { view.gun.root.visible = false; view.guide.root.visible = false; view.badge.update(null); }
    });
    Log.debug("yeet", `views: ${slots.length ? slots.map((s) => s + 1).join(", ") : "none"}`);
  }

  async load(progress: (v: number) => void): Promise<void> {
    await this.scenery.load(shell.params.has("noart"));
    await Promise.all([loadTerrainTextures(), loadVinishVfx(), this.sound.load(progress, this.sim.level.id), loadMeshyArt(() => {}, shell.params.has("noart"), shell.params.get("art-preview"))]);
    const skin = operativeArt(); if (skin) for (const op of this.actors) op.useSkin(skin);
    this.pickups.rebuildModels();
    this.props.refreshArt();
    for (const view of this.views) { for (const id of ART_WEAPONS) view.gun.rebuildGun(id); view.gun.rebuildHealthPack(); }
    progress(1); Log.info("yeet", `YEET_LEVEL_READY ${this.sim.level.id} ${this.mode}`);
  }

  resize(aspect: number): void {
    const rects = this.room || this.onlineSplit ? couchViews(this.slots.length) : [];
    this.views.forEach((view, v) => { const r = rects[v] ?? { w: 1, h: 1 }; view.camera.aspect = aspect * r.w / r.h; view.camera.updateProjectionMatrix(); });
  }

  /** ?fps: frames per second (smoothed), triangles drawn last frame and the render scale, in the match bar. */
  private readonly fpsOn = shell.params.has("fps");
  private readonly perf = { fps: 0, tris: 0, ratio: 1 };

  readonly liveWhilePaused = true;
  /** The view whose player opened the pause menu (a pad's START); Esc and the match bar are player 1's (view 0). */
  private menuView = 0;

  /** Split screen: the pause menu covers the view of the player who opened it, not every view (playtest 2026-12-08). */
  menuRect(): { x: number; y: number; w: number; h: number } | null {
    const views = this.room || this.onlineSplit ? couchViews(this.slots.length) : [];
    const rect = views.length > 1 ? views[Math.min(this.menuView, views.length - 1)] : null;
    this.menuView = 0;
    return rect;
  }

  /** Spectator chat feed (read-only), with muting. */
  private chat: ChatPanel | null = null;

  onlineMenu(): import("../shell/host").OnlineMenu | null {
    const session = this.session;
    // TV couch: no room session, but the host still locks the room, answers join requests and kicks phones
    if (!session) return this.tv && this.mode === "tv" ? { room: "", invite: "", couch: couchMenu(this.tv, true) } : null;
    const split = this.onlineSplit;
    return {
      ...(split ? { couch: couchMenu(split.host, false) } : {}),
      room: session.offline ? "" : session.code, invite: roomInvite(session.code, session.lan),
      preferences: session.watching ? undefined : roomPreferences(session),
      ...(this.chat ? { chat: this.chat.menu() } : {}),
      ...(split ? {
        addLocal: () => {
          if (!split.primaryEnabled) split.restorePrimary();
          split.enableDevices();
          this.showLocalQr = true;
          shell.resumeGame();
          this.showBar();
        },
        localQr: { shown: this.showLocalQr, toggle: () => { this.showLocalQr = !this.showLocalQr; this.showBar(); } },
        localPlayers: [
          ...(split.primaryEnabled ? [{ name: split.keyboard ? "Mouse / keyboard" : "Gamepad 1", remove: () => split.removePrimary() }] : []),
          ...split.guests.map(guest => ({ name: guest.profile.name, remove: () => split.removeGuest(guest) })),
        ],
      } : {
        addLocal: () => {
          session.split = new OnlineSplit(session);
          if (session.watching) session.split.restorePrimary();
          session.reloadWorld(true);
        },
      }),
    };
  }

  onPause(): void { this.controls?.onPause(); }

  update(dt: number, menuOpen = false): void {
    this.roomView.textures(this.slots.length);
    this.surroundings.textures(this.slots.length);
    this.sound.startOpeningFade();
    if (this.fpsOn && dt > 0) this.perf.fps += (1 / dt - this.perf.fps) * 0.05;
    // effects keep ageing under the replay: the last tracers froze in the world otherwise (playtest 2026-12-08)
    // phones on a split screen keep hearing from it under the replay (their countdown and party lobby)
    if (this.cinema.playing) { this.sound.pumpAnnouncer(); this.fx.update(dt); this.onlineSplit?.update(); this.cinema.update(dt); return; }
    if (this.session) this.matchChanged();
    if (this.scoresHeld) this.overlay.board(this.sim.kos.flatMap((score, i) => this.active[i] || this.room?.present[i]
      ? [[this.profile(i).name, `${score} KOs${this.room?.options.mode === "lives" ? ` · ${this.match.lives[i]} lives` : ""}`] as [string, string]] : []));
    this.showAsks();
    if (this.room) {
      if (this.mode === "couch") this.couchInput(dt, menuOpen);
      if (this.tv) this.tvFrame();
      if (this.couchLobby) {
        this.lobbyTime += dt;
        if (this.lobbyTime >= .1) { this.lobbyTime = 0; this.tv?.broadcast(this.room.snapshot()); }
        this.showCouchLobby();
      } else {
        this.acc = Math.min(0.25, this.acc + dt);
        while (this.acc >= TUNING.step) {
          this.acc -= TUNING.step;
          this.pending.forEach((f, i) => {
            const move = this.padMoves[i]?.step(TUNING.step, this.sim.players[i]);
            this.room!.push(i, [{ ...f.input, ...move, seq: ++this.seq[i], dYaw: f.dYaw, dPitch: f.dPitch }]);
            this.pending[i] = { ...f, dYaw: 0, dPitch: 0, input: { ...f.input, jump: false, spawn: false, firePressed: false, reload: false, heal: false, slash: false, select: -1 } };
          });
          this.room.step(); this.active = this.room.active;
          if (this.room.tick % SNAP_EVERY !== 0) continue;
          const snap = this.room.snapshot();
          this.killcams.record(snap.state.time, snap.state.players, this.active, snap.events, this.slots, snap.held);
          for (const e of snap.events) this.event(e);
          if (snap.replay !== undefined) this.replay = snap.replay;
          this.tv?.broadcast(snap);
        }
        this.matchChanged();
        if (!this.finished) this.overlay.barTitle(this.barLine());
      }
    }
    this.actors.forEach((op, i) => {
      // a seat with a view on this screen is drawn where its camera is (the latest state), not 100 ms behind it:
      // the delayed copy jittered against the third-person flight camera (playtest 2026-12-08)
      const p = this.sim.players[i], view = this.session && !this.viewOf(i) ? this.remote.sample(i, performance.now() - INTERP_MS) : null;
      op.setOperator(this.profile(i).operator);
      const pos = view?.pos ?? p.pos;
      const faceDown = p.grenadeRecovery && p.getUp > getUpSeconds(p.getUpId);
      op.root.visible = this.active[i] && !p.swallowed;
      op.root.position.set(pos.x, pos.y + (faceDown ? .24 : PIVOT), pos.z);
      // tumbling and knocked out figures spin head over heels, as in YeetWorld (playtest 2026-12-06)
      const st = view?.state ?? p;
      this.rolls[i] = faceDown ? Math.PI / 2 : koRoll(this.rolls[i] ?? 0, st, dt);
      op.root.rotation.set(this.rolls[i], (view?.yaw ?? p.yaw) + Math.PI, 0, "YXZ");
      const localView = this.viewOf(i);
      const held = this.heldOf(i);
      const aim = localView?.aim ?? Number(held.aiming || !!(view?.state ?? p).shielding);
      op.setPose(inputFromPlayer(view?.state ?? p, this.sim.time, aim, 0));
      op.setHp(this.sim.level.infiniteHp ? 1 : p.hp / TUNING.player.hp);
      op.update(dt, this.camera, false, op.root.visible && !localView ? this.weaponCue : undefined);
    });
    this.dummyViews.update(dt, this.sim.dummies, this.camera);
    this.barkFrame(dt);
    this.pickups.update(dt, this.sim.pickups); this.props.update(dt, this.projectileLaunchPoint); this.scenery.update(dt); this.fx.update(dt); this.sound.update(shell.settings.audio);
    const cooks = this.mode === "couch" && !this.finished
      ? this.sim.players.slice(0, this.count).flatMap(p => p.grenadeCook === undefined ? [] : [p.grenadeCook]) : [];
    this.sound.grenadeFuse(dt, cooks.length ? Math.max(...cooks) / TUNING.projectile.grenade.fuse : undefined);
    if (this.room && this.match.phase !== "finished" && !this.sim.level.infiniteHp) {
      const health = this.sim.players.reduce((lowest, p, i) =>
        i < this.count && this.active[i] && p.dead === 0 && p.hp > 0 ? Math.min(lowest, p.hp / TUNING.player.hp) : lowest, 1);
      this.sound.warnLowHealth(dt, health);
    }
    if (this.onlineSplit) { this.updateOnlineSplit(dt, menuOpen); this.maybePlayHighlight(); return; }
    if (!this.room) {
      this.spectatorCamera(dt);
      this.updateJoin();
      this.maybePlayHighlight();
      return;
    }
    this.slots.forEach((slot, v) => this.updateView(this.views[v], slot, dt));
    this.maybePlayHighlight();
    if (!this.slots.length) this.orbitCamera(dt);
  }

  private updateOnlineSplit(dt: number, menuOpen: boolean): void {
    const split = this.onlineSplit!, primary = this.session!;
    const frames = this.controls!.take(TV_SEATS, dt, device => {
      const slot = device === 0 ? primary.slot : split.devices.get(device)?.session?.slot ?? -1;
      return !!this.active[slot] && this.sim.players[slot].dead === 0;
    });
    if (this.match.launching) {
      primary.transport.send({ t: "ready" });
      for (const guest of split.guests) {
        if (guest.session && !guest.session.watching) guest.session.transport.send({ t: "ready" });
      }
    }
    const live = new Set<PartySession>();
    frames.forEach(({ frame, connected }, device) => {
      const known = device ? split.devices.has(device) : true;
      const guest = device ? split.device(device, connected, !menuOpen && frame.input.jump) : undefined;
      if (device && !known && guest) return; // the join press is not also a jump or a pause
      const session = device ? guest?.session : split.primaryEnabled ? primary : undefined;
      if (guest && !menuOpen && frame.cycle && (!session || session.watching || !this.active[session.slot])) {
        split.cycle(guest, frame.cycle);
      }
      if (!session || session.watching) return;
      live.add(session);
      const slot = session.slot, p = this.sim.players[slot];
      if (!menuOpen && this.skipKillcam(slot, frame.input.jump)) frame.input.jump = false;
      if (frame.pause && !menuOpen) { this.menuView = Math.max(0, this.slots.indexOf(slot)); shell.pauseGame(); }
      if (menuOpen || shell.topId === "pause" || !p || !this.active[slot]) {
        Object.assign(frame, { input: { ...NO_INPUT }, dYaw: 0, dPitch: 0 });
        this.splitInputs.delete(session);
      } else if (p.dead > 0) {
        frame.input.spawn = frame.input.jump || this.autoSpawn[slot];
        frame.input.jump = false;
        if (frame.input.reload) this.autoSpawn[slot] = !this.autoSpawn[slot];
        if (guest && frame.cycle) split.cycle(guest, frame.cycle);
        // player 1 has no guest entry: their operator goes straight to the room (it never changed, playtest 2026-12-08)
        else if (!device && frame.cycle) this.primaryOperator(primary, slot, frame.cycle);
      } else {
        if (device || !split.keyboard) this.couchPadCombat(slot, frame, dt, connected);
        if (frame.cycle) frame.input.select = weaponInputSlot(cycleWeapon(TUNING.weaponOrder, p.owned, p.weapon, frame.cycle));
      }
      const old = this.splitInputs.get(session);
      if (old) {
        frame.dYaw += old.dYaw; frame.dPitch += old.dPitch;
        frame.input = { ...frame.input, jump: old.input.jump || frame.input.jump, spawn: old.input.spawn || frame.input.spawn,
          firePressed: old.input.firePressed || frame.input.firePressed, reload: old.input.reload || frame.input.reload,
          heal: old.input.heal || frame.input.heal, slash: old.input.slash || frame.input.slash,
          select: frame.input.select >= 0 ? frame.input.select : old.input.select };
      }
      this.splitInputs.set(session, frame);
    });
    this.acc = Math.min(.1, this.acc + dt);
    while (this.acc >= TUNING.step) {
      this.acc -= TUNING.step;
      for (const session of live) {
        const frame = this.splitInputs.get(session)!;
        const p = this.sim.players[session.slot];
        const move = p ? this.padMoves[session.slot]?.step(TUNING.step, p) : undefined;
        session.transport.queue({ ...frame.input, ...move, seq: ++session.inputSeq, round: session.round, dYaw: frame.dYaw, dPitch: frame.dPitch });
        this.splitInputs.set(session, { ...frame, dYaw: 0, dPitch: 0, input: { ...frame.input, jump: false, spawn: false, firePressed: false, reload: false, heal: false, slash: false, select: -1 } });
      }
    }
    for (const session of this.splitInputs.keys()) {
      if (live.has(session)) session.transport.flush();
      else this.splitInputs.delete(session);
    }
    split.update();
    this.splitGuests = split.guests;
    const primaryViews = split.primaryEnabled && !primary.watching ? [primary.slot] : [];
    const slots = [...primaryViews, ...this.splitGuests.map((guest, i) => {
      const slot = guest.session?.slot ?? -1;
      return slot >= 0 && primary.latest?.present[slot] && this.active[slot] ? slot : -1 - i;
    })];
    // a split screen is a shared screen: players elsewhere who chose it get a view, and lose it on "My device"
    if (primary.latest) {
      for (const slot of displayedSeats(primary.latest.present, primary.latest.displays)) {
        if (slots.length < TV_SEATS && !slots.includes(slot)) slots.push(slot);
      }
    }
    if (slots.join() !== this.slots.join()) this.layout(slots);
    slots.forEach((slot, i) => {
      const view = this.views[i];
      view.lobby.style.display = slot < 0 ? "grid" : "none";
      if (slot >= 0) this.updateView(view, slot, dt);
      else {
        view.badge.update(null);
        view.hud.setVisible(false);
        const guest = this.splitGuests[i - primaryViews.length];
        view.lobby.textContent = `${guest.profile.name} · ${OPERATORS[guest.profile.operator].name}
${guest.note || "Waiting for the next match"}
${guest.phone === undefined ? "LB / RB to change operator" : "Change operator on your phone"}`;
      }
    });
    if (!slots.length) this.orbitCamera(dt);
    const local = shell.params.has("local-link");
    const { base, warning } = local ? { base: location.origin + location.pathname, warning: "" } : joinBase(location.href, LAN_HOSTS);
    if (!menuOpen && this.padSelectPressed()) { this.showLocalQr = !this.showLocalQr; this.showBar(); }
    this.overlay.join(this.showLocalQr && !this.finished ? {
      local: true, code: split.host.code, views: slots.length, open: true,
      note: "Phones: point the camera at the code. Controllers: press A to join. SELECT / BACK hides this.",
      link: padLink(base, split.host.code, local) + "&choose=1", status: split.host.failReason || warning || (split.host.code ? "" : "Opening the local room…"),
    } : null);
  }

  /** SELECT / BACK (button 8) just pressed on any pad: shows or hides the local join card (playtest 2026-12-06). */
  private padSelectPressed(): boolean {
    let pressed = false;
    Array.from(navigator.getGamepads?.() ?? []).forEach((pad, i) => {
      const down = !!pad?.connected && !!pad.buttons[8]?.pressed;
      if (down && !this.selectWas[i]) pressed = true;
      this.selectWas[i] = down;
    });
    return pressed;
  }
  private readonly selectWas: boolean[] = [];

  /** Local couch: this frame's keyboard and pads into each seat's pending input (as before ADR 0010). */
  private couchInput(dt: number, menuOpen: boolean): void {
    const frames = this.controls!.take(this.mixed ? this.count : this.views.length, dt, (device) => {
      const seat = this.localSeats[device];
      return !menuOpen && !this.couchLobby && this.sim.players[seat]?.dead === 0;
    });
    frames.forEach(({ frame: f, connected }, device) => {
      let i = this.localSeats[device];
      if (this.mixed && !connected && i !== undefined) {
        this.room!.leave(i);
        this.padMoves[i]?.stop();
        delete this.pending[i];
        delete this.localSeats[device];
        return;
      }
      // a controller joins by pressing A (not just by being plugged in; START stays pause); the keyboard player is always in
      const keyboardSeat = device === 0 && this.controls!.keyboard;
      const wantsJoin = connected && i === undefined && !menuOpen && (keyboardSeat ? this.mixed : f.input.jump);
      if (wantsJoin && this.mixed && tvHasSeat(this.room!.present)) {
        const joined = this.room!.join(device === 0 ? localProfile() : undefined);
        if (joined >= 0) this.localSeats[device] = i = joined;
        if (!keyboardSeat) return; // the join press is not also a jump or a pause
      } else if (wantsJoin && !this.mixed) {
        this.addCouchSeat(device);
        return;
      }
      if (i === undefined) return;
      if (this.couchLobby) {
        if (!menuOpen && f.cycle) this.couchOperator(i, f.cycle);
        return;
      }
      this.connected[i] = connected;
      if (!menuOpen && f.pause) { this.menuView = Math.max(0, this.slots.indexOf(i)); shell.pauseGame(); }
      if (menuOpen || shell.topId === "pause") {
        this.padMoves[i]?.stop();
        this.pending[i] = { ...f, input: NO_INPUT, dYaw: 0, dPitch: 0, cycle: 0 };
        return;
      }
      const p = this.sim.players[i];
      if (this.skipKillcam(i, f.input.jump)) f.input.jump = false;
      // knocked out: A spawns (once it unlocks; the sim decides), LB / RB switch operator instead of weapon
      if (p.dead > 0 && p.dead <= TUNING.player.respawnAuto && p.sharkT === 0) {
        if (f.input.jump) f.input.spawn = true;
        // Circle / B (keyboard R) toggles auto-spawn for this seat; with it on, SPAWN presses itself once it unlocks
        if (f.input.reload) { this.autoSpawn[i] = !this.autoSpawn[i]; if (i === 0) writeAuto(this.autoSpawn[i]); f.input.reload = false; }
        if (this.autoSpawn[i] && downFor(p, TUNING) >= TUNING.player.respawnUnlock) f.input.spawn = true;
        if (f.cycle) this.couchOperator(i, f.cycle);
        f.cycle = 0;
      }
      if (device > 0 || !this.controls!.keyboard) this.couchPadCombat(i, f, dt, connected);
      if (f.cycle) f.input.select = weaponInputSlot(cycleWeapon(TUNING.weaponOrder, p.owned, p.weapon, f.cycle));
      const old = this.pending[i];
      this.pending[i] = old ? { ...f, dYaw: old.dYaw + f.dYaw, dPitch: old.dPitch + f.dPitch, input: { ...f.input,
        jump: old.input.jump || f.input.jump, spawn: old.input.spawn || f.input.spawn, firePressed: old.input.firePressed || f.input.firePressed,
        reload: old.input.reload || f.input.reload, heal: old.input.heal || f.input.heal, slash: old.input.slash || f.input.slash,
        select: f.input.select >= 0 ? f.input.select : old.input.select } } : f;
    });
  }

  private couchPadCombat(slot: number, frame: CouchFrame, dt: number, connected: boolean): void {
    const { sim } = this;
    const p = sim.players[slot];
    const runner = this.padMoves[slot] ??= new ShakeRunner();
    if (!connected || p.dead > 0 || p.stun > 0 || p.tumbling > 0 || p.getUp > 0 || this.finished) {
      runner.stop();
      return;
    }
    const comboFire = frame.input.firePressed && (p.slashRecover > 0 || p.stance);
    const combo = p.weapon === "sakura" && (comboFire || frame.input.slash || frame.shake || runner.active);
    const active = frame.dYaw !== 0 || frame.dPitch !== 0 || frame.input.aiming || frame.input.fireHeld || !!combo;
    const enabled = shell.settings.input.pad_aim_assist;
    if (!frame.shake && !runner.active && !runner.look() && !(enabled && active)) return;
    const eye = vec(p.pos.x, p.pos.y + TUNING.player.eyeHeight, p.pos.z);
    const targets = sim.players.flatMap((enemy, i) => i !== slot && this.active[i] && enemy.dead === 0
      ? [vec(enemy.pos.x, enemy.pos.y + PIVOT, enemy.pos.z)] : []);
    const visible = combatSight(sim.arena, eye, targets);
    if (frame.shake && !runner.active) {
      const move = combatShake(p, frame.shake, targets, visible);
      if (move) runner.start(move);
    }
    runner.update(dt);
    const look = { eye, yaw: p.yaw, pitch: p.pitch, dYaw: frame.dYaw, dPitch: frame.dPitch, active, dt };
    const comboTurn = enabled && combo ? sakuraComboTurn(look, targets, visible, comboFire) : null;
    const turn = comboTurn ?? combatShakeLook(runner, p, eye, targets, visible, dt);
    if (turn) {
      frame.dYaw += turn.dYaw;
      frame.dPitch += turn.dPitch;
      if (frame.input.firePressed && !runner.active) runner.cancelLock();
    } else if (enabled && active) {
      const assisted = combatAimAssist(look, targets, visible, p.weapon === "copter" && !p.onGround);
      frame.dYaw = assisted.dYaw;
      frame.dPitch = assisted.dPitch;
    }
  }

  /** Phones waiting for the host's Allow / Deny (couchGuard.ts), on screen over the play: TV couch or an online split. */
  private showAsks(): void {
    const tv = this.mode === "tv" ? this.tv : this.onlineSplit?.host;
    const i = shell.i18n;
    this.overlay.asks((tv?.guard.requests ?? []).map((r) => ({
      id: r.id, question: i.t("room.wantsJoin", { name: r.name }),
      allow: { text: i.t("room.allow"), action: () => tv!.allow(r.id) },
      deny: { text: i.t("room.deny"), action: () => tv!.deny(r.id) },
    })), i.t("room.requestHint"));
  }

  /** TV: re-lay the views when a phone joins or leaves, and keep the join card current. */
  private tvFrame(): void {
    const room = this.room!, tv = this.tv!;
    tv.tick(); // a phone gone silent frees its seat
    const slots = tvViewSlots(room.present);
    if (slots.join() !== this.slots.join()) { this.layout(slots); this.resize(this.hudLayer.clientWidth / Math.max(1, this.hudLayer.clientHeight)); this.showBar(); }
    // never put "localhost" in a phone's QR; the same-browser test link must stay on this origin (one channel)
    const { base, warning } = shell.params.has("local-link") ? { base: location.origin + location.pathname, warning: "" } : joinBase(location.href, LAN_HOSTS);
    const waiting = room.match.phase === "waiting" && !room.options.botFill;
    const status = tv.guard.locked && tv.code ? shell.i18n.t("room.lockedNote") : this.couchLobby && tv.code ? "Join from Couch → Join or scan the QR" : tv.status === "closed" ? tv.failReason || "The room could not open."
      : !tv.code ? "Opening the room..."
      : warning ? warning
      : tv.linkNote() ? tv.linkNote()
      : waiting && slots.length >= 2 ? `${this.profile(room.owner).name}: press START on your phone`
      : waiting ? "Warm-up · waiting for a second player" : "";
    this.overlay.join({ code: tv.code, link: tv.code ? padLink(base, tv.code, shell.params.has("local-link")) : "", views: slots.length,
      open: tvHasSeat(room.present) && room.match.phase !== "finished", status });
  }

  private readonly projectileLaunchPoint: NonNullable<Parameters<typeof this.props.update>[1]> = ({ owner, weapon, kind }, out) => {
    const actor = this.actors[owner];
    if (!actor?.root.visible || this.sim.players[owner]?.weapon !== weapon) return null;
    if (weapon === "axe" && kind === "grenade") return actor.alternateMuzzleWorld(weapon, out);
    return kind === "rocket" ? actor.muzzleWorld(weapon, out) : null;
  };

  /** One view's frame: camera on its player, aim zoom, gun, guide, HUD, respawn badge. */
  private updateView(view: View, slot: number, dt: number): void {
    const p = this.sim.players[slot], held = this.heldOf(slot);
    view.camera.position.set(p.pos.x, p.pos.y + TUNING.player.eyeHeight, p.pos.z); view.camera.rotation.set(p.pitch, p.yaw, 0);
    if (p.sharkT > 0 || p.swallowed) followCamera(view.camera, this.sim.arena, new THREE.Vector3(p.pos.x, p.pos.y + 1, p.pos.z), new THREE.Vector3(8, 4, 8));
    this.applyCameraShake(view, dt);
    view.copter.update(p, dt, p.sharkT > 0 || p.swallowed);
    // only what is drawn stops the flight camera: the walls' invisible tops pulled it into your back over the
    // Coliseum (playtest 2026-12-08, as YeetWorld's 2026-11-29 fix); still squeezed in, your figure is hidden
    view.squeezed = view.copter.blend > 0 && !view.copter.place(view.camera, this.cameraArena(), p);
    if (view.replay) {
      const clip = view.replay.playing ? undefined : this.killcams.take(slot);
      if (clip) view.replay.playKillcam(clip, () => view.hud.setVisible(true));
      if (view.replay.playing) { view.hud.setVisible(false); view.badge.update(null); view.replay.update(dt); return; }
      view.hud.setVisible(true);
    }
    const step = dt / TUNING.aim.time;
    view.aim = (held.aiming || (held.touch && p.touchGuard)) && p.dead === 0 ? Math.min(1, view.aim + step) : Math.max(0, view.aim - step);
    view.guide.update(this.sim, p, held.aiming, dt);
    view.gun.setOperator(this.profile(slot).operator);
    if (view.weapon !== p.weapon) { view.gun.show(p.weapon); view.weapon = p.weapon; }
    view.gun.setAim(view.aim);
    view.gun.setTreatment(p.healing > 0);
    if (p.grenadeCook === undefined) view.hud.clearNotice(shell.i18n.t("hud.grenadePrimed"));
    view.gun.setReload(p.reloading > 0 ? 1 - p.reloading / TUNING.weapons[firearmId(p.weapon)].reload : 0);
    view.gun.setWeaponAnimationState(weaponAnimationState(p));
    if (!shell.params.has("noart")) {
      view.gun.setEditorGrip(blendGrip(FIRST_PERSON_GRIPS, inputFromPlayer(p, this.sim.time, view.aim, 0)), false);
    }
    view.gun.update(dt, p.weapon === "copter" && held.fireHeld && p.mag.copter > 0 && !p.overheated && p.reloading === 0,
      this.weaponCue);
    const down = p.dead > 0 && p.dead <= TUNING.player.respawnAuto && p.sharkT === 0;
    const localSeat = this.mode === "couch" ? !this.mixed || this.localSeats.includes(slot) : this.splitLocalSlot(slot);
    view.badge.update(down ? { downFor: downFor(p, TUNING), killer: this.lastKiller[slot] ?? "", operator: this.profile(slot).operator,
      auto: localSeat ? this.autoSpawn[slot] : undefined } : null);
    this.mouseBadge(view, slot, down);
    view.hud.setVisible(!down);
    view.hud.seatTag(this.profile(slot).name, SEAT_COLORS[slot % SEAT_COLORS.length], `${this.sim.kos[slot]} KO${this.room?.options.mode === "lives" ? ` · ${this.match.lives[slot]} ♥` : ""}`);
    this.streaks.observe(slot, p.dead);
    view.hud.streak(this.streaks.count(slot));
    view.hud.update(dt, this.hudState(slot, view));
    if (this.mode === "couch" && !this.mixed && !this.connected[slot]) view.hud.notice(`Connect controller ${slot + 1 - Number(this.controls!.keyboard)}`);
  }

  /** The Blast Zone HUD's state for one seat (the same fields YeetWorld fills for a single player). */
  private hudState(slot: number, view: View): HudState {
    const p = this.sim.players[slot], speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
    const ringout = (this.room?.options ?? this.session?.options)?.mode === "ringout";
    return {
      weapon: TUNING.weaponOrder.indexOf(p.weapon), heat: p.heat / TUNING.copter.heatMax, overheated: p.overheated,
      showHeat: p.weapon === "copter" || p.heat > 0, speed, stunned: p.stun > 0, locked: true, autoplay: false,
      rush: Math.max(0, (speed - 10) / 14), reduceMotion: shell.settings.access.reduce_motion,
      scoped: view.gun.scoped && !(p.sharkT > 0 || p.swallowed),
      owned: TUNING.weaponOrder.map((w) => p.owned.includes(w)), hp: this.sim.level.infiniteHp ? null : p.hp / TUNING.player.hp,
      banner: p.swimT > 0 && p.dead === 0 ? `SHARK INCOMING! ${Math.max(0, TUNING.shark.approach - p.swimT).toFixed(1)} s` : "",
      kos: null, level: this.sim.level.name, stamina: p.stamina / TUNING.sprint.stamina, winded: p.winded,
      tumbling: p.tumbling > 0 && p.dead === 0, ammo: p.mag[firearmId(p.weapon)], magSize: TUNING.weapons[firearmId(p.weapon)].mag,
      reload: p.weapon === "axe" && p.axeGrenadeReload > 0 ? p.axeGrenadeReload / TUNING.axe.grenadeReload
        : p.reloading > 0 ? p.reloading / TUNING.weapons[firearmId(p.weapon)].reload : 0,
      extra: (ringout ? `DAMAGE ${Math.round(p.damage)}% ` : "") + shieldStatus(p) + (p.weapon === "axe" ? `GRENADES ${p.axeGrenades}/${TUNING.axe.grenadeMag}` : ""),
      heal: { uses: p.healthUses, max: TUNING.supplies.healthUses, applying: p.healing, cooldown: p.healCooldown },
      mags: TUNING.weaponOrder.map((w) => p.mag[firearmId(w)]),
    };
  }

  /** What a seat holds down now: local pads from their pending frame, phones from the room's last input. */
  private heldOf(slot: number): YeetInput {
    if (this.mode === "couch" && (!this.mixed || this.localSeats.includes(slot))) return this.pending[slot]?.input ?? NO_INPUT;
    return this.room?.heldInput(slot) ?? this.session?.latest?.held?.[slot] ?? NO_INPUT;
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (this.fpsOn) { renderer.info.autoReset = false; this.perf.tris = renderer.info.render.triangles; this.perf.ratio = renderer.getPixelRatio(); renderer.info.reset(); }
    const size = renderer.getSize(new THREE.Vector2());
    if (this.cinema.playing || (!this.room && !this.onlineSplit) || !this.slots.length) {
      renderer.setScissorTest(false); renderer.setViewport(0, 0, size.x, size.y);
      this.camera.aspect = size.x / size.y; this.camera.fov = splitFov(TUNING.aim.hipFov, this.camera.aspect); this.camera.updateProjectionMatrix();
      for (const view of this.views) { view.gun.root.visible = false; view.guide.root.visible = false; }
      if (this.cinema.playing) this.actors.forEach((op) => op.root.visible = false);
      renderer.render(this.scene, this.camera); return;
    }
    // Clear the unused fourth quadrant in a three-player game, including after scene changes.
    renderer.setScissorTest(false); renderer.setViewport(0, 0, size.x, size.y);
    renderer.setClearColor("#10151f"); renderer.clear(); renderer.setScissorTest(true);
    couchViews(this.slots.length).forEach((r, v) => {
      const slot = this.slots[v], p = this.sim.players[slot], view = this.views[v];
      const x = Math.round(r.x * size.x), y = Math.round((1 - r.y - r.h) * size.y), w = Math.round(r.w * size.x), h = Math.round(r.h * size.y);
      if (slot < 0) return;
      renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
      this.views.forEach((other, index) => other.replay?.showForRender(index === v));
      if (view.replay?.playing) {
        this.actors.forEach(op => { op.root.visible = false; });
        this.views.forEach(other => { other.gun.root.visible = other.guide.root.visible = false; });
        renderer.render(this.scene, view.camera);
        return;
      }
      const firstPerson = !(p.sharkT > 0 || p.swallowed || view.copter.blend > 0.2);
      const zoom = firstPerson ? TUNING.aim.hipFov + (TUNING.aim.fov[p.weapon] - TUNING.aim.hipFov) * view.aim : TUNING.aim.hipFov;
      view.camera.aspect = w / h; view.camera.fov = splitFov(zoom, view.camera.aspect); view.camera.updateProjectionMatrix();
      if (firstPerson && p.weapon === "reaper" && view.gun.scoped) alignReaperScope(view.camera, view.hud.weaponSights("reaper"));
      this.actors.forEach((op, s) => op.root.visible = this.active[s] && (s !== slot || (!firstPerson && !view.squeezed)) && !this.sim.players[s].swallowed);
      this.views.forEach((other, u) => {
        other.gun.root.visible = u === v && p.dead === 0 && firstPerson && this.active[slot];
        other.guide.root.visible = u === v && p.weapon === "grenade" && this.heldOf(slot).aiming;
      });
      this.actors.forEach((op, index) => op.setTargetGlow(view.copter.blend > 0.15 && index !== slot && this.sim.players[index].dead === 0));
      renderer.render(this.scene, view.camera);
      this.actors.forEach(op => op.setTargetGlow(false));
    });
    renderer.setScissorTest(false); renderer.setViewport(0, 0, size.x, size.y);
  }

  /** The view showing a slot, or undefined (a bot, or a seat with no view). */
  private readonly weaponCue = (name: string): void => { this.sound.play(name); };

  private viewOf(slot: number | undefined): View | undefined {
    if (slot === undefined) return undefined;
    const v = this.slots.indexOf(slot);
    return v >= 0 ? this.views[v] : undefined;
  }

  /**
   * One event into the shared world and into the views it concerns, pseudocode:
   *   effects and sounds for everyone; stamps, feed lines, hit markers and damage wedges only in the views of the
   *   players involved (the shooter sees the hit marker, the target sees which side it came from)
   */
  private event(e: TaggedEvent): void {
    const mine = this.viewOf(e.p);
    if (e.type === "shieldBash") {
      if (!e.followup) mine?.gun.slashed("shield", 1);
      this.sound.play(e.hits ? "bonk" : "swish");
      if (e.charged && mine) { mine.hud.pop("BASHED!", true); this.sound.rex("bashed"); }
    }
    if (e.type === "sharkApproach") {
      const who = e.p ?? 0;
      this.props.shark(e.at, () => { const v = this.sim.players[who]; return v && (v.swimT > 0 || v.swallowed) ? v.pos : null; });
    }
    if (e.type === "pvpDown") {
      const by = this.profile(e.by).name, target = this.profile(e.target).name;
      this.lastKiller[e.target] = by;
      if (e.by >= 0 && e.by !== e.target) this.barks.ko(e.by);
      const tier = this.streaks.down(e.by, e.target, (this.sim.players[e.by]?.dead ?? 0) > 0);
      this.slots.forEach((slot, v) => {
        const hud = this.views[v].hud;
        if (slot === e.by) { hud.pop("KNOCKOUT!", true); hud.feedLine("KNOCKED OUT", target); }
        else if (slot === e.target) hud.feedLine("WERE KNOCKED OUT BY", by);
        else hud.feedNote(`${by} KNOCKED OUT ${target}`);
      });
      this.sound.play("ko");
      const killer = this.viewOf(e.by);
      if (tier && killer) { // bots' streaks stay quiet: one speaker, and no view to say whose it is
        killer.hud.pop(tier.stamp, false, true);
        this.voice(tier.line);
      }
    }
    if (e.type === "explode" && e.kind === "door") { // a doorway leaf only breaks (door.ts)
      this.props.smashDoor(e.index, e.push ?? { x: 0, y: 0, z: 0 });
      this.sound.play("door_smash");
    } else if (e.type === "blast" || e.type === "explode") {
      this.fx.explosion(new THREE.Vector3(e.at.x, e.at.y, e.at.z), e.type === "blast" ? e.radius : TUNING.explosive[e.kind].radius * 0.7);
      this.sound.play("kaboom");
    }
    if (e.type === "pvpHit" && e.damage === 0) {
      const t = this.sim.players[e.target];
      if (t) this.sound.play("shield_block", this.viewOf(e.target) ? 0 : falloffDb(Math.min(...this.views.map((v) => Math.hypot(t.pos.x - v.camera.position.x, t.pos.y - v.camera.position.y, t.pos.z - v.camera.position.z)))));
    }
    if (e.type === "pvpHit") {
      this.actors[e.target]?.flash(); this.fx.puff(new THREE.Vector3(e.at.x, e.at.y, e.at.z));
      const shooter = this.viewOf(e.by);
      shooter?.hud.hitMarker();
      if (e.headshot && shooter) { shooter.hud.pop("HEADSHOT", true); this.sound.rex("headshot"); }
      const t = this.sim.players[e.target], from = this.sim.players[e.by];
      if (t && from) this.viewOf(e.target)?.hud.hurtFlash(hitBearing(t.yaw, t.pos, from.pos));
    }
    if ((e.type === "slash" || e.type === "ultraslash") && e.p !== undefined) {
      const p = this.sim.players[e.p];
      if (e.type === "slash" && e.weapon === "shield") {
        mine?.gun.slashed("shield", 1);
        this.sound.play(e.hits ? "bonk" : "swish");
      } else {
        this.fx.slash(new THREE.Vector3(p.pos.x, p.pos.y + 1, p.pos.z));
        this.sound.play("swish");
      }
    }
    if (e.type === "fire" && e.p !== undefined) {
      this.actors[e.p]?.fire(e.weapon); mine?.gun.fired(e.weapon, TUNING.weapons[e.weapon].trauma, e.aimed);
      const muzzle = e.weapon === "copter" ? this.actors[e.p]?.muzzleWorld(e.weapon, new THREE.Vector3()) : null;
      for (const t of e.tracers) this.fx.tracer(muzzle ?? new THREE.Vector3(t.from.x, t.from.y, t.from.z), new THREE.Vector3(t.to.x, t.to.y, t.to.z), t.hit);
      this.sound.play(e.weapon === "rocket" ? "rocket_backblast" : SHOT_SOUND[e.weapon]);
      if (mine) this.gunSounds.fired(e.weapon);
    }
    if (e.type === "switch" && mine) this.gunSounds.switched();
    if (e.type === "axeCanisterCue") this.sound.play(e.sound);
    if (e.type === "grenadeSlash" && e.p !== undefined) {
      this.actors[e.p]?.fireAlternate("axe");
      mine?.gun.firedAlternate();
    }
    if (e.type === "yeet") this.sound.yeet(e.speed);
    if (e.type === "bonk") this.sound.play("bonk");
    if (e.type === "tumble") this.sound.play("tumble");
    if (e.type === "yeetSlam" && e.p !== undefined) {
      const p = this.sim.players[e.p];
      this.fx.slam(new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z));
      this.sound.play("bonk");
      this.sound.play("thud");
      if (mine) this.voice("yeet_slam");
      for (const v of this.views) v.shake.addTrauma(v === mine ? .8 : Math.max(0, .55 - v.camera.position.distanceTo(this.actors[e.p].root.position) / 28));
      mine?.hud.pop("YEET SLAM!", true);
    }
    if (!mine) return;
    if (e.type === "grenadePrimed") {
      this.gunSounds.pinPulled();
      mine.gun.primeGrenade();
      mine.hud.notice(shell.i18n.t("hud.grenadePrimed"));
    }
    if (e.type === "pickup") { mine.hud.feedNote(`PICKED UP · ${TUNING.weapons[e.weapon].name}`); this.sound.play("pickup"); }
    if (e.type === "healthPack") { mine.hud.feedNote(`PICKED UP · HEALTH PACK ×${TUNING.supplies.healthUses}`); mine.hud.notice(this.mode === "tv" ? "TAP + TO HEAL" : this.controls?.keyboard && e.p === 0 ? "V TO HEAL" : "TRIANGLE / Y TO HEAL"); }
    if (e.type === "heal") mine.hud.notice(`+${Math.round(e.amount)} HEALTH`);
    if (e.type === "yeet") mine.hud.pop("YEET!");
    if (e.type === "bonk" && e.who === "player") {
      mine.hud.pop("BONK!", false, true);
      this.sound.rex("bonked");
    }
    if (e.type === "tumble") mine.hud.pop("WHOA!", true);
    if (e.type === "overheat") mine.hud.pop("OVERYEATED!", true);
    if (e.type === "crash") mine.hud.pop("KABOOM!", true);
  }

  /** Barks on the shared screen: the seats in these views at full volume, everyone else by distance from the
   *  nearest of them. Nobody barks while only watching (the title screen's backdrop match). */
  private barkFrame(dt: number): void {
    if (!this.slots.length) return;
    const players = this.sim.players.flatMap((body, slot) => {
      if (!this.active[slot] || body.swallowed) return [];
      const own = this.slots.includes(slot);
      const away = own ? 0 : Math.min(...this.views.map((v) => Math.hypot(body.pos.x - v.camera.position.x,
        body.pos.y - v.camera.position.y, body.pos.z - v.camera.position.z)));
      return [{ slot, body, own, operator: this.profile(slot).operator, falloffDb: own ? 0 : falloffDb(away) }];
    });
    this.barks.update(players);
    this.moves.update(players, dt, this.sim.level.id);
    this.gunSounds.update();
  }

  private cycle(dir: number): void {
    for (let i = 0; i < this.active.length; i++) { this.target = (this.target + dir + this.active.length) % this.active.length; if (this.active[this.target]) break; }
    this.overview = false; this.showBar();
  }

  private drawn: { src: Arena; arena: Arena } | null = null;
  /** The arena as drawn (walls cut at their drawTop), for the flight camera's clearance ray. */
  private cameraArena(): Arena {
    if (this.drawn?.src !== this.sim.arena) this.drawn = { src: this.sim.arena, arena: drawnCameraArena(this.sim.arena) };
    return this.drawn.arena;
  }

  /** A seat's jump press (Space / A) during its own view's kill cam skips it (playtest 2026-12-08); true if it did. */
  private skipKillcam(slot: number, jump: boolean): boolean {
    const replay = this.viewOf(slot)?.replay;
    if (!jump || !replay?.killcam) return false;
    replay.stop();
    return true;
  }

  /** The seat played on this device's mouse and keyboard, or -1 (couch device 0, or the split screen's player 1). */
  private mouseSlot(): number {
    if (!this.controls?.keyboard) return -1;
    if (this.mode === "couch" && !this.onlineSplit) return this.localSeats[0] ?? -1;
    const split = this.onlineSplit, primary = this.session;
    return split && primary && split.primaryEnabled && !primary.watching ? primary.slot : -1;
  }

  /** Split screen: a seat played on this device (player 1 or a local pad), not a phone or a remote player's view. */
  private splitLocalSlot(slot: number): boolean {
    const split = this.onlineSplit;
    if (!split) return false;
    if (slot === this.mouseSlot() || (!split.keyboard && this.session?.slot === slot)) return true;
    return [...split.devices.values()].some((g) => g.session && !g.session.watching && g.session.slot === slot);
  }

  private mouseFreed = false;
  /**
   * The mouse seat knocked out: free the cursor once and let its badge take clicks (spawn, auto-spawn, operator),
   * playtest 2026-12-08. Spawning by click takes the mouse back (CouchControls.press).
   */
  private mouseBadge(view: View, slot: number, down: boolean): void {
    const mouse = down && slot === this.mouseSlot();
    view.badge.setMouse(mouse);
    view.badge.onAction = mouse ? (action) => this.controls?.press(action) : null;
    if (mouse && !this.mouseFreed) this.controls?.freeMouse();
    if (slot === this.mouseSlot()) this.mouseFreed = mouse;
  }

  /** Split screen: player 1 knocked out steps their operator (wheel, or the badge's arrows); saved on this device. */
  private primaryOperator(primary: PartySession, slot: number, d: number): void {
    const next = { ...this.profile(slot), operator: stepOperator(this.profile(slot).operator, d) };
    primary.transport.send({ t: "profile", profile: next });
    shell.voice(`operator:${next.operator}`);
    saveProfile(next);
  }

  /** Couch: a knocked-out player's LB / RB steps their operator (player 1 on keyboard also saves it). */
  private couchOperator(i: number, d: number): void {
    const cur = this.profile(i);
    const next = { ...cur, operator: stepOperator(cur.operator, d) };
    this.room?.setProfile(i, next);
    shell.voice(`operator:${next.operator}`);
    if (i === 0 && this.controls?.keyboard) saveProfile(next);
  }

  private profile(i: number): PlayerProfile { return this.room?.profiles[i] ?? this.session?.latest?.profiles?.[i] ?? { name: `Player ${i + 1}`, operator: "navy" }; }

  private canMoveSpectator(): boolean {
    return !!this.session?.watching && (!this.joinScreen || this.spectating) && !!shell.top?.gameplay && !this.cinema.playing;
  }

  private applyCameraShake(view: View, dt: number): void {
    const shake = view.shake.update(dt, effectiveShake(shell.settings));
    view.camera.rotateX(shake.y * .004);
    view.camera.rotateY(shake.x * .004);
    view.camera.rotateZ(shake.angle);
  }

  private spectatorCamera(dt: number): void {
    if (!this.overview && !this.active[this.target] && this.active.some(Boolean)) this.cycle(1);
    const view = this.views[0];
    const following = this.active[this.target] && !this.overview;
    view.region.style.inset = "0";
    view.region.style.display = following && this.canMoveSpectator() ? "block" : "none";
    if (following) {
      const p = this.actors[this.target].root.position.clone().add(new THREE.Vector3(0, .5, 0));
      const r = Math.cos(this.spectatorPitch) * this.spectatorDistance;
      const offset = new THREE.Vector3(Math.sin(this.spectatorYaw) * r, Math.sin(this.spectatorPitch) * this.spectatorDistance, Math.cos(this.spectatorYaw) * r);
      followCamera(this.camera, this.sim.arena, p, offset);
      view.hud.seatTag(this.profile(this.target).name, SEAT_COLORS[this.target % SEAT_COLORS.length], "");
      this.streaks.observe(this.target, this.sim.players[this.target].dead);
      view.hud.streak(this.streaks.count(this.target));
      view.hud.update(dt, this.hudState(this.target, view));
    } else if (this.overview) {
      this.camera.rotation.set(-this.spectatorPitch, this.spectatorYaw, 0);
      const axis = (positive: string, negative: string) => Number(this.flyKeys.has(positive)) - Number(this.flyKeys.has(negative));
      const motion = new THREE.Vector3(axis("KeyD", "KeyA"), axis("KeyE", "KeyQ"), axis("KeyS", "KeyW"));
      this.camera.position.addScaledVector(motion.normalize().applyQuaternion(this.camera.quaternion), 18 * dt);
    } else this.orbitCamera(dt);
    this.applyCameraShake(view, dt);
  }

  private claimSeat(wait = false): void {
    const session = this.session;
    if (!session || this.claiming || !session.watching || session.transport.status !== "open") return;
    this.claiming = !wait;
    this.queued = wait;
    if (wait) this.showBar();
    session.claim(this.queuedProfile ?? this.joinScreen?.chosen ?? localProfile(), (ok) => {
      if (ok) return;
      this.claiming = false;
      this.queued = false;
      this.joinNote = wait ? "Could not join this room" : "Waiting for an open slot";
      if (!wait) this.claimSeat(true);
      else this.showBar();
    }, wait);
  }

  /** The drop-in's join screen: scores of the watched match; JOIN asks the room for a seat (PartySession.claim). */
  private updateJoin(): void {
    const js = this.joinScreen, session = this.session;
    // not before the play screen is up: the title's own key press is still queued while the world loads (it
    // joined at once), and entering the game clears it
    if (!js || !session || !shell.top?.gameplay) return;
    js.root.style.display = this.cinema.playing || this.spectating ? "none" : "";
    if (this.spectating) return;
    this.overlay.showBar(false);
    const scores: ScoreRow[] = this.sim.kos.map((score, i) => ({ name: this.profile(i).name, score, me: false, i }))
      .filter((r) => this.active[r.i]).sort((a, b) => b.score - a.score).slice(0, 8).map(({ name, score, me }) => ({ name, score, me }));
    const where = this.sim.level.name; // the chip's own label says "Watching live"
    const goal = session.options.mode === "timed" ? `${Math.ceil(this.match.remaining)} s` : session.options.mode === "lives" ? "" : `→ ${session.options.scoreLimit}`;
    if (js.updateJoin({ where, scores, goal, busy: this.claiming || this.queued, note: this.queued ? "Waiting for an open slot" : this.claiming ? shell.i18n.t("mk.joining") : this.joinNote })) {
      this.sound.resume();
      this.queuedProfile = js.chosen;
      this.claimSeat();
    }
  }

  /** TV with no phone yet: a slow orbit high over the arena behind the join card. */
  private orbitCamera(dt: number): void {
    this.orbit += dt * 0.08;
    // the spawns ring the playable area, so their spread sizes the orbit on every map
    const r = Math.max(30, ...(this.sim.level.spawns ?? []).map((p) => Math.hypot(p.x, p.z))) * 1.4;
    this.camera.position.set(Math.sin(this.orbit) * r, r * 0.55, Math.cos(this.orbit) * r);
    this.camera.lookAt(0, 0, 0);
  }

  private matchChanged(): void {
    this.sharedVoice();
    if (this.match.phase === "playing" && this.lastPhase === "waiting") {
      if (this.onlineSplit) this.showBar();
    }
    this.lastPhase = this.match.phase;
    if (this.match.phase === "finished" && !this.finished) {
      // the shared screen names the winner by seat: "Player three wins!" (couch and TV results)
      this.finished = true; this.showBar(); this.highlightQueued = true;
    } else if (this.match.phase !== "finished" && this.finished) { this.finished = false; this.highlightQueued = false; this.replay = null; this.cinema.stop(); this.showBar(); }
    if (this.session?.transport.status === "closed") this.overlay.barTitle("Room closed · All players left.");
  }

  private maybePlayHighlight(): void {
    if (!this.highlightQueued || this.slots.some((slot, index) => this.killcams.waiting(slot) || this.views[index].replay?.playing)) return;
    this.highlightQueued = false;
    this.playReplay();
  }

  /**
   * The announcer on the shared screen (ANNOUNCER_SCRIPT.md "Split views": match flow and seat lines, never personal
   * stamps). Pseudocode:
   *   cues = sharedCues(last status, this status) -> offer them to Rex (lead changes at most every LEAD_VOICE_GAP);
   *   core/announcerDesk.ts orders them. A finished match takes back what was waiting.
   */
  private sharedVoice(): void {
    const o = this.room?.options ?? this.session?.options;
    if (!o) return;
    const m = this.match, kos = [...this.sim.kos], active = [...this.active];
    if (m.phase === "playing" && this.cueMatch?.phase !== "playing") {
      this.cueGaps = [];
      if (this.cueMatch) this.streaks.reset();
    }
    this.cueGaps = worstGaps(this.cueGaps, kos, active);
    const next: SharedMatch = { phase: m.phase, remaining: m.remaining, lives: [...m.lives], winners: [...m.winners], kos, active };
    const now = performance.now();
    // the first status counts as coming from "waiting", as the old voice("fight") did: couch starts already playing
    const prev = this.cueMatch ?? { ...next, phase: "waiting" as const };
    for (const id of sharedCues(prev, next, { mode: o.mode, scoreLimit: o.scoreLimit, startLives: o.lives,
      minutes: o.minutes, worstGap: this.cueGaps, bots: (this.room?.bots ?? this.session?.latest?.bots ?? []).map((b) => !!b) })) {
      const lead = id.startsWith("lead_") || id === "comeback" || id === "bot_lead";
      if (lead && now < this.leadVoiceAt) continue;
      if (lead) this.leadVoiceAt = now + LEAD_VOICE_GAP * 1000;
      const seconds = this.voice(id);
      Log.info("yeet", `SHARED_VOICE ${id}${seconds ? "" : " (no audio yet)"}`); // a smoke marker too
    }
    // a finished match takes back what was waiting: the replay speaks the result
    if (m.phase === "finished" && this.cueMatch?.phase !== "finished") this.sound.dropLines();
    this.cueMatch = next;
  }

  /** Offers Rex a line; its length in seconds, 0 when it has no audio. */
  private voice(id: string): number {
    return this.sound.say(id);
  }

  private playReplay(): void {
    this.overlay.showBar(false); this.hudLayer.style.display = "none"; this.overlay.join(null);
    if (document.pointerLockElement) void document.exitPointerLock();
    for (const view of this.views) view.gun.root.visible = false;
    const done = () => {
      this.overlay.showBar(true); this.hudLayer.style.display = "block"; this.resize(this.hudLayer.clientWidth / Math.max(1, this.hudLayer.clientHeight));
      if (this.replay) this.voice("yotm_outro");
    };
    const winners = this.match.winners;
    if (this.replay) this.cinema.play(this.replay, done, winners);
    else this.cinema.showResult(captureReplayFrame(this.sim.time, this.sim.players, this.active),
      this.profile(winners[0] ?? 0).name, winners, done, undefined, this.sim.players.map((_, i) => this.profile(i).operator));
  }

  /** The bar's live line: map, mode and clock (TV: also the room code). */
  private barLine(): string {
    const o = this.room!.options;
    const rule = o.mode === "timed" ? `${Math.ceil(this.match.remaining)} s left` : o.mode === "lives" ? `${o.lives} lives` : `First to ${o.scoreLimit}`;
    const who = this.mixed ? `Split screen · room ${this.tv?.code || "..."} · ${this.slots.length} players` : this.mode === "tv" ? `TV · room ${this.tv!.code || "..."} · ${this.slots.length} of ${TV_SEATS} phones` : `Couch · ${this.slots.length} players`;
    const perf = this.fpsOn ? ` · ${Math.round(this.perf.fps)} FPS · ${(this.perf.tris / 1e6).toFixed(2)}M tris · x${this.perf.ratio}` : "";
    return `${this.sim.level.name} · ${who} · ${this.match.phase === "waiting" && this.mode === "tv" && !o.botFill ? "warm-up" : rule}${perf}`;
  }

  private showCouchLobby(): void {
    const room = this.room!;
    const names = this.slots.map(slot => `${this.profile(slot).name} · ${OPERATORS[this.profile(slot).operator].name}`);
    const stamp = JSON.stringify([this.tv?.code, names, this.localSeats]);
    if (stamp === this.lobbyStamp) return;
    this.lobbyStamp = stamp;
    const buttons = this.slots.length ? [{ text: "Start match", action: () => {
      this.sound.resume();
      room.begin(room.owner);
      this.couchLobby = false;
      this.showBar();
    } }] : [];
    for (const slot of this.localSeats) {
      if (slot !== undefined) buttons.push({ text: `${this.profile(slot).name}: Next operator`, action: () => {
        this.couchOperator(slot, 1);
        this.showCouchLobby();
      } });
    }
    this.overlay.bar(`Split screen · Room ${this.tv?.code || "…"}`, names, buttons, "", "lobby");
  }

  private spectatorJoinButton(button: (text: string, action: () => void) => BarButton) {
    return button(this.queued ? "Leave join queue" : "Join game", () => {
      if (this.queued) {
        this.session?.cancelClaim();
        this.queued = false;
        this.showBar();
      } else this.claimSeat(true);
    });
  }

  private showBar(): void {
    if (this.couchLobby) { this.showCouchLobby(); return; }
    const button = (text: string, action: () => void, icon?: string, on?: boolean) =>
      ({ text, icon, on, action: () => { this.sound.resume(); shell.resumeGame(); action(); } });
    if (this.finished) {
      const w = this.match.winners;
      const rows = this.sim.kos.flatMap((score, i) => this.active[i] || this.room?.present[i] || this.session?.latest?.present[i] ? [`${this.profile(i).name} · ${score} KOs`] : []);
      const buttons = [];
      if (this.onlineSplit && this.session) {
        if (this.session.options.visibility === "public") buttons.push(button("Next match", () => this.session?.transport.send({ t: "next" })));
        buttons.push(button("Rematch", () => this.session?.transport.send({ t: "rematch" })));
      }
      if (this.room) buttons.push(button("Rematch", () => { this.room!.restart(this.room!.owner >= 0 ? this.room!.owner : 0); shell.resumeGame(); }));
      if (this.replay) buttons.push(button("Yeet of the match", () => this.playReplay()));
      if (this.session?.watching) buttons.push(this.spectatorJoinButton(button));
      buttons.push(button("Back to menu", () => shell.quitToTitle()));
      this.overlay.bar(`Match complete · ${w.length === 1 ? `${this.profile(w[0]).name} wins` : "Draw"}`, rows, buttons, "", true);
    } else if (this.onlineSplit && this.session) {
      this.overlay.bar(this.sim.level.name, [], [
        ...(this.match.phase === "waiting" && this.session.latest?.owner === this.session.slot ? [button("Start match", () => this.session?.transport.send({ t: "start" }))] : []),
        button(this.session.code, () => { this.showLocalQr = !this.showLocalQr; this.showBar(); }),
        ...(this.showLocalQr ? [button("Close local join", () => { this.showLocalQr = false; this.showBar(); })] : []),
        button("Menu", () => shell.pauseGame(), BAR_ICONS.exit),
      ]);
    } else if (this.session) {
      // compact (2026-12-01): one row, the watched player's name and icon chips; the arrow keys also cycle
      this.overlay.bar(this.overview ? "Free fly" : this.profile(this.target).name, [], [
        button("Previous player", () => this.cycle(-1), BAR_ICONS.prev), button("Next player", () => this.cycle(1), BAR_ICONS.next),
        button("Free fly · WASD / Q E", () => { this.overview = true; this.showBar(); }, BAR_ICONS.overview, this.overview),
        this.spectatorJoinButton(button),
        button("Back to menu", () => shell.quitToTitle(), BAR_ICONS.exit)], `Watching ${this.session.code} ·`);
    } else this.overlay.bar(this.barLine());
  }

  /**
   * The captain's phone picked another map, mode or bot count: reconfigure the room (owner only), tell the phones,
   * and rebuild this world on the new level with the same room and connections (handedOff keeps them open).
   */
  private captainSetup(slot: number, options: Partial<RoomOptions>): void {
    const room = this.room!, tv = this.tv!;
    if (!room.reconfigure(slot, options)) return;
    tv.announce();
    Log.info("yeet", `TV_SETUP ${room.options.level} ${room.options.mode} bots=${room.options.botCount ?? 0}`);
    this.handedOff = true;
    prepareTv({ tv: true, options: room.options, keep: { room, host: tv } });
    shell.worldOption = room.options.level; shell.startGame("main");
  }
  private handedOff = false;

  dispose(): void {
    if (shell.localSeatOptions === this.couchSeatOptions) shell.localSeatOptions = null;
    renderBudget.split = 1;
    this.stopCastReport(); if (!this.handedOff) this.tv?.close(); this.joinScreen?.dispose();
    this.overlay.dispose(); this.chat?.dispose(); window.removeEventListener("keyup", this.keyUp);
    this.canvas.removeEventListener("pointermove", this.moveSpectator);
    this.canvas.removeEventListener("wheel", this.zoomSpectator);
    window.removeEventListener("blur", this.stopFlying);
    for (const view of this.views) { view.replay?.dispose(); view.guide.dispose(); view.hud.dispose(); view.gun.dispose(); }
    this.session?.close(); this.controls?.dispose(); this.cinema.dispose(); this.hudLayer.remove();
    this.sound.dispose(); this.fx.dispose(); this.pickups.dispose(); this.props.dispose(); this.surroundings.dispose(); this.scenery.dispose(); this.roomView.dispose();
    for (const op of this.actors) op.dispose();
    this.canvas.removeEventListener("click", this.resumeSound); window.removeEventListener("keydown", this.key);
    disposeVinishVfx();
  }
}

// ---------------------------------------------------------------------------
// End of ArenaWorld.ts
// ---------------------------------------------------------------------------
