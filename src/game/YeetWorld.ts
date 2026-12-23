// ---------------------------------------------------------------------------
// YeetWorld.ts
// Purpose : The toy's play world: runs the engine-free YeetSim at a fixed step and draws it: gray-box room, target
//           dummies (that shoot back in Fight Back), gun pickups, the gun in your hands, tracers, balls, screen shake,
//           the HUD, sounds, and a third-person camera while you tumble or are knocked out.
// Usage   : Registered in src/main.ts as world "main". The menu picks the level (Play = Fight Back, Sandbox =
//           shell.worldOption "sandbox"); ?level=sandbox|fight overrides it. ?play skips the title; ?play&autoplay
//           runs the scripted tour in the Sandbox (src/core/yeet/autoplay.ts) and logs YEET_AUTOPLAY_DONE.
// Notes   : PROTOTYPE (Toy tier). All feel numbers live in src/core/yeet/tuning.ts. The sim owns the rules; this
//           file only turns input into YeetInput and events into effects. Esc frees the mouse and opens pause.
//           Right mouse aims: the view zooms, mouse speed scales with the zoom, and shots fire centred (full push,
//           little twist, tight spread). Firing anything but the Gatling Copter knocks you out of zoom for the
//           recoil (AIM_KNOCK s); still holding right click, you zoom back in. ?aim holds aim during autoplay.
//           Shift sprints (stamina); one-shot presses that land in a frame with no sim step carry to the next.
//           Tumbling (run-and-gun) or knocked out: the camera pops out behind you to watch your body flail
//           (reduce motion keeps first person). Sound: src/game/yeet/sound.ts; audio starts on the first click.
//           DEBUG: ?debug logs sim events on the "yeet" channel; ?weapon=0..3 starts with that gun in hand;
//           ?tumble trips a tumble 1 s in (logs YEET_MARK_tumble 0.4 s later, ?hold=tumble freezes there).
//           ?yeetreap (in a bot duel) hooks the bot 1 s in and YEETREAPs it (YEET_MARK_hook, YEET_MARK_yeetreap; a
//           crash fails smoke; ?hold=hook freezes on the hook).
//           ?boom=<i> blows up the level's explosive i 1 s in (YEET_MARK_boom; ?hold=boom freezes on the fireball).
//           ?shake=left|right|up|down plays one touch shake move 1 s in (YEET_MARK_shake; ?hold=shake freezes there).
//           ?hero fires Reaper's Kick straight down 1 s in (YEET_MARK_hero mid hero landing, ?hold=hero freezes).
//           ?showcase holds the camera in front of your third-person operative (art review);
//           ?flash holds the muzzle flash on (stills). &pose=kneel|fling|
//           tumble|run|aim|ko forces that pose; &side=<rad> turns the camera round you (0 behind, 3.14 in front).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// Updated : 2026-11-21 with Claude (Opus 5.5, claude-opus-5-5): playtest 3: levels, pickups, AI, tumbles, zoom
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { cycleWeapon, weaponInputSlot } from "../core/yeet/tuning";
import { roomInvite, roomPreferences } from "./net/roomPresentation";
import { Log } from "../core/log";
import { getUpSeconds } from "../core/yeet/operatorMoves";
import { effectiveShake } from "../core/settings";
import { Shake } from "../core/shake";
import { rayArena, type Arena } from "../core/yeet/arena";
import { AUTOPLAY_SECONDS, autoplayStep } from "../core/yeet/autoplay";
import { levelById } from "../core/yeet/levels";
import { levelLookFor, underRoof } from "../core/yeet/levelLook";
import { parseMatch } from "../core/yeet/matchSetup";
import { buildProps } from "./yeet/props";
import { NO_INPUT, PLAYER_CODE, YeetSim, downFor, type PlayerState, type TaggedEvent, type YeetEvent, type YeetInput } from "../core/yeet/sim";
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import { buildSurroundings, hazeFor } from "./yeet/surroundings";
import { aimDir, len, normalize, vec, type Vec3 } from "../core/yeet/vec";
import { ShakeRunner, type ShakeDir } from "../core/yeet/shake";
import { QuickTutorial, tutorialLevel, TUTORIAL_PAD, STATIONS } from "../core/yeet/tutorial";
import { tutorialTake, voiceDevice } from "../core/yeet/tutorialVoice";
import { DEFAULT_BINDINGS } from "../core/bindings";
import { TUTORIAL_BOARDS } from "../core/yeet/tutorialLayout";
import { COMBAT_PAD_BUTTONS, stickShakeDirection } from "../core/yeet/couch";
import { recordLocalWeaponKo } from "./weaponKos";
import { combatAimAssist, combatShake, combatShakeLook, combatSight, sakuraComboTurn } from "./combatAssistance";
import { padButtonName } from "../shell/input";
import { tutorialPrompt } from "./yeet/tutorialPrompts";
import { tutorialTargets } from "./yeet/tutorialTargets";
import { TutorialBillboard } from "./yeet/tutorialBillboard";
import { shell } from "../shell/app";
import { FpsInput, type FpsFrame } from "./fpsInput";
import { TouchControls, type TouchFrame } from "./touchControls";
import { DuelLink, onlineInvite } from "./net/duelLink";
import { OnlineSplit } from "./net/onlineSplit";
import { PadJoinWatch } from "../core/yeet/padJoin";
import { koRoll, settleRoll } from "../core/yeet/koRoll";
/** Keyboard or mouse-look this recently means player 1 is on keyboard and mouse, so any pad's A joins. */
const PAD_JOIN_KEYBOARD_MS = 3000;
import { takeParty } from "./net/partySession";
import { BotBrain } from "../core/yeet/bot";
import { botName, isPersona, PERSONA_DATA } from "../core/yeet/botPersonas";
import { INTERP_MS } from "./net/remote";
import type { World } from "./threeHost";
import { makeDummy, makeStars, PIVOT, type DummyFigure, type Stars } from "./yeet/figures";
import { makeOperative, type Operative } from "./yeet/operative";
import { loadLevelArt } from "./yeet/levelArt";
import { FIRST_PERSON_GRIPS } from "./yeet/firstPersonGrips";
import { blendGrip, THIRD_PERSON_GRIPS } from "./yeet/thirdPersonGrips";
import { setOffsetOverride } from "./yeet/operatorGripOffsets";
import { isGripStorageKey, makeGripEditor, savedEditorPresets, type EditorPresets, type GripAdjustment } from "./yeet/gripEditor";
import { addReloadEditor } from "./yeet/reloadEditor";
import { GripCopier } from "./yeet/gripCopier";
import { heroLandingBodyDrop, inputFromPlayer, weaponAnimationState, type PoseInput } from "./yeet/operativePose";
import { Effects } from "./yeet/effects";
import { loadVinishVfx, disposeVinishVfx } from "./yeet/vinishVfx";
import { loadTerrainTextures } from "./yeet/terrainMaterials";
import { YeetHud } from "./yeet/hud";
import { alignReaperScope } from "./yeet/scopedAim";
import type { WeaponSights } from "./yeet/reticleSettings";
import { PickupViews } from "./yeet/pickups";
import { tutorialTakeExists, YeetSound } from "./yeet/sound";
import { buildRoom } from "./yeet/room";
import { SCOPE_AT, Viewmodel } from "./yeet/viewmodel";
import { fovForAspect } from "../core/yeet/view";
import { ART_WEAPONS, healthPackPreviewArt, isArtPreview, loadGripOperators, loadMeshyArt, operativeArt, shieldPreviewArt } from "./yeet/meshyArt";
import { loadOperatorArt } from "./yeet/operatorArt";
import { firearmId } from "../core/yeet/tuning";
import { shieldStatus } from "../core/yeet/equipment";
import { hitBearing } from "./yeet/hudLayout";
import { SceneryViews } from "./yeet/scenery";
import { KILLCAM, captureReplayFrame, captureReplaySounds, type ReplayFrame, type ReplayClip, type ReplaySound } from "../net/highlight";
import { MatchReplay } from "./yeet/matchReplay";
import { localProfile } from "./playerProfile";
import { Barks } from "./yeet/barks";
import { MovementSounds } from "./yeet/movementSounds";
import { GunSounds } from "./yeet/gunSounds";
import { OPERATORS, type OperatorId, type PlayerProfile, OPERATOR_IDS } from "../net/profile";
import { readAuto, RespawnScreen } from "./respawnScreen";
import { GrenadeGuide } from "./yeet/grenadeGuide";
import { ScoreOverlay } from "./yeet/scoreOverlay";
import { falloffDb } from "../core/soundFalloff";
import { replaySoundNames } from "./yeet/replaySounds";
import { matchCues, type CueMatch } from "../core/announcerCues";
import { KillStreaks } from "../core/killStreak";

// ---- Tunables (presentation only; gameplay numbers are in tuning.ts) ----------
const SUITS: Array<[string, string]> = [
  ["#e53935", "Red"], ["#1e88e5", "Blue"], ["#fdd835", "Yellow"], ["#43a047", "Green"], ["#8e24aa", "Purple"], ["#fb8c00", "Orange"],
];
const PLAYER_SUIT = "#3d4b75"; // the keyframes' navy (tints the operative's fabric texture; the sleeves match)
/** Duel: how each player looks to the other (blue and orange read apart for colour-blind players too). */
const DUEL_SUITS = ["#1e88e5", "#fb8c00"];
/** The kill feed's verb for a pvpDown's `how` (a weapon, or a named move). */
function killVerb(how: string | undefined): string {
  if (how === "yeetreap") return "YEETREAPED";
  if (how === "blast") return "EXPLODED";
  if (how === "bonk") return "BONKED";
  if (how === "shark") return "FED TO THE SHARK";
  return (how && DOWN_VERB[how as WeaponId]) || "KNOCKED OUT";
}

const DOWN_VERB: Record<WeaponId, string> = {
  shield: "BASHED",
  pistol: "PEA'D", shotgun: "BLASTED", sniper: "YEETED", copter: "SHREDDED", reaper: "REAPED", sakura: "SLICED",
  rocket: "ROCKETED", grenade: "FRAGGED", axe: "AXED",
};
const FIRE_POP: Partial<Record<WeaponId, string>> = { shotgun: "BLAM!", sniper: "KRAK!", reaper: "KRAK!" };
const FIRE_SOUND: Record<WeaponId, string> = {
  shield: "bonk",
  pistol: "pea", shotgun: "boom", sniper: "krak", copter: "brrt", reaper: "krak", sakura: "revolver",
  rocket: "lob", grenade: "lob", axe: "lob",
};
/** Reload sounds per gun (SnakeF8 handling takes, A-0027); a gun not listed uses the pistol's "reload" / "loaded". */
const RELOAD_SOUND: Partial<Record<WeaponId, string>> = {
  shotgun: "reload_shotgun", sniper: "reload_sniper", reaper: "reload_sniper", copter: "reload_copter", sakura: "reload_revolver",
};
const LOADED_SOUND: Partial<Record<WeaponId, string>> = {
  shotgun: "loaded_shotgun", sniper: "loaded_sniper", reaper: "loaded_sniper", copter: "loaded_copter", sakura: "loaded_revolver",
};
/** Reaper's Kick flips, seen from inside: a full turn of the camera over flipTime (none with reduce motion). */
const FLIP_AXIS = { backflip: [1, 0], frontflip: [-1, 0], cartwheel: [0, 1] } as const;
const SHAKE_TO_RAD = 0.0025; // shake offset pixels -> camera wobble radians
const HARD_LANDING = 14; // m/s
const CHASE = { back: 5, up: 2.2, blend: 0.18 };
const CAMERA_CLEARANCE_RECOVERY = 0.18; // seconds to recover most of the pullback after clearing a corner
const TUTORIAL_MOUSE_PITCH_STEP = Math.PI / 12; // 15 degrees per rendered frame for batched mouse input
/** Gatling Copter flight (playtest 2026-11-29): `rise` m above where you last stood, the camera pulls out `back` m
 *  behind your aim and `up` m above, over `blend` s; you keep steering and aiming with it. */
const FLIGHT = { rise: TUNING.copter.flightRise, back: 6, up: 1.6, blend: 0.45, hideBody: 2 }; // third-person camera: metres behind and above, seconds to swing out
/**
 * Launch camera kick-out (GDD art direction): a "YEET!" launch swings the camera out to your right side, low and a
 * little behind, for `out + hold + back` s, then snaps back. Only launches of `minSpeed` m/s or more, at most once per `cooldown` s, never while zoomed.
 * Boomstick launches never pop out (the first-person legs show those); a hero landing always does, for the kneel,
 * even with C off or while aiming. C toggles the launch pops (remembered on this device); reduce motion stops all.
 */
const KICK = { out: 0.15, hold: 0.3, back: 0.25, cooldown: 6, minSpeed: 18, side: 1.15, distance: 4, up: 0.8, maxAim: 0.3 };
const KICK_KEY = "yeetpowder.launchCamera";
/** Crowd reactions: seconds of airtime that earn an "ooooh" (a Boomstick floor launch is about 1.5 s up and down). */
// oohAir: seconds airborne before the crowd's "ooooh"; bigAirHeight: metres above the take-off point before the
// announcer's "Look at that air!" (playtest 2026-11-30: at 1.1 s it fired constantly and stepped on "Hero landing")
/** Seconds of silence between lines said in a row. */
const ANNOUNCE_GAP = 0.25;
const CROWD = { oohAir: 1.1, bigAirHeight: 12, bigAirVoiceMs: 15_000 };
/** ?showcase camera: in front of you, a little to your right, close and at chest height. */
const SHOWCASE = { side: Math.PI - 0.6, distance: 1.9, up: 0.1 };
const AIM_KNOCK = 0.45; // s out of zoom after a shot (the recoil animation), then back in if right click is held // third-person camera: metres behind and above, seconds to swing out

interface DummyView {
  fig: DummyFigure;
  stars: Stars;
  quat: THREE.Quaternion;
  name: string;
  lastWeapon: WeaponId | "crash" | "yeetreap";
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const LYING = new THREE.Quaternion().setFromAxisAngle(X_AXIS, -Math.PI / 2);
/** A figure faces +Z; to face the sim's yaw it turns by yaw + PI. */
const facing = (yaw: number, out = new THREE.Quaternion()) => out.setFromAxisAngle(Y_AXIS, yaw + Math.PI);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** Seconds a third-person slash sweep takes (presentation only). */
const SLASH_ANIM = 0.28;
/** A remote player's or the bot's current flip and slash (seconds since each began). */
interface OtherAnim {
  flipT: number;
  kind: keyof typeof FLIP_AXIS;
  side: number;
  slashT: number;
}

export class YeetWorld implements World {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly cinema: MatchReplay;
  private readonly grenadeGuide: GrenadeGuide;
  private readonly training = shell.tutorialLoading;
  private readonly partySession = this.training ? null : takeParty();
  private readonly autoplay = !this.training && !this.partySession && shell.params.has("autoplay");
  private readonly artPreview = !this.training && !this.partySession && isArtPreview(shell.params.get("art-preview"));
  private readonly animationSandbox = import.meta.env.DEV && !this.training && !this.partySession
    && shell.params.get("art-preview") === "weapon-animations";
  private readonly editingGrips = this.artPreview && shell.params.has("grip-editor") && !shell.params.has("noart");
  private previewControls: HTMLDivElement | null = null;
  private sandboxWeaponSelect: HTMLSelectElement | null = null;
  private sandboxReloadPending = false;
  private reloadEditor: ReturnType<typeof addReloadEditor> | null = null;
  private editorReload: ReturnType<ReturnType<typeof addReloadEditor>["update"]> | null = null;
  private gripState: string | undefined;
  private gripUltraUntil = 0;
  private gripGrenadeUntil = 0;
  private sandboxGrips: { first: EditorPresets; third: EditorPresets } | null = null;
  private readonly onSandboxGripStorage = (event: StorageEvent): void => {
    if (isGripStorageKey(event.key)) this.loadSandboxGrips();
  };

  private loadSandboxGrips(): void {
    this.sandboxGrips = { first: savedEditorPresets(true, FIRST_PERSON_GRIPS), third: savedEditorPresets(false, THIRD_PERSON_GRIPS) };
  }

  private gripEditor: ReturnType<typeof makeGripEditor> | null = null;
  /** The operator picked in a grip editor's list (null: the player's own, from the profile). */
  private editorOperator: OperatorId | null = null;
  /** First-person grip editor: the gunblade state on show, time since its last preview cut, and the cut count. */
  private gripStateShown = "";
  /**
   * A grip copy between views (gripCopier.ts) wearing a grip on the third-person body: the grip and stance it wears,
   * frames left before it resolves, and the resolve. null: the body wears the editor's own grip.
   */
  private gripCopyBody: { grip: GripAdjustment; aimed: boolean; frames: number; done: () => void } | null = null;
  private gripSlashT = Infinity;
  private gripSlashCombo = 0;
  private equipment: "shield" | "health" | null = null;
  private levelArt: Awaited<ReturnType<typeof loadLevelArt>> | null = null;
  private readonly previewKey = (event: KeyboardEvent): void => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || !this.previewControls) return;
    const button = this.previewControls.querySelector<HTMLButtonElement>(`button[data-code="${CSS.escape(event.code)}"]`);
    if (!button || button.disabled) return;
    event.preventDefault();
    button.click();
  };
  private readonly editingFirstPerson = !this.training && shell.params.get("grip-editor") === "first-person";
  private gripPreviewTime = 0;
  private gripPreviewWeapon: WeaponId | null = null;
  /** Duel vs bot (menu "Duel vs bot", or ?level=duel&bot=easy|medium|hard): offline, the bot is player 2. */
  /** Which level and who against (matchSetup.ts): the menu's world option or ?level / ?opp / ?bot. */
  private readonly match = parseMatch({
    level: this.animationSandbox ? "sandbox" : this.artPreview
      ? (["island", "industrial", "junkyard"].find((id) => id === shell.params.get("level")) ?? "sandbox")
      : shell.params.get("level"),
    world: shell.worldOption,
    bot: this.artPreview || this.animationSandbox ? null : shell.params.get("bot"),
    opp: this.artPreview || this.animationSandbox ? "static" : shell.params.get("opp"),
  });
  private readonly botSkill = this.training || this.partySession || this.autoplay ? null : this.match.bot;
  private readonly levelId = this.training ? "tutorial" : this.partySession?.options.level ?? (this.autoplay ? "sandbox" : this.match.levelId);
  /** Online duel: the connection, prediction and lobby (null in single player and against a bot). */
  private readonly link = this.partySession ? new DuelLink(shell.params, this.partySession)
    : this.levelId === "duel" && !this.botSkill ? new DuelLink(shell.params) : null;
  private readonly sim = this.link ? this.link.predictor.sim : new YeetSim(TUNING,
    this.training ? tutorialLevel() : YeetWorld.levelFor(this.levelId, !!this.botSkill, this.match.stillDummies), this.botSkill ? 2 : 1);
  private readonly tutorial = this.training ? new QuickTutorial(this.sim) : null;
  private readonly showTutorialTargets = this.training ? tutorialTargets(this.scene) : null;
  private readonly tutorialSign = this.training ? new TutorialBillboard(this.scene) : null;
  private readonly tutorialPistolSign = this.training ? new TutorialBillboard(this.scene) : null;
  private readonly tutorialLaunchSign = this.training ? new TutorialBillboard(this.scene) : null;
  private padSprint = false;
  /** The bot's brain (src/core/yeet/bot.ts). Its seed only varies matches (?botseed=N replays one). */
  private readonly botSeed = Number(shell.params.get("botseed") ?? Math.floor(Math.random() * 1e6));
  /** ?persona=sniper|boom|sword: the bot plays as that persona (botPersonas.ts); unset, the all-round bot. */
  private readonly botPersona = isPersona(shell.params.get("persona")) ? shell.params.get("persona") as "sniper" | "boom" | "sword" : null;
  private readonly brain = this.botSkill
    ? new BotBrain(TUNING, 1, this.botSkill, this.botSeed, this.botPersona)
    : null;
  /** ?debug against a bot: its aim and goal lines (the label is in the HUD). */
  private readonly botLines = this.brain && shell.params.has("debug") ? YeetWorld.makeBotLines() : null;
  /** Duel: every player's figure (yours is hidden), and their tumble angles. */
  private readonly others: Operative[] = [];
  private killFrames: ReplayFrame[] = [];
  private nextKillFrame = 0;
  private killSounds: ReplaySound[] = [];
  private killView: { slot: number; name?: string; at?: number; camera?: ReplayClip["camera"]; environment?: ReplayClip["environment"]; how?: string } | null = null;
  private resultReplay: (() => void) | null = null;
  private readonly copterMarks = new THREE.Group();
  private readonly copterRing = new THREE.RingGeometry(.54, .64, 28);
  private readonly copterGlow = new THREE.SphereGeometry(.67, 12, 8);
  private readonly copterRingMaterial = new THREE.MeshBasicMaterial({ color: "#ff67bf", transparent: true, opacity: .85, depthWrite: false, side: THREE.DoubleSide });
  private readonly copterGlowMaterial = new THREE.MeshBasicMaterial({ color: "#ff3599", transparent: true, opacity: .19, depthWrite: false, blending: THREE.AdditiveBlending });
  private readonly otherRoll: number[] = [];
  /** Other players' (and the bot's) flips and slashes, from their events, acted out by their figures. */
  private readonly otherAnim: OtherAnim[] = [];
  /** The bot's right mouse this step (its figure raises the gun). */
  private botAiming = false;
  /** Duel: look changes waiting for the next sim step (they travel with the input). */
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly room = buildRoom(this.sim.arena, { cutaway: shell.params.has("mapview"), replaceBoxes: this.artPreview });
  /** The new levels' cars, trucks, tanks, drums, scenery, water and shark (props.ts). */
  private readonly props = buildProps(this.sim.level, this.sim.explosives, this.sim.projectiles);
  private readonly surroundings = buildSurroundings(this.sim.level);
  private readonly scenery = new SceneryViews(this.sim.level, this.sim.explosives, this.props, this.sim.yard);
  private readonly views: DummyView[] = [];
  private readonly body: Operative; // you, seen from outside (tumbles, the launch camera, hero landings)
  private pickups: PickupViews;
  private pickupCount = 0;
  private readonly balls: THREE.Mesh[] = [];
  private readonly ballGeo = new THREE.SphereGeometry(TUNING.ai.ballRadius, 12, 8);
  private readonly ballMat = new THREE.MeshStandardMaterial({ color: "#ff5722", emissive: "#ff3d00", emissiveIntensity: 0.6 });
  private readonly vm = new Viewmodel();
  private readonly fx: Effects;
  private readonly sound = new YeetSound();
  private readonly barks = new Barks(this.sound);
  private readonly moves = new MovementSounds(this.sound);
  private readonly gunSounds = new GunSounds(this.sound);
  private readonly hud: YeetHud;
  /** DEBUG ?hud-demo: sample HUD feedback every 2 s (stamps, feed, notice, hit), for checking the look in play. */
  private readonly hudDemo = shell.params.has("hud-demo");
  private hudDemoT = 0.5;
  private readonly scoreOverlay: ScoreOverlay | null;
  private readonly fps: FpsInput;
  /** Phones and tablets (or ?touch): the on-screen stick and buttons, else null. */
  private touch: TouchControls | null = null;
  private readonly roomNote = document.createElement("div");
  private roomLesson = 0;
  /** This frame's touch input (move, jump, sprint go into frameInput). */
  private tf: TouchFrame | null = null;
  /** A weapon slot tapped on the HUD since the last frame, or -1. */
  private slotTap = -1;
  private readonly shake = new Shake({ maxOffset: 10, maxAngle: 0.04 });
  private readonly canvas: HTMLElement;
  private acc = 0;
  private time = 0;
  /** 0 (hip) .. 1 (aimed), eased toward the right mouse button. */
  private aim = 0;
  /** The zoom's fov (degrees) before the screen-shape widening (view.ts); hip fire is TUNING.aim.hipFov. */
  private scopeSights?: WeaponSights;
  private tipTime = 0;
  private aimFov: number = TUNING.aim.hipFov;
  /** Touch shake moves (shake.ts): the move playing, then its lock-on. */
  private readonly shakeRun = new ShakeRunner();
  /** > 0: a shot knocked you out of zoom for this many more seconds. */
  private aimKnock = 0;
  /** An aimed Spin Doctor shot ends aiming until aim is let go and pressed again (tablet playtest 2026-11-28). */
  private aimDropped = false;
  /** The gun in hand last frame: a switch drops aim (playtest 2026-11-29: a new gun always starts unaimed). */
  private aimWeapon = "";
  /** One-shot presses from a frame that ran no sim step (fast monitors): used by the next step. */
  private carry: YeetInput | null = null;
  private readonly forceAim = shell.params.has("aim");
  private readonly debugTumble = shell.params.has("tumble");
  /** ?hero: 1 s in, fire Reaper's Kick straight down (a backflip, then a hero landing; logs YEET_MARK_hero). */
  private readonly debugHero = shell.params.has("hero");
  /** ?yeetreap (with ?bot=): 1 s in, hook the bot with Reaper's Kick and YEETREAP it (logs YEET_MARK_yeetreap). */
  private readonly debugReap = shell.params.has("yeetreap");
  /** ?shake=left|right|up|down: one shake 1 s in (no phone needed), YEET_MARK_shake 0.35 s later (?hold=shake). */
  private readonly debugShake = (["left", "right", "up", "down"] as const).find((d) => d === shell.params.get("shake")) ?? null;
  private shakeFired = false;
  /** ?boom=<i>: explosive i blows up 1 s in (YEET_MARK_boom 0.12 s later: the fireball at its biggest). */
  private readonly debugBoom = shell.params.has("boom") ? Number(shell.params.get("boom") || 0) : -1;
  private reapStart = -1;
  private heroFired = false;
  /** ?showcase: the camera stays in front of your operative; ?pose=...: force a pose (art review stills). */
  private showcase = shell.params.has("showcase") || (this.editingGrips && !this.editingFirstPerson);
  private readonly forcePose = shell.params.get("pose");
  /** ?flash: hold the muzzle flash on (first person and your operative), for stills of it. */
  private readonly debugFlash = shell.params.has("flash");
  /** ?vfx=impact|explosion|slash: preview ahead of the camera; ?hold=vfx freezes it for review. */
  private readonly debugVfx = shell.params.get("vfx");
  private vfxShown = false;
  /** ?side=<rad>: the showcase camera's angle round you (0 behind, pi in front). */
  private showcaseSide = Number(shell.params.get("side") ?? (this.animationSandbox
    ? (shell.params.has("reload-editor") ? -1.65 : 1.65) : SHOWCASE.side));
  private tumbled = false;
  /** 0 = first person .. 1 = the chase camera (tumbling or knocked out). */
  private third = 0;
  private cameraClearance: number | null = null;
  private pendingTutorialPitch = 0;
  /** The copter flight camera's blend (0 first person .. 1 pulled out) and the height you last stood at. */
  private flight = 0;
  private groundY = 0;
  private chaseYaw = 0;
  private bodyRoll = 0;
  private kos = 0;
  /** The respawn screen (respawnScreen.ts): up while you are knocked out. */
  private respawn: RespawnScreen | null = null;
  /** Who knocked you out last, for the respawn screen's icon (a player's operator; none for dummies). */
  private killerOp: PlayerProfile["operator"] | undefined;
  private flipT = 99;
  /** Launch kick-out: seconds since it started (99 = idle), when it may next play, and whether it is on. */
  private kickT = 99;
  private kickReady = 0;
  /** Seconds in the air this flight, and whether the crowd has ooh'd at it yet. */
  private airT = 0;
  /** When the next tutorial narration may start (performance.now ms). */
  private voiceFreeAt = 0;
  private readonly tutorialLore: string[] = [];
  private narratedTutorialStep = "";
  private readonly narratedTutorialCues = new Set<string>();
  private lastMatch: CueMatch | null = null;
  private readonly streaks = new KillStreaks();
  private lastKos = 0;
  /** SPAWN was locked last frame (for "Back in!" the moment it unlocks). */
  private spawnLocked = false;
  /** You were knocked out last frame (for the knocked-out and spawn-in lines). */
  private wasDown = false;
  /** Height the current flight started from, and whether it already earned "Look at that air!". */
  private takeoffY = 0;
  private bigAired = false;
  private lastBigAirVoiceAt = -Infinity;
  private oohed = false;
  private kickHold: number = KICK.hold;
  private kickSide: number = KICK.side;
  private kickOn = YeetWorld.loadKickSetting();
  private flipKind: keyof typeof FLIP_AXIS = "backflip";
  /** +1 cartwheel to the right (D), -1 to the left (A). */
  private flipSide = 1;
  private killer = "";
  private selfKnockout = false;
  private autoplayDone = false;
  /** ?hold=<mark>: the tour stopped at that moment (everything frozen, still drawn). */
  private held = false;
  private readonly marks: Array<[number, string]> = [[1.0, "pistol"], [2.3, "launch"], [4.1, "spin"], [8, "copter"], [15, "crash"]];
  private stats = { hits: 0, top: 0, bonks: 0 };
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly qA = new THREE.Quaternion();
  private readonly qB = new THREE.Quaternion();
  private readonly lookM = new THREE.Matrix4();
  private readonly onCanvasDown = (event: MouseEvent) => {
    if (this.editingGrips || event.button !== 0 || this.partySession?.input === "gamepad" || this.partySession?.input === "touch") return;
    this.sound.resume(); // a click is what browsers need before audio may start
    if (!this.fps.locked && shell.top?.gameplay) this.fps.lock();
    shell.restoreGameFullscreen();
  };
  /** Was the local player alive last frame (spawn = dead to alive). */
  private wasAlive = true;
  /** Heal ticks already played in this treatment (one per TUNING.supplies.healTick s). */
  private healTicks = 0;

  private captureMouseOnSpawn(): void {
    const padOrTouch = this.touch !== null || this.partySession?.input === "gamepad" || this.partySession?.input === "touch"
      || shell.input.lastDevice.startsWith("pad_");
    if (this.fps.locked || padOrTouch || this.autoplay || this.editingGrips || !shell.top?.gameplay) return;
    this.sound.resume();
    this.fps.lock();
  }

  /** Healing sounds (playtest 2026-12-09, "needs sound"): a hiss as the pack opens, then a soft tick while it works. */
  private healSounds(healing: number): void {
    if (healing <= 0) { this.healTicks = 0; return; }
    const done = Math.floor((TUNING.supplies.applyTime - healing) / TUNING.supplies.healTick);
    if (done > this.healTicks) { this.healTicks = done; this.sound.play("heal_tick"); }
  }

  private readonly onLockChange = () => {
    this.pendingTutorialPitch = 0;
    // Esc frees the mouse: open the pause menu so the game never runs on without you
    if (!this.editingGrips && !this.fps.locked && !this.autoplay && !this.cinema.playing && !this.respawn?.visible
      && !this.showSelfKnockout && !this.resultReplay && this.link?.match?.phase !== "finished" && !this.link?.chat?.typing
      && shell.top?.gameplay) shell.pauseGame();
  };

  constructor(aspect: number) {
    window.addEventListener("keydown", this.noteKeyboard);
    window.addEventListener("mousemove", this.noteKeyboard);
    // an interior (the rooms have ceilings now): dark, with soft fog for depth (GDD: restrained lighting)
    this.scene.background = new THREE.Color("#1c1e22");
    this.scene.fog = new THREE.Fog("#30343a", 55, 170); // light fog: the keyframe has almost none, and the 24 m ceiling must not vanish
    this.camera = new THREE.PerspectiveCamera(fovForAspect(TUNING.aim.hipFov, aspect), aspect, 0.05, 300);
    this.camera.rotation.order = "YXZ";
    this.grenadeGuide = new GrenadeGuide(this.scene, TUNING.projectile.grenade.blast.radius);
    this.cinema = new MatchReplay(this.scene, this.camera, this.sim.arena);
    this.cinema.onCue = (id) => this.announce(id) > 0;
    this.cinema.onSound = (s, at) => {
      const db = at ? falloffDb(at.distanceTo(this.camera.position)) : 0;
      if (s.type === "yeet") return this.sound.yeet(s.speed ?? 0, db);
      for (const name of replaySoundNames(s)) this.sound.play(name, db);
    };
    if (this.link) this.link.onVoice = (id) => this.announce(id);
    const chat = this.link?.chat;
    if (chat) {
      chat.onOpen = () => this.fps.unlock(); // typing needs the mouse; onLockChange knows not to pause
      chat.onClose = () => {
        this.fps.lock();
        // the browser may refuse to take the mouse back at once: then pause, as for Esc, rather than run on unattended
        window.setTimeout(() => { if (!this.disposed && !chat.typing && !this.fps.locked && !this.touch) this.onLockChange(); }, 300);
      };
    }
    if (this.link) this.link.onMatchReset = () => {
      this.cinema.stop();
      this.killFrames = [];
      this.killSounds = [];
      this.nextKillFrame = 0;
      this.killView = null;
      this.resultReplay = null;
      this.padSprint = false;
      this.sound.dropLines();
      this.carry = null;
      this.lookYaw = this.lookPitch = 0;
      this.fps.take();
      this.touch?.letGo();
      shell.input.clearPresses();
    };
    if (this.link) this.link.onReplay = () => { this.resultReplay = () => {
      const link = this.link;
      if (!link?.match) return;
      this.sound.dropLines((id) => id === "match_point");
      link.setReplayPlaying(true);
      this.respawn?.update(null);
      const done = () => { link.setReplayPlaying(false); this.hud.setVisible(true); this.applyFov(); if (link.replay) this.announce("yotm_outro"); };
      this.lastMatch = link.match;
      const winners = link.match.winners;
      if (link.replay) this.cinema.play(link.replay, done, winners, link.slot);
      else this.cinema.showResult(captureReplayFrame(this.sim.time, this.sim.players, link.active),
        link.name(winners[0] ?? 0), winners, done, link.slot, link.profiles.map((p) => p.operator));
    }; };
    this.scene.add(this.camera, this.copterMarks);
    this.camera.add(this.vm.root);

    // cool fluorescent fill from above, warm bounce from the floor, and one overhead key for shadows
    const hemi = new THREE.HemisphereLight("#d6e2ef", "#4a3f33", 1.05);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight("#f3f1e6", 1.7);
    sun.position.set(6, 30, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -28;
    sc.right = sc.top = 28;
    sc.far = 90;
    this.scene.add(sun);
    this.scene.add(this.room.group);
    this.scene.add(this.props.group);
    this.scene.add(this.surroundings.group);
    if (this.sim.level.outdoor) {
      // open sky (Shark Island, the Industrial yard, the Junkyard): blue above, light haze, a stronger sun that
      // covers the whole level with its shadows
      const look = levelLookFor(this.sim.level.id); // the level's time of day (core/yeet/levelLook.ts)
      this.scene.background = new THREE.Color(look.background);
      this.scene.fog = new THREE.Fog(look.fog.colour, look.fog.near, look.fog.far);
      this.fogBase = { near: look.fog.near, far: look.fog.far };
      hemi.color.set(look.hemi.sky); hemi.groundColor.set(look.hemi.ground); hemi.intensity = look.hemi.intensity;
      sun.color.set(look.sun.colour);
      sun.intensity = look.sun.intensity;
      sun.position.set(...look.sun.position);
      sc.left = sc.bottom = -70;
      sc.right = sc.top = 70;
      sc.far = 180;
    }
    if (shell.params.has("mapview")) this.scene.fog = null;

    this.syncDummyViews();
    if (this.link || this.brain) {
      this.sim.players.forEach((_p, j) => {
        const fig = makeOperative(DUEL_SUITS[j % DUEL_SUITS.length]);
        fig.root.visible = false;
        this.scene.add(fig.root);
        this.others.push(fig);
        this.otherRoll.push(0);
        this.otherAnim.push({ flipT: 99, kind: "backflip", side: 1, slashT: 99 });
      });
    }
    this.body = makeOperative(OPERATORS[localProfile().operator].color || PLAYER_SUIT);
    this.body.setOperator(localProfile().operator);
    if (this.editingGrips) (window as unknown as { __gripBody?: unknown }).__gripBody = this.body; (window as unknown as { __setOffsets?: unknown }).__setOffsets = setOffsetOverride; // dev: measured by the grip tuning script
    this.body.setHp(1);
    this.body.root.visible = false;
    this.scene.add(this.body.root);
    if (this.animationSandbox) this.sim.pickups.splice(0); // all ten weapons are already owned
    this.pickups = new PickupViews(this.scene, this.sim.pickups);
    this.pickupCount = this.sim.pickups.length;

    this.fx = new Effects(this.scene);
    const host = document.getElementById("game")!;
    this.canvas = host.querySelector("canvas") ?? host;
    this.hud = new YeetHud(host, TUNING.weaponOrder);
    this.respawn = shell.params.has("mapview") ? null : new RespawnScreen(host, {
      i18n: shell.i18n, noart: shell.params.has("noart"),
      manualRespawn: this.sim.level.manualRespawn,
      onProfile: (p) => this.profileChanged(p),
      onOperatorStep: () => this.sound.play("popin"),
      onLeave: () => shell.quitToMenu(),
    });
    this.scoreOverlay = this.link ? null : new ScoreOverlay(() => this.sim.players.map((_, i) => `${i === 0 ? localProfile().name : this.playerName(i)} · ${this.sim.kos[i] + (i === 0 ? this.kos : 0)} KOs`));
    this.hud.setVisible(!shell.params.has("mapview"));
    this.fps = new FpsInput(this.canvas, host);
    this.syncRoomControls();
    this.roomNote.className = "room-view-note";
    this.roomNote.hidden = true;
    host.append(this.roomNote);
    if (this.tutorial) this.tutorial.includeShakeDrills = !!this.touch;
    if (this.touch) {
      this.hud.setTouch((i) => (this.slotTap = i));
      const touch = this.touch;
      shell.touchSettings = () => touch.openSettings(); // Settings > Controls > "Touch controls"
      Log.info("yeet", "touch controls on");
    }
    this.canvas.addEventListener("mousedown", this.onCanvasDown);
    document.addEventListener("pointerlockchange", this.onLockChange);
    // ?weapon=0..3 starts with that gun in hand (stills of each gun at rest)
    const startGun = TUNING.weaponOrder[Number(shell.params.get("weapon"))];
    if (!this.training && shell.params.has("weapon") && startGun) {
      if (!this.sim.player.owned.includes(startGun)) this.sim.player.owned.push(startGun);
      this.sim.player.weapon = startGun;
    }
    this.vm.show(this.sim.player.weapon);
    this.placeCamera(0);
    if (this.tutorial) {
      this.mountTutorial();
      this.drawTutorialSigns(0);
    }
    Log.info("yeet", `level ${this.sim.level.id}${this.autoplay ? " (autoplay tour)" : ""}`);
  }

  /** Loads the sounds while the loading screen shows. */
  async load(progress: (v: number) => void): Promise<void> {
    this.scene.add(this.scenery.group);
    // everything at once (playtest 2026-11-29: the stages one after another made the tablet's loading long);
    // the bar shows the sounds and the Meshy weapon art, the biggest parts
    // The weapon and operative art (~8 MB) no longer holds up the start (playtest 2026-11-29: long loads on the
    // tablet): the match opens with the code-built guns and swaps the art in when it arrives. Test runs
    // (navigator.webdriver) and the grip editor wait for it, so captures show the art; ?art-stream forces streaming.
    // Streamed, the art starts after the rest, so it does not share the connection with what the start needs.
    const loadArt = () => loadMeshyArt(() => {}, shell.params.has("noart"), shell.params.get("art-preview"));
    const stream = !this.editingGrips && (shell.params.has("art-stream") || !navigator.webdriver);
    // In stages again, as before 2026-11-29: everything at once fired dozens of downloads together and on a phone
    // over GitHub Pages some failed ("Failed to fetch"). The bar moves with each stage.
    progress(0.02);
    await this.scenery.load(shell.params.has("noart"));
    progress(0.15);
    await Promise.all([this.sound.load((v) => progress(0.15 + v * 0.55), this.sim.level.id,
      this.training ? voiceDevice(TouchControls.wanted(shell.params), shell.input.lastDevice, shell.settings.input.glyphs) : null), loadVinishVfx(), loadTerrainTextures()]);
    progress(0.75);
    if (!stream) await loadArt();
    if (stream) void loadArt().then(() => { if (!this.disposed) this.applyArt(); }).catch((err) => Log.warn("art", `weapon art failed, code-built guns stay (${String(err)})`));
    else this.applyArt();
    const skin = operativeArt();
    if (skin) for (const op of [this.body, ...this.others]) op.useSkin(skin);
    this.pickups.rebuildModels();
    if (this.artPreview && !shell.params.has("noart")) {
      this.levelArt = await loadLevelArt(this.sim.level, this.props, this.room.hideBox);
      if (!this.editingGrips && !this.previewControls) this.addPreviewControls();
    }
    if (this.animationSandbox && !this.previewControls) {
      this.loadSandboxGrips();
      window.addEventListener("storage", this.onSandboxGripStorage);
      this.addAnimationSandboxControls();
    }
    if (this.editingGrips && !this.gripEditor) {
      // The game's own operators (OPERATORS: the chosen models, and the colour variants of the default one), then in
      // third person the raw rigged sources the grips were first made on (assets_src/additional-art, dev only).
      const roster = OPERATOR_IDS.map((id) => ({ id, name: OPERATORS[id].name, scene: null, real: true }));
      const sources = this.editingFirstPerson ? [] : (await loadGripOperators()).map((o) => ({ ...o, name: `${o.name} (source rig)`, real: false }));
      const operators = [{ id: "operative", name: "Current operative", scene: skin, real: false }, ...roster, ...sources];
      this.gripEditor ??= makeGripEditor(document.getElementById("game")!, this.canvas, (id) => {
        if (!this.sim.player.owned.includes(id)) this.sim.player.owned.push(id);
        this.slotTap = TUNING.weaponOrder.indexOf(id);
      }, (side, pinned) => this.body.gripHandPosition(side, pinned),
      (side, pinned) => this.editingFirstPerson ? this.vm.captureGripHand(side, pinned) : this.body.captureGripHand(side, pinned), this.sim.player.weapon, this.showcaseSide, {
        options: operators.map(({ id, name, scene, real }) => ({ id, name, available: real || id === "operative" || scene !== null })),
        select: (id) => {
          const pick = operators.find((operator) => operator.id === id);
          this.editorOperator = pick?.real ? id as OperatorId : null;
          const operator = this.editorOperator ?? localProfile().operator;
          if (this.editingFirstPerson) { this.vm.setOperator(operator); return; }
          if (pick?.real || id === "operative") {
            this.body.setOperator(operator);
            void loadOperatorArt(operator).then((art) => { if (art && (this.editorOperator ?? localProfile().operator) === operator) this.body.useSkin(art); });
          } else this.body.useSkin(pick?.scene ?? skin);
        },
      }, this.editingFirstPerson ? FIRST_PERSON_GRIPS : THIRD_PERSON_GRIPS, this.editingFirstPerson,
      (want) => {
        const copier = new GripCopier(this.vm, this.body, (grip, stance, frames) => new Promise<void>((done) => {
          this.gripCopyBody = { grip, aimed: stance === "aimed", frames, done };
        }));
        return copier.copy(this.editingFirstPerson, want, this.gripEditor?.adjustment(want.weapon) ?? {});
      }, () => this.body.skinContext());
    }
    progress(0.8);
    if (shell.params.has("operative") && import.meta.env.DEV) {
      // dev server only: production builds leave the SWAT preview out (tools/optimize_assets.mjs DROP_DEV_MODELS)
      // the dummies only: your body is the code-built operative (operative.ts) since art pass 3
      await Promise.all(this.views.map((view) => view.fig.loadOperative?.()));
    }
    this.link?.markLoaded();
    progress(1);
    Log.info("yeet", `YEET_LEVEL_READY ${this.sim.level.id}`);
  }

  /** Swaps the loaded weapon and operative art in for the code-built stand-ins (at load, or later when streamed). */
  private applyArt(): void {
    for (const id of ART_WEAPONS) this.vm.rebuildGun(id); // the first-person guns were built before the art loaded
    this.vm.rebuildHealthPack();
    const skin = operativeArt();
    if (skin) for (const op of [this.body, ...this.others]) op.useSkin(skin);
    this.pickups.rebuildModels();
    this.props.refreshArt();
    Log.info("art", "YEET_ART_READY");
  }

  private disposed = false;

  dispose(): void {
    this.roomNote.remove();
    this.canvas.classList.remove("shared-controller-canvas");
    this.disposed = true;
    window.removeEventListener("keydown", this.noteKeyboard);
    window.removeEventListener("mousemove", this.noteKeyboard);
    if (this.tutorial) shell.tutorial = null;
    this.respawn?.dispose();
    this.scoreOverlay?.dispose();
    this.grenadeGuide.dispose();
    this.cinema.dispose();
    window.removeEventListener("keydown", this.previewKey);
    window.removeEventListener("storage", this.onSandboxGripStorage);
    this.previewControls?.remove();
    this.gripEditor?.dispose();
    this.link?.dispose();
    for (const f of this.others) f.dispose();
    this.sound.dispose();
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.canvas.removeEventListener("mousedown", this.onCanvasDown);
    this.fps.dispose();
    this.touch?.dispose();
    shell.touchSettings = null;
    this.hud.dispose();
    this.fx.dispose();
    this.vm.dispose();
    this.room.dispose();
    this.levelArt?.dispose();
    this.props.dispose();
    this.surroundings.dispose();
    this.scenery.dispose();
    this.pickups.dispose();
    this.body.dispose();
    disposeVinishVfx();
    this.ballGeo.dispose();
    this.ballMat.dispose();
    for (const v of this.views) {
      v.fig.dispose();
      v.stars.dispose();
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.applyFov(); // a narrow screen widens the view (view.ts)
  }

  /** The camera's fov for the current zoom and screen shape. */
  private applyFov(): void {
    this.camera.fov = fovForAspect(this.aimFov, this.camera.aspect);
    this.camera.updateProjectionMatrix();
    if (this.scopeSights && this.vm.root.visible && !this.showcase) alignReaperScope(this.camera, this.scopeSights);
  }

  onlineMenu(): import("../shell/host").OnlineMenu | null {
    const party = this.partySession;
    if (!party) return this.link ? { room: this.link.code, invite: onlineInvite(this.link.code) } : null;
    return {
      room: party.offline ? "" : party.code, invite: roomInvite(party.code, party.lan),
      preferences: roomPreferences(party),
      openVoiceChat: this.link?.voiceChatAvailable ? () => this.link?.openVoiceChat() : undefined,
      chat: this.link?.chat ? { on: this.link.chat.on, toggle: () => this.link?.chat?.setOn(!this.link.chat.on) } : undefined,
      addLocal: () => { party.split ??= new OnlineSplit(party); party.reloadWorld(true); },
      localPlayers: [{ name: localProfile().name, remove: () => {
        party.split ??= new OnlineSplit(party);
        party.split.removePrimary();
        party.reloadWorld(true);
      } }],
    };
  }

  /** A second controller pressed A: go split-screen in place, that pad already seated (playtest 2026-12-06). */
  private watchPadJoin(): void {
    const party = this.partySession;
    if (!party || party.watching || party.split || party.sharedOutput || this.tutorial || this.autoplay) return;
    const keyboard = party.input === "keyboard" || (party.input === "auto" && performance.now() - this.keyboardAt < PAD_JOIN_KEYBOARD_MS);
    const pad = this.padJoin.step(Array.from(navigator.getGamepads?.() ?? []), keyboard);
    if (pad === null || party.input === "touch") return;
    const split = new OnlineSplit(party, keyboard);
    split.openQrOnEntry = false;
    // CouchControls: with the keyboard as device 0, pad i is device i + 1; otherwise pad i is device i
    split.device(keyboard ? pad + 1 : pad, true, true);
    party.split = split;
    Log.info("yeet", `PAD_JOIN pad=${pad} keyboard=${keyboard}`);
    party.reloadWorld(true);
  }
  private readonly padJoin = new PadJoinWatch();
  private keyboardAt = -Infinity;
  private readonly noteKeyboard = (e: Event) => {
    if (e.type === "keydown" || document.pointerLockElement) this.keyboardAt = performance.now();
  };

  private syncRoomControls(): void {
    const input = this.partySession?.input ?? "auto";
    const wanted = !this.autoplay && !this.editingGrips && (input === "touch" || input === "auto" && TouchControls.wanted(shell.params));
    if (wanted === !!this.touch) return;
    if (wanted) {
      const host = document.getElementById("game")!;
      const touch = this.touch = new TouchControls(host, () => this.sound.resume(), shell.params.has("debug"), this.training, !!this.link && !this.partySession?.offline);
      this.hud.setTouch(i => { this.slotTap = i; });
      shell.touchSettings = () => touch.openSettings();
    } else {
      this.touch?.dispose();
      this.touch = this.tf = null;
      this.hud.setTouch(null);
      shell.touchSettings = null;
    }
  }

  private updateRoomNote(input: YeetInput): void {
    const party = this.partySession;
    if (!party) return;
    const shared = party.display === "shared";
    const tutorial = party.options.practice === "tutorial";
    if (tutorial && [Math.abs(input.moveX) + Math.abs(input.moveZ) > 0.1, input.jump, input.firePressed, input.select > 0][this.roomLesson]) this.roomLesson++;
    const lesson = tutorial ? ["Move to get started", "Jump", "Fire your weapon", "Switch weapons", "Practice complete"][this.roomLesson] : "";
    const label = [shared ? "Playing on the shared screen" : "", lesson].filter(Boolean).join(" · ");
    this.canvas.classList.toggle("shared-controller-canvas", shared);
    this.roomNote.hidden = !label;
    if (this.roomNote.textContent !== label) this.roomNote.textContent = label;
  }

  get liveWhilePaused(): boolean { return !!(this.link || this.brain); }

  onPause(): void {
    this.link?.releaseVoice();
    this.fps.clear();
    this.fps.unlock();
    this.touch?.letGo();
    this.tf = null;
    this.carry = null;
    this.slotTap = -1;
    this.padSprint = false;
    this.lookYaw = this.lookPitch = 0;
    this.shakeRun.stop();
  }

  update(realDt: number, menuOpen = false): void {
    this.room.textures(1);
    this.surroundings.textures(1);
    this.syncRoomControls();
    if (!menuOpen) this.watchPadJoin();
    if (this.partySession?.display === "shared" && this.cinema.killcam) this.cinema.stop();
    this.sound.pumpAnnouncer(); // the announcer talks over the replay too ("Yeet of the match!")
    if (this.cinema.playing && !this.cinema.killcam) {
      this.copterMarks.visible = false;
      this.grenadeGuide.root.visible = false;
      this.vm.root.visible = this.body.root.visible = false;
      for (const op of this.others) op.root.visible = false;
      for (const view of this.views) view.fig.root.visible = false;
      // effects keep ageing under the replay: the last tracers froze in the world otherwise (playtest 2026-12-08)
      this.fx.update(realDt);
      this.hud.setVisible(false); this.cinema.update(realDt); return;
    }
    this.matchVoice();
    if (shell.plantedCrash) {
      shell.plantedCrash = false;
      throw new Error("planted crash (dev.py smoke --drive crash)"); // proves the crash hook end to end
    }
    if (this.held) return;
    const dt = realDt * shell.settings.access.game_speed;
    this.time += dt;
    const pl = this.sim.player;

    // input that happens once per frame goes into the first fixed step only
    const f = this.fps.take();
    this.scoreOverlay?.update();
    this.touch?.holdMove(pl.stance || pl.hook >= 0);
    this.touch?.setZoneFires(pl.weapon === "copter"); // Gatling: hold anywhere on the right to fire, drag to aim
    if (!menuOpen && !this.cinema.killcam) this.mergeTouch(f);
    // Space / pad A skips the kill cam (playtest 2026-12-08); the press is spent, so it is not also a spawn
    if (this.cinema.killcam && shell.topId !== "pause" && shell.input.takePress("jump")) this.cinema.stop();
    menuOpen ||= shell.topId === "pause" || this.cinema.killcam;
    const padLook = shell.input.lookStick();
    const usingPad = !menuOpen && this.partySession?.input !== "keyboard" && this.partySession?.input !== "touch"
      && (this.partySession?.input === "gamepad" || shell.input.lastDevice.startsWith("pad_"));
    if (!menuOpen && !this.autoplay && !this.editingGrips) this.mergePad(f, pl.dead === 0 && this.link?.match?.phase !== "finished");
    if (this.tutorial && f.reset) {
      if (this.tutorial.step !== "free-practice") this.resetTutorialDrill();
      f.reset = false;
    }
    if (this.equipment && (f.select >= 0 || f.cycle)) this.equipPreview(null);
    if (this.equipment || this.gripEditor) {
      f.firePressed = f.fireHeld = f.aimHeld = f.slash = f.slashHeld = f.reload = false;
    }
    const guardShake = !!this.tf?.shake && (pl.weapon === "shield" || pl.weapon === "grenade" && pl.owned.includes("shield"));
    if (this.tf?.shake && !guardShake) this.startShake(this.tf.shake);
    if (!this.training && this.debugBoom >= 0 && !this.shakeFired && this.sim.time >= 1) {
      this.shakeFired = true;
      for (const e of this.sim.detonateProp(this.debugBoom)) this.onEvent(e);
      this.marks.push([this.sim.time + 0.12, "boom"]);
      this.marks.sort((a, b) => a[0] - b[0]);
    }
    if (!this.training && this.debugShake && !this.shakeFired && this.sim.time >= 1) {
      this.shakeFired = true;
      this.startShake(this.debugShake);
      this.marks.push([this.sim.time + 0.35, "shake"]);
      this.marks.sort((a, b) => a[0] - b[0]);
    }
    if (this.sim.helpless || pl.dead > 0) this.shakeRun.stop();
    this.shakeRun.update(dt);
    // your own shot ends the lock-on (it was for that one easy shot; the look this frame still has it)
    const endLock = f.firePressed && !this.shakeRun.active && this.shakeRun.locking > 0;
    if (!this.training && this.forceAim) f.aimHeld = true;
    this.aimKnock = Math.max(0, this.aimKnock - dt);
    // the Kaboomerax with F held is raised for the grenade slash: no scope zoom then (playtest 2026-11-24)
    const axeHeld = pl.weapon === "axe" && f.slashHeld;
    if (!f.aimHeld) this.aimDropped = false; // let go: the next press aims again
    if (pl.weapon !== this.aimWeapon) {
      if (this.aimWeapon && !this.forceAim) { this.aimDropped = pl.weapon !== "shield" && f.aimHeld; this.touch?.clearAim(); }
      this.aimWeapon = pl.weapon;
    }
    const aiming = !menuOpen && (this.gripEditor?.aiming() ?? ((f.aimHeld || !!this.touch && !!pl.touchGuard && pl.weapon === "shield") && !this.aimDropped && (this.forceAim || this.aimKnock === 0) && !this.sim.helpless && !axeHeld));
    if (pl.weapon === "axe") this.vm.setHold(axeHeld ? "raise" : "none");
    this.vm.setEmpty(pl.weapon === "grenade" && (pl.mag.grenade === 0 || pl.reloading > 0));
    this.updateAim(aiming, dt);
    if (this.debugFlash) {
      this.vm.holdFlash();
      this.body.fire(pl.weapon);
    }
    if (!menuOpen && f.cameraToggle && !this.animationSandbox) this.toggleKick();
    if (!menuOpen && f.hintToggle) this.hud.toggleHint();
    const spawnPress = this.link?.match?.phase !== "finished" && !this.cinema.killcam && !this.killView && !this.link?.killcams.waiting(this.link.slot) && this.respawnFrame(!menuOpen);
    let first = menuOpen ? NO_INPUT : { ...this.frameInput(f, aiming), guardShake };
    if (spawnPress) first = { ...first, spawn: true };
    if (this.carry) {
      const c = this.carry;
      first = { ...first, firePressed: first.firePressed || c.firePressed, jump: first.jump || c.jump,
        spawn: first.spawn || c.spawn, reset: first.reset || c.reset, reload: first.reload || c.reload, heal: first.heal || c.heal, slash: first.slash || c.slash, guardShake: first.guardShake || c.guardShake, slashHeld: first.slashHeld,
        select: first.select >= 0 ? first.select : c.select };
      this.carry = null;
    }
    let stepped = false;
    // mouse speed follows the zoom, so aimed look feels the same on screen; no look while tumbling or knocked out
    const sens = TUNING.mouseSensitivity * this.zoomFactor();
    let dYaw = menuOpen ? 0 : -f.dx * sens;
    let dPitch = (menuOpen ? 0 : -f.dy * sens) * (shell.settings.input.invert_y ? -1 : 1);
    if (this.training && !this.touch) dPitch = this.tutorialMousePitch(dPitch);
    if (usingPad && !this.editingGrips && pl.dead === 0) {
      const scale = this.zoomFactor() * realDt * shell.settings.input.stick_sensitivity;
      const turning = padLook.x !== 0 || padLook.y !== 0;
      dYaw -= padLook.x * 2.8 * scale;
      dPitch -= padLook.y * 2.2 * scale;
      const comboFire = first.firePressed && (pl.slashRecover > 0 || pl.stance);
      const combo = pl.weapon === "sakura" && (comboFire || first.slash || this.shakeRun.active);
      [dYaw, dPitch] = this.assistedLook(dYaw, dPitch, turning || aiming || f.fireHeld || combo, dt,
        shell.settings.input.pad_aim_assist, combo, combo && comboFire);
    } else if (!menuOpen && this.touch && this.tf) {
      [dYaw, dPitch] = this.touchLook(dYaw, dPitch, f.fireHeld, dt);
    }
    if (!menuOpen && !usingPad && !this.touch && pl.weapon === "copter" && !pl.onGround && (aiming || f.fireHeld)) {
      [dYaw, dPitch] = this.assistedLook(dYaw, dPitch, true, dt, true);
    }
    if (this.link) {
      // online, looking travels with the input so the server turns you exactly as your screen did
      if (this.third < 0.5 && this.link.ready) {
        this.lookYaw += dYaw;
        this.lookPitch += dPitch;
      }
    } else if (!this.autoplay && this.third < 0.5) {
      this.sim.look(dYaw, dPitch);
    }

    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= TUNING.step) {
      this.acc -= TUNING.step;
      let input = first;
      this.updateRoomNote(input);
      if (this.autoplay) {
        const s = autoplayStep(this.sim, this.sim.time);
        if (s.aim) {
          pl.yaw = s.aim.yaw;
          pl.pitch = s.aim.pitch;
        }
        input = { ...s.input, aiming };
      }
      if (!this.training && this.debugHero && !this.heroFired && this.sim.time >= 1) {
        this.heroFired = true;
        pl.weapon = "reaper";
        this.vm.show("reaper");
        pl.pitch = -1.4; // straight down: the backflip
        input = { ...input, firePressed: true };
      }
      if (this.debugReap && this.brain) input = this.reapScript(input);
      const shaken = this.shakeRun.step(TUNING.step, pl);
      if (shaken) input = { ...input, ...shaken }; // a shake move's controls over yours
      if (this.equipment || this.gripEditor || this.reloadEditor) input = { ...input, firePressed: false, fireHeld: false, reload: false, slash: false, guardShake: false, slashHeld: false };
      if (this.reloadEditor || this.gripEditor && !this.gripEditor.animating()) input = { ...input, moveX: 0, moveZ: 0, jump: false, sprint: false };
      if (this.link) {
        for (const e of this.link.stepLocal(input, this.lookYaw, this.lookPitch)) this.onEvent(e);
        this.lookYaw = this.lookPitch = 0;
      } else if (this.brain) {
        // the bot plays through the same controls as you: a look turn, then its keys and buttons
        // (?yeetreap holds the bot still while the script hooks it: the check is the YEETREAP, not the fight)
        const out = this.reapHolding() ? { input: { ...NO_INPUT }, dYaw: 0, dPitch: 0 } : this.brain.think(this.sim);
        this.botAiming = out.input.aiming;
        this.sim.look(out.dYaw, out.dPitch, 1);
        const events = this.sim.step([input, out.input]);
        this.killSounds.push(...captureReplaySounds(this.sim.time, events));
        for (const e of events) this.routeBotMatch(e);
      } else if (this.tutorial) {
        if (this.tutorial.takeRecoveryDemo()) {
          const demo: YeetEvent[] = [];
          this.sim.startTumble(demo, "hit");
          for (const event of demo) this.onEvent(event);
        }
        const before = { onGround: pl.onGround, pitch: pl.pitch, pos: { ...pl.pos } };
        const events = this.sim.step(input);
        for (const e of events) this.onEvent(e);
        const step = this.tutorial.step;
        for (const e of this.tutorial.observe(events, before) ?? []) this.onEvent(e);
        if (step !== this.tutorial.step) {
          if (step === "pistol") this.tutorialPistolSign?.break();
          else if (step !== "launch") this.tutorialSign?.break();
          if (step === "dummy" && this.tutorial.ledgeCleared) this.tutorialLaunchSign?.break();
          if (step === "completion-delay" && this.tutorial.step === "free-practice") {
            this.syncDummyViews();
            this.hud.notice(shell.i18n.t("tutorial.free-practice"));
            this.tutorialLore.push("gunblade-lore");
          }
        }
      } else {
        const events = this.sim.step(input);
        if (!this.autoplay) this.killSounds.push(...captureReplaySounds(this.sim.time, events));
        for (const e of events) this.onEvent(e);
      }
      stepped = true;
      first = { ...input, jump: false, firePressed: false, select: -1, reset: false, reload: false, slash: false, guardShake: false, heal: false, spawn: false };
      this.stats.top = Math.max(this.stats.top, pl.pos.y);
    }
    if (!stepped) this.carry = first; // nothing simulated this frame: keep its clicks for the next one
    if (this.tutorial) this.drawTutorialSigns(dt);
    if (endLock) this.shakeRun.cancelLock();
    this.crowdAirtime(pl, dt);
    this.downVoice(pl);
    const mySlot = this.link?.slot ?? 0;
    this.streaks.observe(mySlot, pl.dead);
    this.hud.streak(this.hudDemo ? 5 : this.streaks.count(mySlot));
    // ?tumble: trip a tumble 1 s in and mark it 0.4 s later (stills of the third-person camera)
    if (!this.training && this.debugTumble && this.sim.time >= 1 && !this.tumbled) {
      this.tumbled = true;
      const evs: YeetEvent[] = [];
      this.sim.startTumble(evs, shell.params.get("tumble") === "hit" ? "hit" : "self"); // ?tumble=hit: as if thrown
      if (shell.params.get("tumble") === "back") this.sim.player.sniperBackFall = true; // ?tumble=back: the Spin Doctor recoil fall
      for (const e of evs) this.onEvent(e);
      this.marks.push([this.sim.time + 0.4, "tumble"]);
      this.marks.sort((a, b) => a[0] - b[0]);
    }
    // smoke can stop at these to screenshot a moment: --until YEET_MARK_launch (spin, copter)
    if (this.debugVfx && !this.vfxShown && this.sim.time >= 1) {
      this.vfxShown = true;
      this.tmpA.set(0, 0, -1).applyQuaternion(this.camera.quaternion).multiplyScalar(4).add(this.camera.position);
      if (this.debugVfx === "explosion") this.fx.explosion(this.tmpA, 1.3);
      else if (this.debugVfx === "slash") this.fx.slash(this.tmpA);
      else this.fx.puff(this.tmpA);
      this.marks.push([this.sim.time + 0.08, "vfx"]);
      this.marks.sort((a, b) => a[0] - b[0]);
    }
    while ((this.debugVfx || this.autoplay || this.debugTumble || this.debugHero || this.debugShake || this.debugBoom >= 0 || (this.debugReap && this.reapStart >= 0)) && this.marks.length && this.sim.time >= this.marks[0][0]) {
      const mark = this.marks.shift()![1];
      Log.info("yeet", `YEET_MARK_${mark}`);
      if (shell.params.get("hold") === mark) this.held = true; // ?hold=<mark>: freeze here for a screenshot
    }
    if (this.autoplay && !this.autoplayDone && this.sim.time >= AUTOPLAY_SECONDS) {
      this.autoplayDone = true;
      Log.info("yeet", `YEET_AUTOPLAY_DONE hits=${this.stats.hits} top=${this.stats.top.toFixed(1)} bonks=${this.stats.bonks}`);
    }

    if (this.link) {
      this.link.flush();
      for (const e of this.link.takeServerEvents()) this.onServerEvent(e);
    }
    this.recordKillView();
    const readyKillcam = this.cinema.playing ? undefined : this.link?.killcams.take(this.link.slot);
    const clip = this.partySession?.display === "shared" ? undefined : readyKillcam;
    if (!this.cinema.playing && clip) {
      this.killView = null;
      this.playKillcam({ ...clip, operators: this.link?.profiles.map(p => p.operator) });
    } else if (this.killView && !this.cinema.playing) this.startKillcam();
    if (this.resultReplay && !this.cinema.playing && !this.killView && !this.link?.killcams.waiting(this.link.slot)) {
      const show = this.resultReplay;
      this.resultReplay = null;
      show();
    }
    this.editorReload = this.reloadEditor?.update(realDt, pl.weapon) ?? null;
    this.placeCamera(dt);
    this.grenadeGuide.update(this.sim, pl, aiming, dt);
    this.drawDummies(dt);
    this.drawOthers(dt);
    this.updateCopterMarks(pl);
    const myOperator = this.editorOperator ?? this.link?.profiles[this.link.slot]?.operator ?? localProfile().operator;
    this.body.setOperator(myOperator);
    // the first-person grip editor fits the code hands: it wears an operator's arms only when one is picked in it
    if (!this.editingFirstPerson || this.editorOperator) this.vm.setOperator(myOperator);
    this.others.forEach((op, i) => { const profile = this.link?.profiles[i]; if (profile) op.setOperator(profile.operator); });
    if (!this.autoplay && !this.editingGrips) this.barkFrame(myOperator, dt);
    if (pl.swallowed) { this.vm.root.visible = false; this.body.root.visible = false; }
    this.drawBalls();
    if (this.pickupCount !== this.sim.pickups.length) {
      this.pickups.dispose();
      this.pickups = new PickupViews(this.scene, this.sim.pickups);
      this.pickupCount = this.sim.pickups.length;
    }
    this.pickups.update(dt, this.sim.pickups, this.camera.position);
    this.props.update(dt, this.projectileLaunchPoint);
    this.scenery.update(dt, (name, x, y, z) => {
      const eye = this.camera.position;
      this.sound.play(name, falloffDb(Math.hypot(x - eye.x, y - eye.y, z - eye.z)));
    });
    this.levelArt?.update(dt);
    if (this.sim.level.outdoor && this.scene.fog instanceof THREE.Fog) {
      const haze = hazeFor(this.camera.position.y, this.fogBase);
      // under a roof (the industrial hall) the outdoor haze and sky are off; the fog eases away and back over about 0.3 s
      const inside = underRoof(this.sim.arena.boxes, this.camera.position);
      this.indoorK = Math.min(1, Math.max(0, this.indoorK + (inside ? 1 : -1) * dt / 0.3));
      this.surroundings.setIndoors(this.indoorK > 0.5);
      this.scene.fog.near = haze.near + (900 - haze.near) * this.indoorK; this.scene.fog.far = haze.far + (2400 - haze.far) * this.indoorK;
      if (Math.abs(this.camera.far - Math.max(300, haze.far + 40)) > 1) { this.camera.far = Math.max(300, haze.far + 40); this.applyFov(); }
    }
    // the barrels and the chop only while it really fires (not on an empty or reloading gun)
    const copterFiring = pl.weapon === "copter" && f.fireHeld && !pl.overheated && !this.sim.helpless &&
      pl.mag.copter > 0 && pl.reloading === 0;
    if (copterFiring) this.sound.play("wup"); // its cooldown in the events file sets the chop rate
    this.sound.update(shell.settings.audio);
    const matchFinished = this.link?.match?.phase === "finished";
    this.sound.warnLowHealth(realDt, !matchFinished && !this.sim.level.infiniteHp && pl.dead === 0 ? pl.hp / TUNING.player.hp : 1);
    this.sound.grenadeFuse(realDt, !matchFinished && pl.grenadeCook !== undefined ? pl.grenadeCook / TUNING.projectile.grenade.fuse : undefined);
    if (pl.grenadeCook === undefined) this.hud.clearNotice(shell.i18n.t("hud.grenadePrimed"));
    this.vm.setReload(this.editorReload?.primary ?? (pl.reloading > 0 ? 1 - pl.reloading / TUNING.weapons[firearmId(pl.weapon)].reload : 0));
    this.vm.setTreatment(pl.healing > 0, pl.healing > 0 ? 1 - pl.healing / TUNING.supplies.applyTime : 0);
    this.healSounds(pl.healing);
    // playtest 2026-12-09: no "Click to play" after spawning. The SPAWN click or Space press is the gesture the
    // browser wants for pointer lock; an auto-spawn has none, so the prompt stays as the fallback there.
    const alive = pl.dead === 0;
    if (alive && !this.wasAlive) this.captureMouseOnSpawn();
    this.wasAlive = alive;
    const hpShown = !this.sim.level.infiniteHp;
    const ringOut = this.link?.party?.options.mode === "ringout";
    this.touch?.setHealth(pl.healthUses, pl.healing, pl.healCooldown, ringOut ? pl.damage <= 0 : pl.hp >= TUNING.player.hp, hpShown || !!ringOut);
    if (this.vm.weapon !== pl.weapon) this.vm.show(pl.weapon);
    const weaponState = weaponAnimationState(pl);
    this.vm.setWeaponAnimationState(this.editorReload ? { ...weaponState, alternateReload: this.editorReload.alternate } : weaponState);
    this.gripState = this.moveGrip(pl, axeHeld);
    if (!this.editingGrips && !shell.params.has("noart")) {
      const pose = inputFromPlayer(pl, this.sim.time, this.aim, 0);
      this.vm.setEditorGrip(blendGrip(this.sandboxGrips?.first ?? FIRST_PERSON_GRIPS, pose, this.gripState), false);
    }
    const holdSlash = this.gripEditor && this.editingFirstPerson ? this.updateFirstPersonGrip(pl.weapon, dt) : false;
    this.vm.update(dt, copterFiring, this.reloadEditor ? undefined : this.weaponCue, holdSlash);
    const scoped = !this.editingGrips && this.vm.root.visible && !this.showcase && this.vm.scoped;
    const scopeSights = scoped && pl.weapon === "reaper" ? this.hud.weaponSights("reaper") : undefined;
    if (scopeSights !== this.scopeSights) {
      this.scopeSights = scopeSights;
      this.applyFov();
    }
    this.fx.update(dt);
    const speed = len(pl.vel);
    const fight = this.sim.level.dummiesFight;
    const duel = this.link;
    const other = duel ? (duel.slot === 0 ? 1 : 0) : 0;
    const vsBot = this.botSkill;
    const tipsEnabled = shell.settings.access.gameplay_tips && !this.autoplay && !this.artPreview && this.reloadEditor === null;
    if (tipsEnabled && (this.fps.locked || this.touch || usingPad)) this.tipTime += realDt;
    if (this.hudDemo) { this.hudDemoT -= dt; if (this.hudDemoT <= 0) { this.hudDemoT = 2; this.hud.demo(); } }
    this.hud.update(dt, {
      weapon: this.equipment ? -1 : TUNING.weaponOrder.indexOf(pl.weapon),
      heat: pl.heat / TUNING.copter.heatMax,
      overheated: pl.overheated,
      showHeat: pl.weapon === "copter" || pl.heat > 0,
      speed,
      stunned: pl.stun > 0 && this.third < 0.5,
      locked: this.editingGrips || this.reloadEditor !== null || this.fps.locked || this.touch !== null || usingPad,
      autoplay: this.autoplay,
      rush: this.third > 0.5 ? 0 : Math.max(0, (speed - 10) / 14),
      reduceMotion: shell.settings.access.reduce_motion,
      scoped,
      scopeKind: pl.weapon === "rocket" ? "digital" : pl.weapon === "reaper" ? "reaper" : "round",
      scopeRange: scoped && pl.weapon === "rocket" ? this.sightRange() : undefined,
      tipsEnabled,
      tips: tipsEnabled ? this.gameplayTip(pl) : "",
      owned: TUNING.weaponOrder.map((w) => pl.owned.includes(w)),
      hp: hpShown ? pl.hp / TUNING.player.hp : null,
      damagePercent: duel?.party?.options.mode === "ringout" ? pl.damage : undefined,
      banner: this.showSelfKnockout ? `${shell.i18n.t("hud.knocked_out_by")}\n${this.killer}`
        : pl.swimT > 0 && pl.dead === 0 ? `SHARK INCOMING! GET OUT: ${Math.max(0, TUNING.shark.approach - pl.swimT).toFixed(1)} s`
          : pl.dead > 0 && !this.respawn ? `KNOCKED OUT by ${this.killer}` : "",
      knockoutStamp: this.showSelfKnockout,
      kos: fight ? this.kos : null,
      duelScore: vsBot ? `You ${this.sim.kos[0]} · ${this.sim.kos[1]} ${this.botPersona ? this.playerName(1) : "Bot"}` : undefined,
      level: this.training ? "" : duel?.party ? `${this.sim.level.name} · You ${this.sim.kos[duel.slot]} KOs` : duel && duel.ready
        ? `Duel · room ${duel.code} · You ${this.sim.kos[duel.slot]} – ${this.sim.kos[other]} Player ${other + 1}`
        : vsBot ? `Duel vs ${this.playerName(1)} · You ${this.sim.kos[0]} – ${this.sim.kos[1]}` : this.sim.level.name,
      stamina: pl.stamina / TUNING.sprint.stamina,
      winded: pl.winded,
      tumbling: pl.tumbling > 0 && pl.dead === 0,
      ammo: pl.mag[firearmId(pl.weapon)],
      extra: shieldStatus(pl) + (pl.weapon === "axe" ? `GRENADES ${pl.axeGrenades}/${TUNING.axe.grenadeMag}` : ""),
      heal: { uses: pl.healthUses, max: TUNING.supplies.healthUses, applying: pl.healing, cooldown: pl.healCooldown },
      mags: TUNING.weaponOrder.map((w) => pl.mag[firearmId(w)]),
      magSize: TUNING.weapons[firearmId(pl.weapon)].mag,
      reload: pl.weapon === "axe" && pl.axeGrenadeReload > 0 ? pl.axeGrenadeReload / TUNING.axe.grenadeReload
        : pl.reloading > 0 ? pl.reloading / TUNING.weapons[firearmId(pl.weapon)].reload : 0,
    });
    if (this.cinema.playing) {
      this.grenadeGuide.root.visible = this.copterMarks.visible = false;
      this.vm.root.visible = this.body.root.visible = false;
      for (const op of this.others) op.root.visible = false;
      for (const view of this.views) view.fig.root.visible = false;
      this.hud.setVisible(false);
      this.cinema.update(realDt);
    }
  }

  private recordKillView(): void {
    const now = this.sim.time;
    if (this.autoplay || this.training || (!this.killView && now < this.nextKillFrame)) return;
    this.nextKillFrame = now + .05;
    const frame = captureReplayFrame(now, this.sim.players, this.link?.active ?? this.sim.players.map(() => true));
    frame.actors.forEach((actor, slot) => {
      if (actor) actor.aiming = actor.aiming || (slot === this.sim.localIndex ? this.aim > .5
        : this.link?.predictor.heldBy(slot)?.aiming ?? this.botAiming);
    });
    for (const dummy of this.sim.dummies) {
      frame.actors.push({ ...dummy.pos, yaw: dummy.face, pitch: 0, speed: len(dummy.vel), weapon: "pistol",
        dead: dummy.down > 0, ground: dummy.onGround });
    }
    if (this.killFrames.at(-1)?.time === now) this.killFrames.pop();
    this.killFrames.push(frame);
    // Keep a frame before the four-second cut even when render frames arrive unevenly.
    this.killFrames = this.killFrames.filter((sample) => now - sample.time <= KILLCAM.before + KILLCAM.after + 0.25).slice(-128);
    this.killSounds = this.killSounds.filter((sound) => now - sound.time <= KILLCAM.before + KILLCAM.after + 0.25);
  }

  private startKillcam(): void {
    const view = this.killView;
    if (!view) return;
    view.at ??= this.sim.time;
    if (this.sim.time + 1e-6 < view.at + KILLCAM.after) return;
    this.killView = null;
    const slot = this.link?.slot ?? 0;
    const frames = this.killFrames.filter((frame) => frame.time >= view.at! - KILLCAM.before - 0.05);
    if (frames.length) this.playKillcam({ slot, shooter: view.slot, shooterName: view.name, speed: 0,
      peak: view.at, killAt: view.at, frames, sounds: this.killSounds.filter((sound) => sound.time >= frames[0].time),
      camera: view.camera, how: view.how, environment: view.environment,
      operators: this.link?.profiles.map(p => p.operator) });
  }

  private playKillcam(clip: ReplayClip): void {
    this.cinema.playKillcam(clip, () => {
      this.selfKnockout = false;
      shell.input.clearPresses();
      this.applyFov();
      this.hud.setVisible(true);
      this.link?.setReplayPlaying(false);
    });
    this.link?.setReplayPlaying(true);
    this.respawn?.update(null);
    this.onPause();
  }

  private mountTutorial(): void {
    const guide = this.tutorial!;
    const resume = (run: () => void) => () => {
      run();
      shell.resumeGame();
    };
    const tryShake = async () => {
      if (!this.touch) return;
      const step = guide.step;
      const enabled = await this.touch.tryShake();
      if (this.disposed || guide.step !== step || shell.topId !== "pause") return;
      if (enabled) shell.resumeGame();
      else shell.rerender();
    };
    const exit = { label: "pause.quit", run: () => shell.quitToMenu() };
    const retry = { label: "tutorial.retry", run: () => shell.leaveTutorial("retry") };
    shell.tutorial = {
      prompt: () => guide.availableLessons.length === STATIONS.length && guide.step === "free-practice"
        ? shell.i18n.t("tutorial.gunblades_all") : this.tutorialText(),
      route: () => this.tutorialRoute(),
      offer: () => {
        const station = guide.lessonOffer;
        return station ? { label: `tutorial.lesson_${station}`, run: resume(() => { guide.startStation(station); }) } : null;
      },
      unlock: () => this.fps.unlock(),
      actions: () => {
        const shake = this.touch && guide.step.includes("-shake");
        return [
          { label: "pause.resume", run: () => shell.resumeGame() },
          ...(guide.step === "free-practice" ? [
            ...guide.availableLessons.map((station) => ({
              label: `tutorial.lesson_${station}`, run: resume(() => { guide.startStation(station); }),
            })),
            { label: "tutorial.quick", run: () => shell.leaveTutorial("quick") },
          ]
            : [{ label: "tutorial.reset", run: resume(() => this.resetTutorialDrill()) }]),
          retry, exit,
          ...(guide.station ? [{ label: "tutorial.skip_station", run: resume(() => {
            guide.skipStation();
          }) }] : []),
          ...(shake ? [
            { label: "tutorial.try_shake", run: () => void tryShake() },
            { label: "tutorial.motion_settings", run: () => this.touch?.openSettings() },
          ] : []),
        ];
      },
    };
  }

  private resetTutorialDrill(): void {
    this.tutorial!.resetDrill();
    this.carry = this.tf = null;
    this.slotTap = -1;
    this.touch?.resetDrillInput();
    this.fps.clear();
    this.pendingTutorialPitch = 0;
    shell.input.clearPresses();
    this.shakeRun.stop();
  }

  private tutorialMousePitch(delta: number): number {
    if (!this.fps.locked || this.third >= 0.5) {
      this.pendingTutorialPitch = 0;
      return 0;
    }
    // Let reversing the mouse take effect as soon as the next frame is drawn.
    if (delta * this.pendingTutorialPitch < 0) this.pendingTutorialPitch = 0;
    const { pitch } = this.sim.player;
    const limit = TUNING.player.maxPitch;
    const target = Math.max(-limit, Math.min(limit, pitch + this.pendingTutorialPitch + delta));
    const wanted = target - pitch;
    const applied = Math.max(-TUTORIAL_MOUSE_PITCH_STEP, Math.min(TUTORIAL_MOUSE_PITCH_STEP, wanted));
    this.pendingTutorialPitch = wanted - applied;
    return applied;
  }

  private tutorialText(step = this.tutorial!.step): string {
    return this.tutorialBoardPrompt(step).text;
  }

  private tutorialBoardPrompt(step = this.tutorial!.step) {
    const p = this.sim.player;
    const shakeStatus = step.includes("-shake") ? this.touch?.shakeStatus : undefined;
    return tutorialPrompt(shell, this.tutorial!, {
      step, touch: !!this.touch, weapon: p.weapon, latched: !!this.touch?.slashLatched,
      hooked: p.hook >= 0, shakeStatus: shakeStatus === "ready" ? undefined : shakeStatus, demo: this.sim.helpless,
    });
  }

  private tutorialRoute(): string {
    const guide = this.tutorial!;
    if (guide.step === "free-practice") return this.practiceRoute();
    if (guide.step === "completion-delay") return this.tutorialText();
    const { pos } = this.sim.player;
    const ledge = ["dummy", "walls", "feet", "recovery", "recovery-demo"].includes(guide.step);
    const returnToPad = ledge && pos.y < 4;
    const center = returnToPad ? TUTORIAL_PAD : guide.board.center;
    if (guide.step === "launch" && Math.hypot(pos.x - center.x, pos.z - center.z) < 6) return "";
    if (returnToPad && guide.ledgeCleared && Math.hypot(pos.x - center.x, pos.z - center.z) < 6) return this.tutorialText("launch");
    if (!returnToPad && Math.abs(pos.y - center.y) < 2.8 && Math.hypot(pos.x - center.x, pos.z - center.z) < 5) return "";
    const place = guide.station ?? (returnToPad ? "return_ledge" : guide.step === "launch" ? "launch"
      : ledge ? "ledge" : guide.step === "health-pickup" ? "health" : "sign");
    return shell.i18n.t(`tutorial.route_${place}`, { arrow: this.arrowTo(center) });
  }

  private practiceRoute(): string {
    const guide = this.tutorial!;
    const next = guide.nextGunblade();
    if (!next) return shell.i18n.t("tutorial.gunblades_all");
    return shell.i18n.t("tutorial.route_gunblade", {
      arrow: this.arrowTo(next.pos), weapon: TUNING.weapons[next.station].name,
      found: guide.availableLessons.length, total: STATIONS.length,
    });
  }

  /** Eight-way arrow from where the player is looking to a spot on the map. */
  private arrowTo(target: { x: number; z: number }): string {
    const { pos, yaw } = this.sim.player;
    const angle = Math.atan2(target.x - pos.x, -(target.z - pos.z)) + yaw;
    return ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"][(Math.round(angle / (Math.PI / 4)) % 8 + 8) % 8];
  }

  private drawTutorialSigns(dt: number): void {
    const guide = this.tutorial!;
    const step = guide.step;
    this.showTutorialTargets?.(guide, this.sim.dummies[0]);
    this.tutorialPistolSign?.update(dt);
    this.tutorialPistolSign?.show(step === "intro" || step === "pistol" ? TUTORIAL_BOARDS.pistol : null, this.tutorialText("pistol"));
    const launchUnlocked = !guide.ledgeCleared && this.sim.player.owned.includes("shotgun");
    this.tutorialLaunchSign?.update(dt);
    this.tutorialLaunchSign?.show(launchUnlocked ? TUTORIAL_BOARDS.launch : null, launchUnlocked ? this.tutorialText("launch") : "");
    this.tutorialSign?.update(dt);
    const show = step !== "pistol" && step !== "launch" && step !== "free-practice" && step !== "completion-delay";
    this.tutorialSign?.show(show ? guide.board : null, show ? this.tutorialText() : "");
    this.narrateTutorialLore();
    if (show || step === "pistol" || step === "launch") this.narrateTutorialBoard();
    else this.narratedTutorialStep = "";
  }

  private narrateTutorialLore(): void {
    const now = performance.now();
    if (!this.tutorialLore.length || now < this.voiceFreeAt || this.sound.announcing() || shell.subtitles.holding()) return;
    const cue = this.tutorialLore.shift()!;
    const event = `vo_tutorial_${cue}`;
    const line = `tutorial.${cue}`;
    const voiced = this.sound.isRunning() && shell.volume("voice") > 0 && this.sound.has(event);
    if (voiced) this.sound.play(event);
    const shown = shell.subtitles.say(line, { typewriter: false });
    const duration = Math.max(voiced ? this.sound.duration(event) : 0, shown ? shell.subtitles.duration(line) : 0);
    this.voiceFreeAt = now + (duration + ANNOUNCE_GAP) * 1000;
  }

  /** Rex names the buttons of whatever the player used last; a switch changes the next line, not this one. */
  private tutorialTake(cue: string): string {
    const { input, settings } = shell;
    const rebound = ["move_left", "move_right"].some((a) => settings.input.bindings[a]?.[0] !== DEFAULT_BINDINGS[a][0]);
    const device = voiceDevice(!!this.touch, input.lastDevice, settings.input.glyphs);
    // pick by what Rex recorded, then play it if this device's set has loaded (a switch fetches it; plain until then)
    const take = tutorialTake(cue, device, tutorialTakeExists, rebound);
    if (take === cue || this.sound.has(`vo_tutorial_${take}`)) return take;
    this.sound.wantTutorialVoices(device);
    return cue;
  }

  private narrateTutorialBoard(): void {
    const { step, board } = this.tutorial!;
    if (step !== this.narratedTutorialStep) {
      this.narratedTutorialStep = step;
      this.narratedTutorialCues.clear();
    }
    const now = performance.now();
    const { x, y, z } = this.sim.player.pos;
    if (!this.sound.isRunning() || shell.volume("voice") <= 0 || now < this.voiceFreeAt || this.sound.announcing()
      || Math.hypot(x - board.center.x, z - board.center.z) > 8 || Math.abs(y - board.center.y) > 3) return;
    for (const cue of this.tutorialBoardPrompt().voice) {
      const event = `vo_tutorial_${this.tutorialTake(cue)}`;
      if (this.narratedTutorialCues.has(cue) || !this.sound.has(event)) continue;
      this.narratedTutorialCues.add(cue);
      this.sound.play(event);
      this.voiceFreeAt = now + (this.sound.duration(event) + ANNOUNCE_GAP) * 1000;
      break;
    }
  }

  private addAnimationSandboxControls(): void {
    const panel = document.createElement("div");
    panel.setAttribute("aria-label", "Weapon animation sandbox");
    Object.assign(panel.style, { position: "absolute", top: "16px", left: "16px", zIndex: "8",
      display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", maxWidth: "calc(100% - 32px)" });
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Weapon");
    select.className = "yh-slot";
    select.style.color = "white";
    select.style.background = "#171526";
    TUNING.weaponOrder.forEach((id, slot) => select.add(new Option(TUNING.weapons[id].name, String(slot))));
    select.value = String(TUNING.weaponOrder.indexOf(this.sim.player.weapon));
    select.onchange = () => { this.slotTap = Number(select.value); };
    this.sandboxWeaponSelect = select;
    const camera = document.createElement("button");
    camera.type = "button";
    camera.className = "yh-slot";
    camera.style.color = "white";
    camera.dataset.code = "KeyC";
    const side = document.createElement("button");
    side.type = "button";
    side.className = "yh-slot";
    side.style.color = "white";
    side.textContent = "Switch camera side";
    const orbit = document.createElement("label");
    orbit.style.color = "white";
    const orbitInput = document.createElement("input");
    orbitInput.type = "range";
    orbitInput.min = "-180";
    orbitInput.max = "180";
    orbitInput.step = "1";
    orbitInput.setAttribute("aria-label", "Third-person orbit");
    const orbitAngle = document.createElement("output");
    const setOrbit = (angle: number) => {
      const degrees = THREE.MathUtils.euclideanModulo(Math.round(THREE.MathUtils.radToDeg(angle)) + 180, 360) - 180;
      this.showcaseSide = angle;
      orbitInput.value = String(degrees);
      orbitAngle.value = `${degrees}°`;
    };
    orbit.append("Orbit ", orbitInput, orbitAngle);
    orbitInput.oninput = () => setOrbit(THREE.MathUtils.degToRad(orbitInput.valueAsNumber));
    side.onclick = () => setOrbit(this.showcaseSide === 0 ? 1.65 : -this.showcaseSide);
    setOrbit(this.showcaseSide);
    const cameraLabel = () => {
      camera.textContent = `${this.showcase ? "Third person" : "First person"} · C`;
      side.hidden = !this.showcase;
      orbit.hidden = !this.showcase;
    };
    camera.onclick = () => { this.showcase = !this.showcase; cameraLabel(); };
    cameraLabel();
    const reload = document.createElement("button");
    reload.type = "button";
    reload.className = "yh-slot";
    reload.style.color = "white";
    reload.textContent = "Preview reload";
    reload.onclick = () => { this.sandboxReloadPending = true; };
    const hint = document.createElement("span");
    hint.textContent = "Fire · R reload (Kaboomerax grenades) · F + fire for grenade slash · Hold fire to prime a grenade";
    Object.assign(hint.style, { color: "white", background: "#171526", padding: "5px 8px", borderRadius: "4px", fontSize: "12px" });
    if (shell.params.has("reload-editor")) {
      panel.append(camera, side, orbit);
      this.reloadEditor = addReloadEditor(panel, {
        selectWeapon: (weapon) => { this.slotTap = TUNING.weaponOrder.indexOf(weapon); },
        showThirdPerson: () => { this.showcase = true; cameraLabel(); },
        captureWrist: (weapon) => this.sim.player.weapon === weapon ? this.body.captureReloadWrist() : null,
      });
    } else {
      const editor = document.createElement("a");
      editor.href = "./?play&art-preview=weapon-animations&reload-editor";
      editor.textContent = "Edit reloads";
      Object.assign(editor.style, { color: "white", background: "#171526", padding: "5px 8px", borderRadius: "4px" });
      panel.append(select, camera, side, orbit, reload, editor, hint);
    }
    this.previewControls = panel;
    document.getElementById("game")!.append(panel);
    window.addEventListener("keydown", this.previewKey);
  }

  private addPreviewControls(): void {
    const controls = document.createElement("div");
    controls.setAttribute("aria-label", "Preview loadout");
    Object.assign(controls.style, {
      position: "absolute", right: "16px", top: "58px", display: "flex",
      gap: "6px", flexWrap: "wrap", justifyContent: "flex-end", zIndex: "8",
    });
    const add = (code: string, label: string, action: () => void, available: boolean) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "yh-slot";
      button.style.color = "white";
      button.dataset.code = code;
      button.textContent = label;
      button.disabled = !available;
      button.onclick = action;
      controls.append(button);
      return button;
    };
    add("Digit0", "0 Shield", () => this.equipPreview(this.equipment === "shield" ? null : "shield"), !!shieldPreviewArt());
    add("Minus", "− Health Pack", () => this.equipPreview(this.equipment === "health" ? null : "health"), !!healthPackPreviewArt());
    if (this.sim.level.outdoor) {
      const credit = document.createElement("a");
      credit.className = "yh-slot";
      credit.style.color = "white";
      credit.href = "https://vinish.dev/free-3d-models";
      credit.target = "_blank";
      credit.rel = "noopener noreferrer";
      credit.textContent = "Vinish scenery credits";
      controls.append(credit);
    }
    this.previewControls = controls;
    document.getElementById("game")!.append(controls);
    window.addEventListener("keydown", this.previewKey);
  }

  private equipPreview(slot: "shield" | "health" | null): void {
    this.equipment = slot;
    const art = slot === "shield" ? shieldPreviewArt() : slot === "health" ? healthPackPreviewArt() : null;
    if (art) {
      art.scale.setScalar(slot === "shield" ? 0.42 : 0.105);
      art.position.set(slot === "shield" ? 0.17 : 0, slot === "shield" ? -0.14 : 0.015, -0.12);
    }
    const thirdPerson = art?.clone() ?? null;
    if (thirdPerson) {
      thirdPerson.position.x *= -1;
      thirdPerson.position.z *= -1;
      thirdPerson.rotation.y = Math.PI;
    }
    this.vm.setEquipment(art);
    this.body.setEquipment(thirdPerson);
    for (const [code, id] of [["Digit0", "shield"], ["Minus", "health"]] as const) {
      const button = this.previewControls?.querySelector(`[data-code="${code}"]`);
      button?.setAttribute("aria-pressed", String(slot === id));
      button?.classList.toggle("on", slot === id);
    }
  }

  private gameplayTip(pl: PlayerState): string {
    if (this.training || pl.dead > 0) return "";
    if (shell.input.lastDevice.startsWith("pad_")) {
      if (pl.hp <= TUNING.player.hp * 0.5 && pl.healthUses > 0) return shell.input.lastDevice === "pad_playstation" ? "Triangle to use a health pack" : "Y to use a health pack";
      if (this.tipTime < 7) return "Left stick to move · Right stick to look";
      if (this.tipTime < 14) return "Left trigger to aim · Right trigger to fire";
      if (this.tipTime < 21) return shell.input.lastDevice === "pad_playstation" ? "Circle to reload · Square to slash" : "B to reload · X to slash";
      return "";
    }
    if (pl.hp <= TUNING.player.hp * 0.5 && pl.healthUses > 0) {
      return this.touch ? "Tap Heal to use a health pack" : "Press V to use a health pack";
    }
    if (this.tipTime < 7) return this.touch ? "Drag the left side to move and the right side to look" : "WASD to move · Mouse to look";
    if (this.tipTime < 14) return this.touch ? "Tap Aim to brace for a shot" : "Hold right click to aim and brace";
    if (this.tipTime < 21) return "Aim at the floor and fire to launch yourself";
    return "";
  }

  /** Which way a hit came from, for the HUD's damage wedge (0 = ahead when the source is unknown). */
  private bearingFrom(src: { x: number; z: number } | undefined): number {
    const pl = this.sim.player;
    return src ? hitBearing(pl.yaw, pl.pos, src) : 0;
  }

  // ---- aiming ----------------------------------------------------------------
  private updateAim(held: boolean, dt: number): void {
    const step = dt / TUNING.aim.time;
    this.aim = held ? Math.min(1, this.aim + step) : Math.max(0, this.aim - step);
    this.updateAimFov();
    this.vm.setAim(this.aim);
  }

  private updateAimFov(): void {
    const firstPerson = this.vm.root.visible && !this.showcase && (!this.editingGrips || this.editingFirstPerson);
    const target = firstPerson ? TUNING.aim.fov[this.sim.player.weapon] : TUNING.aim.hipFov;
    const fov = TUNING.aim.hipFov + (target - TUNING.aim.hipFov) * this.aim;
    if (Math.abs(fov - this.aimFov) > 0.01) {
      this.aimFov = fov;
      this.applyFov();
    }
  }

  /** Screen-space zoom relative to hip fire (1 at hip, smaller when zoomed in). */
  private zoomFactor(): number {
    const half = (deg: number) => Math.tan((deg * Math.PI) / 360);
    return half(this.aimFov) / half(TUNING.aim.hipFov); // the zoom, not the screen-shape widening
  }

  // ---- input -----------------------------------------------------------------
  /**
   * Touch input folded into the mouse/keyboard frame, so everything after reads one frame whichever the device.
   * Move and jump wait in this.tf for frameInput; Pause opens the menu and lets go of every finger.
   */
  private mergeTouch(f: FpsFrame): void {
    if (this.slotTap >= 0) {
      f.select = this.slotTap;
      this.slotTap = -1;
    }
    if (this.sandboxReloadPending && f.select < 0) {
      this.sandboxReloadPending = false;
      const player = this.sim.player, weapon = firearmId(player.weapon);
      if (player.reloading === 0 && player.grenadeCook === undefined && player.dead === 0 && player.healing === 0) {
        if (weapon === "axe") player.axeGrenades = Math.min(player.axeGrenades, TUNING.axe.grenadeMag - 1);
        else player.mag[weapon] = Math.min(player.mag[weapon], TUNING.weapons[weapon].mag - 1);
        f.reload = true;
      }
    }
    if (!this.touch) return;
    const t = (this.tf = this.touch.take());
    f.dx += t.dx;
    f.dy += t.dy;
    f.firePressed ||= t.firePressed;
    f.fireHeld ||= t.fireHeld;
    f.aimHeld ||= t.aimHeld;
    f.sprintHeld ||= t.sprint;
    f.reset ||= t.reset;
    f.reload ||= t.reload;
    f.heal ||= t.heal;
    f.slash ||= t.slash;
    f.slashHeld ||= t.slashHeld;
    if (t.pause && shell.top?.gameplay) {
      this.touch.letGo();
      shell.pauseGame();
    }
  }

  /**
   * The respawn screen for this frame: shown while you are knocked out (not while a shark holds you, not in
   * autoplay), the mouse freed so its buttons work. Returns true when SPAWN should be pressed this step.
   */
  private respawnFrame(allowInput: boolean): boolean {
    if (!this.respawn) return false;
    const pl = this.sim.player;
    const down = !this.autoplay && pl.dead > 0 && pl.dead <= TUNING.player.respawnAuto && pl.sharkT === 0;
    const locked = down && !this.sim.level.manualRespawn && downFor(pl, TUNING) < TUNING.player.respawnUnlock;
    // SPAWN just unlocked; with auto-spawn on you come back without pressing, so "ready" would only be noise
    if (this.spawnLocked && down && !locked && !readAuto()) this.announce("respawn_ready");
    this.spawnLocked = locked;
    const wasOpen = this.respawn.visible;
    const me = this.link?.slot ?? 0;
    const party = this.link?.party?.options;
    const press = this.respawn.update(down && !this.showSelfKnockout ? {
      downFor: downFor(pl, TUNING),
      killer: this.killer,
      killerOperator: this.killerOp,
      scores: this.sim.players.map((_, i) => ({ name: i === me ? localProfile().name : this.playerName(i),
        score: this.sim.kos[i] + (!this.link && i === 0 ? this.kos : 0), me: i === me }))
        .sort((a, b) => b.score - a.score).slice(0, 6),
      goal: party && (party.mode === "kills" || party.mode === "ringout") ? shell.i18n.t("mk.first_to", { n: party.scoreLimit }) : "",
    } : null, allowInput);
    if (this.respawn.visible !== wasOpen) { this.hud.setVisible(!this.respawn.visible); this.link?.cover(this.respawn.visible); } // one screen at a time
    if (this.respawn.visible && !wasOpen) {
      this.touch?.letGo();
      if (allowInput) shell.input.clearPresses();
      this.fps.unlock();
    } // the pause handler skips this (respawn.visible)
    return press;
  }

  private get showSelfKnockout(): boolean {
    const p = this.sim.player;
    return this.selfKnockout && p.dead > 0 && downFor(p, TUNING) < 5;
  }

  /** Your name or operator changed on the respawn screen: your own body now, everyone else via the room. */
  private profileChanged(p: PlayerProfile): void {
    this.body.setOperator(p.operator);
    this.link?.sendProfile(p);
  }

  private mergePad(f: FpsFrame, alive: boolean): void {
    const pad = shell.input;
    const b = COMBAT_PAD_BUTTONS;
    const fire = pad.takePadPress(padButtonName(b.fire));
    const aim = pad.takePadPress(padButtonName(b.aim));
    const reload = pad.takePadPress(padButtonName(b.reload));
    const slash = pad.takePadPress(padButtonName(b.slash));
    const heal = pad.takePadPress(padButtonName(b.heal));
    const sprint = pad.takePadPress(padButtonName(b.sprint));
    const gunblade = pad.takePadPress(padButtonName(b.gunblade));
    const previous = pad.takePadPress("l1");
    const next = pad.takePadPress("r1");
    if (!alive || !pad.padConnected) { this.padSprint = false; return; }
    if (sprint) this.padSprint = !this.padSprint;
    if (gunblade) {
      const { x, y } = pad.padLookDirection();
      this.startShake(stickShakeDirection(x, y));
    }
    if (fire || reload || slash || heal || previous || next || aim || gunblade) this.sound.resume();
    f.firePressed ||= fire;
    f.fireHeld ||= pad.padHeld("r2");
    f.aimHeld ||= pad.padHeld("l2");
    f.reload ||= reload;
    f.slash ||= slash;
    f.slashHeld ||= pad.padHeld(padButtonName(b.slash));
    f.heal ||= heal;
    f.sprintHeld ||= this.padSprint && pad.lastDevice.startsWith("pad_");
    if (!f.cycle) f.cycle = Number(next && !pad.actionsFor("pad:r1").includes("jump"))
      - Number(previous && !pad.actionsFor("pad:l1").includes("jump"));
  }

  private frameInput(f: FpsFrame, aiming: boolean): YeetInput {
    const inp = shell.input;
    const st = inp.stick();
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    let select = f.select;
    if (select < 0 && f.cycle !== 0) {
      // the wheel skips guns you do not own yet
      const owned = TUNING.weaponOrder.filter((w) => this.sim.player.owned.includes(w));
      select = cycleWeapon(TUNING.weaponOrder, owned, this.sim.player.weapon, f.cycle);
    }
    return {
      ...NO_INPUT,
      moveX: clamp((inp.isDown("move_right") ? 1 : 0) - (inp.isDown("move_left") ? 1 : 0) + st.x + (this.tf?.moveX ?? 0)),
      moveZ: clamp((inp.isDown("move_up") ? 1 : 0) - (inp.isDown("move_down") ? 1 : 0) - st.y + (this.tf?.moveZ ?? 0)),
      jump: inp.takePress("jump") || (this.tf?.jump ?? false),
      firePressed: f.firePressed,
      fireHeld: f.fireHeld,
      select: weaponInputSlot(select),
      reset: f.reset,
      heal: f.heal,
      aiming,
      sprint: f.sprintHeld,
      reload: f.reload,
      slash: f.slash || this.sim.player.weapon === "shield" && f.aimedFirePressed,
      slashHeld: f.slashHeld,
      ...(this.touch ? { touch: true } : {}), // gentler Gatling wobble for thumbs (the server sees it too)
    };
  }

  /**
   * A touch player's look this frame: the thumb's drag (already scaled), plus the gyro (scaled down with the zoom,
   * like the drag), then aim assist if it is on: slower over a target, easing onto it while you play. The targets
   * are the figures as drawn (what you see), each checked for a clear line from your eye.
   */
  private touchLook(dYaw: number, dPitch: number, firing: boolean, dt: number): [number, number] {
    const t = this.tf!;
    const zoom = this.zoomFactor();
    dYaw += t.gyroYaw * zoom;
    dPitch += t.gyroPitch * zoom;
    const moving = Math.abs(t.moveX) + Math.abs(t.moveZ) > 0.1;
    return this.assistedLook(dYaw, dPitch, firing || moving || dYaw !== 0 || dPitch !== 0, dt, this.touch!.assist);
  }

  private assistedLook(dYaw: number, dPitch: number, active: boolean, dt: number, enabled: boolean, combo = false, lunge = false): [number, number] {
    if (this.third >= 0.5 || this.sim.helpless) return [dYaw, dPitch];
    // a shake move's look (homing in, the lock-on, the down shake's dip) comes before aim assist
    if (!this.shakeRun.look() && (!enabled || !active)) return [dYaw, dPitch];
    const pl = this.sim.player;
    const eye = this.sim.eye();
    const { targets, visible } = this.enemiesInView();
    const look = { eye, yaw: pl.yaw, pitch: pl.pitch, dYaw, dPitch, active, dt };
    const comboTurn = enabled && combo ? sakuraComboTurn(look, targets, visible, lunge) : null;
    if (comboTurn) return [dYaw + comboTurn.dYaw, dPitch];
    const turn = combatShakeLook(this.shakeRun, pl, eye, targets, visible, dt);
    if (turn) return [dYaw + turn.dYaw, dPitch + turn.dPitch];
    if (!enabled || !active || !targets.length) return [dYaw, dPitch];
    const out = combatAimAssist(look, targets, visible, pl.weapon === "copter" && !pl.onGround);
    return [out.dYaw, out.dPitch];
  }

  /** The enemies as drawn (what you see: duel players, the bot, standing dummies), and a clear-line check per one. */
  private updateCopterMarks(pl: PlayerState): void {
    const show = pl.weapon === "copter" && !pl.onGround && pl.dead === 0 && !this.cinema.playing;
    this.copterMarks.visible = show;
    if (!show) return;
    const { targets, visible } = this.enemiesInView();
    targets.forEach((target, index) => {
      let mark = this.copterMarks.children[index];
      if (!mark) {
        mark = new THREE.Group();
        const ring = new THREE.Mesh(this.copterRing, this.copterRingMaterial);
        ring.rotation.x = -Math.PI / 2;
        const glow = new THREE.Mesh(this.copterGlow, this.copterGlowMaterial);
        glow.position.y = .95;
        glow.scale.y = 1.3;
        mark.add(ring, glow);
        this.copterMarks.add(mark);
      }
      mark.visible = visible(index);
      mark.position.set(target.x, target.y - PIVOT + .06, target.z);
    });
    for (let index = targets.length; index < this.copterMarks.children.length; index++) this.copterMarks.children[index].visible = false;
  }

  private enemiesInView(): { targets: Vec3[]; visible: (i: number) => boolean } {
    const targets: Vec3[] = [];
    this.others.forEach((fig, j) => {
      if (fig.root.visible && j !== (this.link?.slot ?? 0) && this.sim.players[j]?.dead === 0) targets.push(fig.root.position);
    });
    this.views.forEach((v, i) => {
      if (this.sim.dummies[i]?.down === 0 && v.fig.root.visible) targets.push(v.fig.root.position);
    });
    return { targets, visible: combatSight(this.sim.arena, this.sim.eye(), targets) };
  }

  /**
   * A shake: the move it makes with the gun in hand (shake.ts), started if none is playing. Reaper's Kick checks
   * for an enemy in hook range first (then any shake is a YEETREAP).
   */
  private startShake(dir: ShakeDir): void {
    if (this.shakeRun.active || this.sim.helpless || this.third >= 0.5) return;
    const pl = this.sim.player;
    const { targets, visible } = this.enemiesInView();
    const move = combatShake(pl, dir, targets, visible);
    if (!move) return;
    this.shakeRun.start(move);
    Log.debug("touch", `shake ${dir}: ${move.name}`);
  }

  /** The arena as drawn: walls cut at their drawn height (the camera's view of what is in the way). */
  private drawnArena(): Arena {
    if (this.drawn?.src !== this.sim.arena) {
      const arena = this.sim.arena;
      this.drawn = { src: arena, arena: { dummySpawns: arena.dummySpawns, boxes: arena.boxes.map((b) => b.kind === "wall" && b.drawTop !== undefined
        ? { ...b, max: { ...b.max, y: Math.min(b.max.y, b.drawTop) } } : b) } }; // drawTop is a height, as room.ts draws it
    }
    return this.drawn.arena;
  }
  private drawn: { src: Arena; arena: Arena } | null = null;

  /** Metres from the eye to the first wall along the aim (the digital sight's readout; 300 when open sky). */
  private sightRange(): number {
    const pl = this.sim.player;
    return rayArena(this.sim.arena, this.sim.eye(), aimDir(pl.yaw, pl.pitch), 300);
  }

  // ---- events -> effects -------------------------------------------------------
  /** The level's own events (whoever caused them): explosions and the shark. True if it was one. */
  private onWorldEvent(e: TaggedEvent | YeetEvent): boolean {
    if (e.type === "yardImpact") {
      this.sound.play("bonk", falloffDb(this.tmpA.set(e.at.x, e.at.y, e.at.z).distanceTo(this.camera.position)));
      return true;
    }
    if (e.type === "sharkApproach") {
      const who = (e as TaggedEvent).p ?? 0;
      this.props.shark(e.at, () => { const v = this.sim.players[who]; return v && (v.swimT > 0 || v.swallowed) ? v.pos : null; });
      return true;
    }
    if (e.type === "explode" && e.kind === "door") { // it only breaks: splinters and a crash, no fireball
      this.props.smashDoor(e.index, e.push ?? { x: 0, y: 0, z: 0 });
      const away = this.tmpA.set(e.at.x, e.at.y, e.at.z).distanceTo(this.camera.position);
      this.sound.play("door_smash", falloffDb(away));
      this.shake.addTrauma(away < 6 ? 0.55 : 0.2);
      return true;
    }
    if (e.type === "explode") {
      const spec = TUNING.explosive[e.kind];
      this.fx.explosion(this.tmpA.set(e.at.x, e.at.y + 0.4, e.at.z), spec.radius);
      if (e.kind === "truck") {
        // a truck is the big one: a second, taller fireball rolling up out of the first, and a second report
        this.fx.explosion(this.tmpA.set(e.at.x, e.at.y + spec.radius * 0.35, e.at.z), spec.radius * 1.25);
        this.props.explode(this.tmpA.set(e.at.x, e.at.y + 1, e.at.z), spec.radius * 1.4);
        this.sound.play("grenade_blast");
      }
      this.sound.play("kaboom");
      const pl = this.sim.player;
      const near = Math.hypot(pl.pos.x - e.at.x, pl.pos.z - e.at.z);
      this.shake.addTrauma(near < spec.radius * 2 ? (e.kind === "truck" ? 1 : 0.8) : e.kind === "truck" ? 0.55 : 0.35);
      if (e.kind !== "drum") {
        this.hud.pop("KABOOM!", true);
        if (near < spec.radius * 2) this.announceStamp("kaboom");
      }
      return true;
    }
    if (e.type === "explosiveBack") return true;
    if (e.type === "blast") {
      // a rocket or grenade going off: the same pink fireball, smaller
      this.fx.explosion(this.tmpA.set(e.at.x, e.at.y, e.at.z), e.radius * 0.8);
      this.sound.play("grenade_blast");
      const pl = this.sim.player;
      const near = Math.hypot(pl.pos.x - e.at.x, pl.pos.y - e.at.y, pl.pos.z - e.at.z);
      this.shake.addTrauma(near < e.radius * 1.5 ? 0.6 : near < e.radius * 4 ? 0.25 : 0.08);
      return true;
    }
    if (e.type === "bounce") {
      this.sound.play("bonk");
      return true;
    }
    if (e.type === "eaten") {
      if (e.who !== "player") this.props.shark(e.at);
      this.sound.play("shark_bite");
      this.sound.play("splat", -6);
      const me = this.link?.slot ?? 0;
      if (e.who === "player" && ((e as TaggedEvent).p === me || e.by === me)) this.announceStamp("shark");
      if (e.who === "player" && (e as TaggedEvent).p === me) {
        if (e.by < 0 && !this.training && !this.link) this.killView = { slot: me, name: "Shark", how: "shark", camera: "environment", environment: { ...e.at } };
        this.hud.pop("EATEN BY A SHARK!", true);
        this.sound.play("crowd_aww");
      } else if (e.who === "player") {
        this.hud.feedLine("FED TO THE SHARK", "the other player");
        this.sound.play("crowd_cheer");
      } else {
        this.views[e.who].lastWeapon = "shotgun";
        this.hud.feedLine("FED TO THE SHARK", this.views[e.who].name);
      }
      return true;
    }
    return false;
  }

  /** The trail follows the attacking figure in third person, or sits ahead of the first-person blade. */
  private slashTrail(reverse: boolean, figure?: THREE.Object3D): void {
    const root = figure ?? (Math.max(this.third, this.flight) > 0.5 ? this.body.root : null);
    if (root) root.localToWorld(this.tmpA.set(0, 0.7, 1));
    else this.tmpA.set(0, 0, -1).applyQuaternion(this.camera.quaternion).multiplyScalar(1.5).add(this.camera.position);
    this.fx.slash(this.tmpA, reverse);
  }

  private readonly weaponCue = (name: string): void => { this.sound.play(name); };
  private readonly projectileLaunchPoint: NonNullable<Parameters<typeof this.props.update>[1]> = (projectile, out) => {
    const { owner, weapon, kind } = projectile;
    const alternate = weapon === "axe" && kind === "grenade";
    if (!alternate && kind !== "rocket") return null;
    if (owner !== (this.link?.slot ?? 0)) {
      const actor = this.others[owner];
      if (!actor?.root.visible || this.sim.players[owner]?.weapon !== weapon) return null;
      return alternate ? actor.alternateMuzzleWorld(weapon, out) : actor.muzzleWorld(weapon, out);
    }
    if (weapon !== this.sim.player.weapon) return null;
    if (!this.vm.root.visible) return alternate ? this.body.alternateMuzzleWorld(weapon, out) : this.body.muzzleWorld(weapon, out);
    if (this.vm.weapon !== weapon) return null;
    return alternate ? this.vm.alternateMuzzleWorld(out) : this.vm.muzzleWorld(out, true);
  };

  private onEvent(e: YeetEvent): void {
    Log.debug("yeet", e.type);
    if (this.onWorldEvent(e)) return;
    const pl = this.sim.player;
    switch (e.type) {
      case "fire": {
        const w = TUNING.weapons[e.weapon];
        this.vm.fired(e.weapon, w.trauma, e.aimed);
        this.sound.play("fizz", e.weapon === "pistol" || e.weapon === "shotgun" ? -8 : 0);
        this.body.fire(e.weapon); // seen when the camera is out (pops, tumbles)
        this.sound.play(e.weapon === "rocket" && this.vm.hasAnimatedRocket ? "rocket_backblast" : FIRE_SOUND[e.weapon]);
        this.gunSounds.fired(e.weapon);
        this.shake.addTrauma(w.trauma * (e.aimed ? 0.6 : 1));
        // every gun but the Gatling Copter knocks you out of zoom (playtest 3)
        if (e.aimed && e.weapon !== "copter") this.aimKnock = AIM_KNOCK;
        // the Spin Doctor's aimed shot ends aiming outright: press aim again to scope back in
        if (e.aimed && e.weapon === "sniper" && !this.forceAim) { this.aimDropped = true; this.touch?.clearAim(); }
        const pop = FIRE_POP[e.weapon];
        if (pop) this.hud.pop(pop);
        this.camera.updateMatrixWorld(true);
        if (!e.tracers.length) break; // a rocket or grenade: no tracers (the projectile is drawn in flight)
        const thirdPerson = e.weapon === "copter" ? !this.vm.root.visible : Math.max(this.third, this.flight) > 0.5;
        const origin = e.tracers[0].from;
        const from = thirdPerson
          ? (e.weapon === "copter" ? this.body.muzzleWorld(e.weapon, this.tmpA) : null) ?? this.tmpA.set(origin.x, origin.y, origin.z)
          : this.vm.muzzleWorld(this.tmpA, e.weapon === "copter");
        let hitBoard = false;
        for (const t of e.tracers) {
          const board = this.tutorial?.boardHit(t) ?? null;
          const end = board ?? t.to;
          hitBoard ||= board !== null;
          const to = this.tmpB.set(end.x, end.y, end.z);
          this.fx.tracer(from, to, t.hit || board !== null);
          const dist = Math.hypot(end.x - t.from.x, end.y - t.from.y, end.z - t.from.z);
          if (dist < w.range - 0.01) this.fx.puff(to);
        }
        if (hitBoard) {
          this.hud.hitMarker();
          this.sound.play("thwack");
        }
        break;
      }
      case "hit": {
        const v = this.views[e.dummy];
        v.fig.flash();
        v.fig.setHp(this.sim.dummies[e.dummy].hp / TUNING.dummy.hp);
        v.lastWeapon = pl.crashing || e.damage === TUNING.copter.crashDamage ? "crash" : pl.weapon;
        this.hud.hitMarker();
        this.sound.play("thwack");
        if (e.headshot) { this.hud.pop("HEADSHOT", true); this.sound.rex("headshot"); }
        this.stats.hits++;
        break;
      }
      case "down": {
        const v = this.views[e.dummy];
        this.hud.feedLine(v.lastWeapon === "crash" ? "SQUASHED" : v.lastWeapon === "yeetreap" ? "YEETREAPED" : DOWN_VERB[v.lastWeapon], v.name);
        this.sound.play("boing");
        this.sound.play("crowd_cheer");
        this.announce("knockout");
        this.barks.ko(this.link?.slot ?? 0);
        this.kos++;
        break;
      }
      case "respawn":
        this.views[e.dummy].fig.setHp(1);
        this.views[e.dummy].quat.copy(facing(this.sim.dummies[e.dummy].face));
        this.sound.play("popin");
        break;
      case "yeet":
        if (this.third < 0.5) this.hud.pop("YEET!");
        this.sound.yeet(e.speed);
        // Boomstick launches stay in first person: the legs swinging into view sell those (playtest)
        if (this.sim.player.weapon !== "shotgun") this.startKick(e.speed);
        break;
      case "bonk":
        if (e.who === "player" && pl.dead > 0) break; // a knocked-out body tumbling into a wall: no bonk (playtest)
        this.stats.bonks++;
        this.sound.play("bonk");
        if (e.who === "player") {
          this.hud.pop("BONK!", false, true); // bonks hurt: the pink impact stamp
          this.sound.play("crowd_aww"); // the crowd feels it with you
          this.announce("bonked");
          this.shake.addTrauma(TUNING.bonk.trauma);
        } else {
          this.hud.feedLine("BONKED", this.views[e.who].name);
        }
        break;
      case "land":
        if (e.speed > HARD_LANDING) {
          this.shake.addTrauma(0.3);
          this.sound.play("thud_hard");
        }
        break;
      case "overheat":
        this.hud.pop("OVERYEATED!", true);
        this.announce("overyeated");
        this.sound.play("sputter");
        break;
      case "crash":
        this.hud.pop("KABOOM!", true);
        this.sound.play("kaboom");
        this.shake.addTrauma(TUNING.copter.crashTrauma);
        this.fx.puff(this.tmpA.set(e.at.x, e.at.y + 0.3, e.at.z), true);
        break;
      case "switch":
        this.vm.setHold("none");
        this.vm.show(e.weapon);
        if (this.sandboxWeaponSelect) this.sandboxWeaponSelect.value = String(TUNING.weaponOrder.indexOf(e.weapon));
        this.gunSounds.switched(); // the old gun goes away, then the new one comes up
        break;
      case "tumble":
        this.hud.pop("WHOA!", true);
        this.sound.play("tumble");
        break;
      case "getUp":
        this.sound.play("thud"); // the body hits the ground in its get-up's lying pose
        break;
      case "recover":
        break;
      case "pickup": {
        this.vm.show(pl.weapon);
        this.hud.feedNote(`PICKED UP · ${TUNING.weapons[e.weapon].name}`);
        this.sound.play("pickup");
        const discovered = this.tutorial?.discover(e.weapon);
        if (discovered) this.tutorialLore.push(`discover-${discovered}`);
        if (e.weapon === "copter") this.announce("gatling_copter");
        break;
      }
      case "dummyAim":
        this.sound.play("alert");
        break;
      case "dummyFire": {
        const d = this.sim.dummies[e.dummy]?.pos;
        this.sound.play("lob", d ? falloffDb(this.camera.position.distanceTo(this.tmpA.set(d.x, d.y, d.z))) : 0);
        break;
      }
      case "ballPop":
        this.sound.play("splat");
        this.fx.puff(this.tmpA.set(e.at.x, e.at.y, e.at.z));
        break;
      case "playerHit":
        this.sound.play("ouch");
        this.hud.hurtFlash(this.bearingFrom(this.sim.dummies[e.dummy]?.pos));
        this.shake.addTrauma(0.35);
        break;
      case "playerDown":
        if (!this.training && !this.link) this.killView = { slot: this.sim.players.length + e.dummy, name: this.views[e.dummy]?.name };
        this.killer = this.views[e.dummy]?.name ?? "a dummy";
        this.killerOp = undefined;
        this.hud.feedLine("WAS KNOCKED OUT BY", this.killer);
        this.sound.play("ko");
        this.sound.play("crowd_aww"); // the "you got knocked out" line comes from downVoice (every mode)
        break;
      case "selfDown":
        if (e.target !== this.sim.localIndex) break;
        this.selfKnockout = true;
        this.killer = shell.i18n.t(`hud.ko_${e.cause}`);
        if (!this.training && !this.link && !this.killView) this.killView = { slot: this.sim.localIndex, name: this.killer, camera: "victim", how: e.cause };
        this.killerOp = undefined;
        break;
      case "environmentDown":
        if (e.target !== this.sim.localIndex) break;
        if (this.training && e.how === "bonk") {
          this.selfKnockout = true;
          this.killer = shell.i18n.t("hud.ko_bonk");
          this.killerOp = undefined;
        } else if (!this.training && !this.link) {
          this.killView = { slot: e.target, at: this.sim.time, how: e.how, environment: e.how === "bonk" ? undefined : e.at,
            camera: e.how === "bonk" ? "victim" : "environment" };
        }
        break;
      case "shieldBash":
        if (!e.followup) this.vm.slashed("shield", 1);
        if (!this.link) this.shieldBashFeedback(e);
        break;
      case "playerRespawn":
        this.selfKnockout = false;
        this.vm.setHold("none"); // respawning ends any hold move
        this.vm.show(pl.weapon);
        break;
      case "grenadePrimed":
        this.gunSounds.pinPulled();
        this.vm.primeGrenade();
        this.hud.notice(shell.i18n.t("hud.grenadePrimed"));
        break;
      case "heal": this.hud.notice(e.ringOut ? `−${Math.round(e.amount)}% DAMAGE` : `+${Math.round(e.amount)} HEALTH`); this.sound.play("heal_done"); break;
      case "healthPack": this.hud.feedNote(`PICKED UP · HEALTH PACK ×${TUNING.supplies.healthUses}`); this.hud.notice(shell.input.lastDevice === "pad_playstation" ? "TRIANGLE TO HEAL" : shell.input.lastDevice.startsWith("pad_") ? "Y TO HEAL" : this.touch ? "TAP + TO HEAL" : "V TO HEAL"); this.sound.play("popin"); break;
      case "healing": this.hud.notice("HEALING"); this.sound.play("heal_start"); this.healTicks = 0; break;
      case "reload":
        if (!this.vm.usesTimedReloadSound(e.weapon)) this.sound.play(RELOAD_SOUND[e.weapon] ?? "reload");
        break;
      case "reloaded":
        if (!this.vm.usesTimedReloadSound(e.weapon)) this.sound.play(LOADED_SOUND[e.weapon] ?? "loaded");
        break;
      case "dry":
        this.sound.play("dry");
        break;
      case "slash":
        this.vm.slashed(e.weapon, e.combo);
        if (e.weapon !== "shield") this.slashTrail(e.combo % 2 === 0);
        this.sound.play(e.hits > 0 ? (e.weapon === "shield" ? "bonk" : "shing") : "swish");
        if (e.reap && e.hits > 0) this.hud.pop("REAP!", true); // only a slash that hit (playtest 2026-11-29)
        else if (e.weapon === "sakura" && e.combo >= 2 && e.hits > 0) this.hud.pop(`x${e.combo}`);
        if (e.hits > 0) this.shake.addTrauma(e.reap ? 0.35 : 0.15);
        break;
      case "flip":
        this.flipT = 0;
        this.flipKind = e.kind;
        this.flipSide = e.side;
        break;
      case "lunge":
        this.sound.play("swish");
        break;
      case "axeCanisterCue":
        this.sound.play(e.sound);
        break;
      case "grenadeSlash":
        this.gripGrenadeUntil = this.time + TUNING.reaper.flipTime;
        // Kaboomerax, F + Fire: the leap and flip are watched from outside (playtest 2026-11-24)
        this.vm.firedAlternate();
        this.body.fireAlternate("axe");
        this.hud.pop("GRENADE SLASH!", true);
        this.announceStamp("grenade_slash");
        this.sound.play("swish");
        this.startKick(0, TUNING.axe.camera, 0);
        break;
      case "hook":
        this.hud.pop("HOOKED!");
        this.sound.play("shing");
        this.vm.setHold("hook");
        if (this.debugReap) this.marks.push([this.sim.time + 0.25, "hook"]); // ?hold=hook: the hook pose eased in
        this.marks.sort((x, y) => x[0] - y[0]);
        break;
      case "unhook":
        this.vm.setHold("none");
        break;
      case "yeetreap":
        if (this.debugReap) {
          this.marks.push([this.sim.time + 0.3, "yeetreap"]);
          this.marks.sort((a, b) => a[0] - b[0]);
        }
        // e.dummy is a target code: a dummy's index, or PLAYER_CODE + a player (a duel or a bot match). Only dummies
        // have a view to note the kill weapon on (a YEETREAP on the bot crashed here, 2026-11-22)
        if (e.dummy < PLAYER_CODE) this.views[e.dummy].lastWeapon = "yeetreap";
        // a player's knockout stamps YEETREAP! from the room's pvpDown (no double stamp); dummies have none
        if (e.dummy < PLAYER_CODE) this.hud.pop("YEETREAP!", true);
        this.sound.play("kaboom");
        this.sound.play("crowd_cheer");
        this.announce("yeetreap");
        this.shake.addTrauma(0.7);
        this.vm.setHold("none");
        break;
      case "stance":
        this.vm.setHold(e.on ? "stance" : "none");
        if (e.on) this.sound.play("swish");
        break;
      case "dash":
        this.sound.play("swish");
        this.shake.addTrauma(0.2);
        break;
      case "ultraslash":
        this.gripUltraUntil = this.time + TUNING.sakura.ultra.interval;
        this.vm.ultra();
        this.slashTrail(e.round % 2 === 0);
        if (e.round === 1) {
          this.hud.pop("ULTRASLASH!", true);
          this.announceStamp("ultraslash");
        }
        this.sound.play("revolver");
        this.sound.play(e.hits > 0 ? "shing" : "swish");
        if (e.hits > 0) this.shake.addTrauma(e.last ? 0.45 : 0.2);
        break;
      case "yeetSlam":
        this.fx.slam(this.tmpA.set(pl.pos.x, pl.pos.y, pl.pos.z));
        this.sound.play("bonk");
        this.sound.play("thud");
        this.sound.play("crowd_cheer");
        this.shake.addTrauma(.55);
        this.hud.pop("YEET SLAM!", true);
        this.announceStamp("yeet_slam");
        this.startKick(0, TUNING.reaper.heroLanding.time);
        break;
      case "heroLanding":
        this.sound.play("thud");
        this.shake.addTrauma(0.4);
        this.hud.pop("HERO LANDING!");
        this.sound.play("crowd_cheer");
        this.announce("hero_landing");
        this.startKick(0, TUNING.reaper.heroLanding.time); // watch yourself land: out for the whole kneel
        if (this.debugHero) {
          this.marks.push([this.sim.time + 0.35, "hero"]);
          this.marks.sort((a, b) => a[0] - b[0]);
        }
        break;
      case "finisher":
        this.hud.pop("FINISHER!", true);
        this.sound.play("boom");
        this.sound.play("crowd_cheer");
        this.announce("finisher");
        this.shake.addTrauma(0.5);
        break;
    }
  }

  /** Special grip states that need more information than the normal body pose supplies. */
  private moveGrip(pl: PlayerState, axeHeld: boolean): string | undefined {
    if (pl.weapon === "sakura") {
      if (pl.ultraLeft > 0 || this.time < this.gripUltraUntil) return "ultra";
      if (pl.stance && pl.stanceDashed && !pl.onGround) return "dash";
    }
    if (pl.weapon === "axe") {
      if (this.time < this.gripGrenadeUntil) return "grenade";
      if (axeHeld) return "raise";
    }
    if (pl.weapon === "reaper" && this.flipT < TUNING.reaper.flipTime) return "reap";
    return undefined;
  }

  // ---- drawing -----------------------------------------------------------------
  private updateFirstPersonGrip(weapon: WeaponId, dt: number): boolean {
    const editor = this.gripEditor!;
    editor.setWeapon(weapon);
    this.vm.setEditorGrip(editor.adjustment(weapon) ?? {}, true, editor.adjustingShieldPistol());
    if (!editor.animating() || this.gripPreviewWeapon !== weapon) {
      this.gripPreviewTime = 0;
      this.vm.resetEditorMotion();
    }
    this.gripPreviewWeapon = weapon;
    if (editor.animating()) {
      if (this.gripPreviewTime === 0) {
        this.vm.fired(weapon, TUNING.weapons[weapon].trauma, editor.aiming());
      }
      this.gripPreviewTime += dt;
      if (this.gripPreviewTime >= 3) this.gripPreviewTime = 0;
    }
    this.vm.setReload((this.gripPreviewTime - 1.1) / 1.1);
    return this.previewFirstPersonState(weapon, editor.specialState(), dt, editor.animating());
  }

  /**
   * Hold a fixed slash pose for fitting, or repeat the full swing when Animation is enabled.
   */
  private previewFirstPersonState(weapon: WeaponId, state: string, dt: number, animate: boolean): boolean {
    const hold = state === "stance" || state === "dash" ? "stance" : state === "hook" || state === "reap" ? "hook"
      : state === "raise" || state === "grenade" ? "raise" : "none";
    this.vm.setHold(hold);
    const cut = state === "slash" || state === "ultra" || state === "grenade";
    if (!cut || this.gripStateShown !== `${weapon}|${state}`) this.gripSlashT = Infinity;
    this.gripStateShown = `${weapon}|${state}`;
    if (!cut) return false;
    if (!animate) {
      this.gripSlashT = Infinity;
      if (state === "ultra") this.vm.ultra();
      else this.vm.slashed(weapon, 0);
      return true;
    }
    this.gripSlashT += dt;
    if (this.gripSlashT < (state === "ultra" ? 1.1 : 0.8)) return false;
    this.gripSlashT = 0;
    if (state === "ultra") this.vm.ultra();
    else this.vm.slashed(weapon, this.gripSlashCombo++);
    return false;
  }

  /**
   * The first-person grip editor does not draw the third-person body, but a copy from third person needs it posed
   * (hidden) with the saved third-person grip: the editor's frozen pose in the copy's stance and gunblade state.
   */
  private poseBodyForGripCopy(dt: number, pl: PlayerState): void {
    const copy = this.gripCopyBody;
    if (!copy || !this.gripEditor) return;
    const pose: PoseInput = { weapon: pl.weapon, speed: 0, onGround: true, aim: Number(copy.aimed), pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };
    this.body.setGripAdjustment(copy.grip);
    this.body.setPose(this.posed({ ...pose, ...this.gripEditor.specialPose(this.time) }));
    this.body.update(dt, this.camera, true);
    this.tickGripCopy();
  }

  /** Counts down the frames a grip copy wears on the body, then hands control back to the editor. */
  private tickGripCopy(): void {
    const copy = this.gripCopyBody;
    if (!copy || --copy.frames > 0) return;
    this.gripCopyBody = null;
    copy.done();
  }

  /** The level's own fog distances (levelLook.ts), which the haze stretches as the camera climbs. */
  private fogBase = { near: 70, far: 260 };
  /** 0 outdoors, 1 under a roof: how far the haze has eased away. */
  private indoorK = 0;

  private placeCamera(dt: number): void {
    if (shell.params.has("mapview")) {
      this.camera.fov = 48;
      this.camera.updateProjectionMatrix();
      const floors = this.sim.level.arena.boxes.filter((b) => b.kind === "floor");
      const span = Math.max(...floors.flatMap((b) => [Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.z), Math.abs(b.max.z)]));
      this.camera.position.set(span * 1.15, span * 1.45, span * 1.4);
      this.camera.lookAt(0, 0, 0);
      // debug: ?mapview&viewat=px,py,pz,lx,ly,lz looks from p at l (art review shots), with the real fov and fog
      const at = shell.params.get("viewat")?.split(",").map(Number);
      if (at?.length === 6 && at.every(Number.isFinite)) { this.camera.fov = 65; this.camera.updateProjectionMatrix(); this.camera.position.set(at[0], at[1], at[2]); this.camera.lookAt(at[3], at[4], at[5]); }
      this.vm.root.visible = this.body.root.visible = false;
      return;
    }
    const pl = this.sim.player;
    const eye = this.sim.eye();
    const s = this.shake.update(dt, effectiveShake(shell.settings));
    // The scope shows the sim's true yaw and pitch while braced. The post-shot flip still turns the view.
    const steadyScope = !this.editingGrips && !this.showcase && this.vm.root.visible && pl.weapon === "reaper" && this.aim > SCOPE_AT;
    let roll = steadyScope ? 0 : s.angle;
    if (!steadyScope && pl.stun > 0 && !shell.settings.access.reduce_motion) roll += Math.sin(this.time * 22) * 0.07 * (pl.stun / TUNING.bonk.stun);
    this.camera.position.set(eye.x, eye.y, eye.z);
    // Reaper's Kick flip: one full turn of the view (pitch for flips, roll for a cartwheel), back on your aim after
    let flipPitch = 0;
    this.flipT += dt;
    if (this.flipT < TUNING.reaper.flipTime && !shell.settings.access.reduce_motion) {
      const k = this.flipT / TUNING.reaper.flipTime;
      const turn = Math.PI * 2 * (k * k * (3 - 2 * k));
      const [p, r] = FLIP_AXIS[this.flipKind];
      flipPitch = p * turn;
      // camera roll z > 0 turns the view anticlockwise; a right cartwheel spins it clockwise (playtest)
      roll -= r * turn * this.flipSide;
    }
    const shake = steadyScope ? 0 : SHAKE_TO_RAD;
    this.camera.rotation.set(pl.pitch + flipPitch + s.y * shake, pl.yaw + s.x * shake, roll);
    if (this.editingGrips && this.editingFirstPerson) {
      this.vm.root.visible = true;
      this.body.root.visible = false;
      this.poseBodyForGripCopy(dt, pl);
      return;
    }

    // tumbling or knocked out: swing out behind you (from the direction you faced as it began) and watch
    const wantThird = (pl.tumbling > 0 || pl.getUp > 0 || pl.dead > 0 || ((pl.grenadeRecovery || pl.sniperBackFall) && pl.tumbleAge > 0)) && !shell.settings.access.reduce_motion;
    if (wantThird && this.third === 0) {
      this.chaseYaw = pl.yaw;
      this.bodyRoll = 0;
    }
    const step = dt / CHASE.blend;
    this.third = wantThird ? Math.min(1, this.third + step) : Math.max(0, this.third - step * 2);
    // flying the Gatling Copter up: the camera pulls out behind you and you keep flying and aiming
    if (pl.onGround) this.groundY = pl.pos.y;
    const flying = pl.weapon === "copter" && pl.dead === 0 && !pl.onGround && pl.pos.y - this.groundY > FLIGHT.rise
      && !this.vm.scoped && !shell.settings.access.reduce_motion;
    this.flight = flying ? Math.min(1, this.flight + dt / FLIGHT.blend) : Math.max(0, this.flight - dt / FLIGHT.blend);
    const flightCam = this.third === 0 && this.flight > 0;
    // the launch kick-out (when not already tumbling): out, hold, snap back
    this.kickT += dt;
    const kick = this.third > 0 || flightCam ? 0 : this.showcase ? 1 : this.kickBlend();
    const out = steadyScope && !this.sim.helpless && !this.showcase ? 0 : Math.max(this.third, kick, flightCam ? this.flight : 0);
    this.vm.root.visible = out < 0.5;
    this.body.root.visible = out > 0.05;
    this.updateAimFov();
    if (out === 0) {
      this.cameraClearance = null;
      return;
    }
    const kicking = this.third === 0;

    // your body: facing where you face, flipping head over heels at the sim's tumble rate
    const faceDown = pl.grenadeRecovery && pl.getUp > getUpSeconds(pl.getUpId);
    const onBack = pl.sniperBackFall && pl.onGround && pl.getUp === 0;
    this.bodyRoll = faceDown ? Math.PI / 2 : onBack ? -Math.PI / 2 : kicking ? 0 : pl.getUp > 0 ? settleRoll(this.bodyRoll, dt) : this.bodyRoll + pl.tumbleRoll * dt;
    const bodyHeight = (faceDown || onBack ? 0.24 : PIVOT) - heroLandingBodyDrop(this.sim.kneelDepth(pl));
    this.body.root.position.set(pl.pos.x, pl.pos.y + bodyHeight, pl.pos.z);
    facing(pl.yaw, this.body.root.quaternion).multiply(this.qA.setFromAxisAngle(X_AXIS, this.bodyRoll));
    // a flip seen from outside (the grenade slash pops the camera out for it): the body turns head over heels
    const flipping = this.flipT < TUNING.reaper.flipTime && !shell.settings.access.reduce_motion;
    const flipK = flipping ? this.flipT / TUNING.reaper.flipTime : 0;
    if (flipping) {
      const turn = Math.PI * 2 * (flipK * flipK * (3 - 2 * flipK));
      const sign = this.flipKind === "frontflip" ? 1 : -1; // + about the body's x tips the head forward
      if (this.flipKind === "cartwheel") this.body.root.quaternion.multiply(this.qA.setFromAxisAngle(Z_AXIS, -turn * this.flipSide));
      else this.body.root.quaternion.multiply(this.qA.setFromAxisAngle(X_AXIS, sign * turn));
    }
    const livePose = inputFromPlayer(pl, this.sim.time, this.aim, this.sim.kneelDepth(pl) / TUNING.reaper.heroLanding.kneel);
    if (this.editorReload) {
      livePose.reload = this.editorReload.primary;
      livePose.alternateReload = this.editorReload.alternate;
      livePose.reloadWristPreview = this.editorReload.wrist;
    }
    const frozen = this.gripEditor !== null && !this.gripEditor.animating();
    const bodyIn: PoseInput = frozen && this.gripEditor
      ? { weapon: pl.weapon, speed: 0, onGround: true, aim: Number(this.gripEditor.aiming()), pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 }
      : this.gripEditor && livePose.onGround && livePose.speed < 0.05
        ? { ...livePose, speed: 2.5 }
        : livePose;
    this.gripEditor?.setWeapon(pl.weapon);
    if (this.gripEditor) this.body.setGripAdjustment(this.gripCopyBody?.grip ?? this.body.withOffset(this.gripEditor.adjustment(pl.weapon) ?? {}, pl.weapon, this.gripEditor.aiming() ? 1 : 0)); // with this operator's offsets, as in play
    else if (this.sandboxGrips) {
      this.body.setGripAdjustment(this.body.withOffset(blendGrip(this.sandboxGrips.third, livePose, this.gripState), livePose.weapon, livePose.aim));
    }
    const previewPose = this.gripEditor
      ? { ...bodyIn, ...this.gripEditor.specialPose(this.time), previewShieldPistol: this.gripEditor.adjustingShieldPistol() }
      : { ...bodyIn, gripState: this.gripState };
    this.body.setPose(this.posed(flipping ? { ...previewPose, flip: flipK, onGround: false } : previewPose));
    this.body.update(dt, this.camera, frozen);
    this.tickGripCopy();

    // the chase point, pulled in if a wall is in the way
    const mid = vec(pl.pos.x, pl.pos.y + 1, pl.pos.z);
    if (flightCam) {
      // behind your aim: the camera keeps your look direction, so the crosshair still steers and aims
      const a = aimDir(pl.yaw, pl.pitch);
      const dv = vec(-a.x * FLIGHT.back, -a.y * FLIGHT.back + FLIGHT.up, -a.z * FLIGHT.back);
      const full = len(dv);
      // only what is drawn stops it: the walls' invisible tops (solid far up, to keep the copter in) pulled the
      // camera into your back high over Industrial Yard (playtest 2026-11-29)
      const dist = this.clearCameraDistance(this.drawnArena(), mid, normalize(dv), full, dt);
      if (dist < FLIGHT.hideBody) this.body.root.visible = false; // still squeezed in: never your back filling the view
      const t = this.flight * this.flight * (3 - 2 * this.flight);
      this.camera.position.lerp(this.tmpA.set(mid.x + dv.x * dist / full, mid.y + dv.y * dist / full, mid.z + dv.z * dist / full), t);
      return;
    }
    // tumbling: behind you, high; kick-out: off your right side, low, for a dramatic angle on the launch
    const show = kicking && this.showcase;
    const cy = kicking ? pl.yaw + (show ? (this.gripEditor?.angle() ?? this.showcaseSide) : this.kickSide) : this.chaseYaw;
    const orbitPitch = show ? (this.gripEditor?.elevation() ?? 0) : 0;
    const orbitDistance = SHOWCASE.distance * (this.gripEditor?.distance() ?? 1);
    const back = show ? orbitDistance * Math.cos(orbitPitch) - SHOWCASE.up * Math.sin(orbitPitch) : kicking ? KICK.distance : CHASE.back;
    const up = show ? SHOWCASE.up * Math.cos(orbitPitch) + orbitDistance * Math.sin(orbitPitch) : kicking ? KICK.up : CHASE.up;
    const want = vec(mid.x + Math.sin(cy) * back, mid.y + up, mid.z + Math.cos(cy) * back);
    const d = vec(want.x - mid.x, want.y - mid.y, want.z - mid.z);
    const full = len(d);
    const dist = this.clearCameraDistance(this.sim.arena, mid, normalize(d), full, dt);
    const k = dist / full;
    const chase = this.tmpA.set(mid.x + d.x * k, mid.y + d.y * k, mid.z + d.z * k);
    const t3 = kicking ? kick : this.third;
    const blend = t3 * t3 * (3 - 2 * t3);
    this.qB.copy(this.camera.quaternion);
    this.camera.position.lerp(chase, blend);
    this.lookM.lookAt(this.camera.position, this.tmpB.set(mid.x, mid.y, mid.z), Y_AXIS);
    this.qA.setFromRotationMatrix(this.lookM);
    this.camera.quaternion.copy(this.qB).slerp(this.qA, blend);
  }

  private clearCameraDistance(arena: Arena, origin: Vec3, direction: Vec3, reach: number, dt: number): number {
    const clear = Math.max(0.5, rayArena(arena, origin, direction, reach) - 0.3);
    const previous = this.cameraClearance ?? clear;
    // Pull in immediately to avoid looking through a wall. Ease out so a crate edge can't send the camera metres back in one frame.
    this.cameraClearance = Math.min(clear, clear + (previous - clear) * Math.exp(-dt / CAMERA_CLEARANCE_RECOVERY));
    return this.cameraClearance;
  }

  /** ?pose=...: replaces the live pose with a fixed one (art review stills of moments that are hard to catch). */
  private posed(p: PoseInput): PoseInput {
    switch (this.forcePose) {
      case "kneel": return { ...p, kneel: 1 };
      case "fling": return { ...p, fling: 1, onGround: false };
      case "tumble": return { ...p, tumbling: true };
      case "run": return { ...p, speed: 6 };
      case "aim": return { ...p, aim: 1 };
      case "ko": return { ...p, dead: true };
      case "look": return { ...p, pitch: 0.6, aim: 0.35 }; // looking up, gun following
      case "flip": return { ...p, flip: 0.5, onGround: false }; // mid-flip tuck (the spin itself is the world's)
      case "slash": return { ...p, weapon: "reaper", slash: 0.4 }; // the scythe mid-sweep
      default: return p;
    }
  }

  /**
   * The announcer: plays voice event "vo_<id>" with its subtitle (data/dialogue.json "announcer.<id>"). Until the
   * voice files exist it stays silent and shows nothing, so it never doubles the HUD's own pops.
   */
  /** Offers the line; returns its length in seconds (0: no such line, or said too recently). */
  private announce(id: string): number {
    return this.sound.say(id);
  }

  /** Personal stamp reactions: not in training or demos, or with the voice off. */
  private announceStamp(id: string): boolean {
    if (this.training || this.autoplay || !this.sound.isRunning() || shell.volume("voice") <= 0) return false;
    return this.announce(id) > 0;
  }

  /** Who may bark this frame: you, and the other players by how far away they are (yeet/barks.ts). */
  private barkFrame(myOperator: OperatorId, dt: number): void {
    const me = this.link?.slot ?? 0, eye = this.camera.position;
    const players = this.sim.players.flatMap((body, slot) => (this.link && !this.link.active[slot]) || body.swallowed ? [] : [{
      slot, body, own: slot === me,
      operator: slot === me ? myOperator : this.link?.profiles[slot]?.operator ?? "navy",
      falloffDb: slot === me ? 0 : falloffDb(Math.hypot(body.pos.x - eye.x, body.pos.y - eye.y, body.pos.z - eye.z)),
    }]);
    this.barks.update(players);
    this.moves.update(players, dt, this.sim.level.id);
    this.gunSounds.update();
  }

  /** "Taken down!" when you are knocked out, "Respawn!" when you are back (solo, bots and rooms alike). */
  private downVoice(pl: { dead: number }): void {
    const down = pl.dead > 0;
    if (down !== this.wasDown && !this.autoplay) this.announce(down ? "got_ko" : "spawn_in");
    this.wasDown = down;
  }

  /** Match-flow and result lines from the room's match status (src/core/announcerCues.ts). */
  private matchVoice(): void {
    const link = this.link, party = link?.party?.options;
    if (!link || !party || !link.match) return;
    const m = link.match;
    const next: CueMatch = { phase: m.phase, remaining: m.remaining, lives: [...m.lives], winners: [...m.winners] };
    const kos = this.sim.kos[link.slot] ?? 0;
    const cues = matchCues(this.lastMatch, next, { me: link.slot, mode: party.mode, scoreLimit: party.scoreLimit,
      startLives: party.lives, minutes: party.minutes, kosBefore: this.lastKos, kosNow: kos });
    if (next.phase === "playing" && this.lastMatch && this.lastMatch.phase !== "playing") this.streaks.reset();
    this.lastMatch = next; this.lastKos = kos;
    if (m.phase === "finished") this.sound.dropLines((id) => id === "match_point");
    for (const cue of cues) this.announce(cue);
  }

  /** The crowd's "ooooh": once per flight, when you have been in the air long enough to impress (GDD SFX). */
  private crowdAirtime(pl: { onGround: boolean; dead: number; pos: { y: number } }, dt: number): void {
    if (pl.onGround || pl.dead > 0) {
      this.airT = 0;
      this.oohed = false;
      this.bigAired = false;
      this.takeoffY = pl.pos.y;
      return;
    }
    this.airT += dt;
    if (!this.oohed && this.airT >= CROWD.oohAir) {
      this.oohed = true;
      this.sound.play("crowd_ooh");
    }
    if (!this.bigAired && pl.pos.y - this.takeoffY >= CROWD.bigAirHeight) {
      this.bigAired = true;
      const now = performance.now();
      if (now - this.lastBigAirVoiceAt >= CROWD.bigAirVoiceMs) {
        this.lastBigAirVoiceAt = now;
        this.announce("big_air");
      }
    }
  }

  // ---- duel vs bot ------------------------------------------------------------------
  /** The level to play; in a bot match the dummies stay home (it is you against the bot). */
  private static levelFor(id: string, botMatch: boolean, still: boolean): ReturnType<typeof levelById> {
    const level = levelById(id);
    if (botMatch) level.arena.dummySpawns = [];
    if (still) level.dummiesFight = false; // the "stand still" choice
    return level;
  }


  /**
   * ?yeetreap: the steps a player takes to YEETREAP the bot (the crash of 2026-11-22): Reaper's Kick in hand, the
   * bot held 1.8 m in front, F pressed and held to hook it, then Fire. Returns this step's input for player 1 (you).
   */
  private reapScript(input: YeetInput): YeetInput {
    const pl = this.sim.player;
    const t = this.sim.time;
    if (t < 1) return input;
    if (this.reapStart < 0) {
      this.reapStart = t;
      pl.hp = TUNING.player.hp;
      if (!pl.owned.includes("reaper")) pl.owned.push("reaper");
      pl.weapon = "reaper";
      pl.pitch = 0;
      this.vm.show("reaper");
    }
    const since = t - this.reapStart;
    if (since > 1.2) return input;
    const bot = this.sim.players[1];
    if (since < 0.5) {
      // keep the bot in reach in front of you until the hook has it
      bot.pos = { x: pl.pos.x - Math.sin(pl.yaw) * 1.8, y: pl.pos.y, z: pl.pos.z - Math.cos(pl.yaw) * 1.8 };
      bot.vel = { x: 0, y: 0, z: 0 };
    }
    const first = since < TUNING.step;
    const fire = since >= 0.5 && since < 0.5 + TUNING.step;
    return { ...input, slash: first, slashHeld: since < 0.5 + TUNING.step * 2, firePressed: fire };
  }

  /** True while the ?yeetreap script runs (the bot stands still for it). */
  private reapHolding(): boolean {
    return this.debugReap && this.sim.time >= 1 && (this.reapStart < 0 || this.sim.time - this.reapStart < 1.2);
  }

  /** "Player 2", or "Hard bot" for the bot. */
  private playerName(j: number): string {
    if (this.link?.party) return this.link.name(j);
    if (this.botSkill && j === 1 && this.botPersona) return botName(this.botPersona, this.botSeed);
    if (this.botSkill && j === 1) return `${this.botSkill[0].toUpperCase()}${this.botSkill.slice(1)} bot`;
    return `Player ${j + 1}`;
  }

  /** A bot match's events: yours play as always; the bot's and the hits between you go the way a remote player's do. */
  private routeBotMatch(e: TaggedEvent): void {
    if (e.type === "pvpDown" && e.weapon && e.by >= 0 && e.by !== e.target) {
      recordLocalWeaponKo(shell.store, e.weapon, e.by === 0);
    }
    if (this.onWorldEvent(e)) return;
    if (e.type === "pvpHit" || e.type === "pvpDown" || e.p === 1) this.onServerEvent(e);
    else this.onEvent(e);
  }

  /** The bot's figure, straight from the sim (no network smoothing), and the ?debug view. */
  private drawBot(dt: number): void {
    const st = this.sim.players[1];
    this.others.forEach((fig, j) => (fig.root.visible = j === 1 && !this.sim.players[j].swallowed));
    const fig = this.others[1];
    if (!fig || !st) return;
    const kneel = this.sim.kneelDepth(st);
    fig.root.position.set(st.pos.x, st.pos.y + PIVOT - heroLandingBodyDrop(kneel), st.pos.z);
    this.otherRoll[1] = koRoll(this.otherRoll[1], st, dt);
    facing(st.yaw, fig.root.quaternion).multiply(this.qA.setFromAxisAngle(X_AXIS, this.otherRoll[1]));
    fig.setPose(this.otherPose(1, st, this.botAiming, kneel, dt, fig.root.quaternion));
    fig.setHp(st.hp / TUNING.player.hp);
    fig.update(dt, this.camera, false, (name) => this.sound.play(name, falloffDb(fig.root.position.distanceTo(this.camera.position))));
    if (!this.botLines || !this.brain) return;
    // ?debug: pink aim line (grey while it cannot see you), cyan line to where it is going, a state label
    const d = this.brain.debug;
    const eye = this.tmpA.set(st.pos.x, st.pos.y + TUNING.player.eyeHeight, st.pos.z);
    const dir = this.tmpB.set(-Math.sin(st.yaw) * Math.cos(st.pitch), Math.sin(st.pitch), -Math.cos(st.yaw) * Math.cos(st.pitch));
    const aim = this.botLines.aim.geometry.getAttribute("position") as THREE.BufferAttribute;
    aim.setXYZ(0, eye.x, eye.y, eye.z);
    aim.setXYZ(1, eye.x + dir.x * 8, eye.y + dir.y * 8, eye.z + dir.z * 8);
    aim.needsUpdate = true;
    const goal = this.botLines.goal.geometry.getAttribute("position") as THREE.BufferAttribute;
    const g = d.goal ?? st.pos;
    goal.setXYZ(0, st.pos.x, st.pos.y + 0.1, st.pos.z);
    goal.setXYZ(1, g.x, g.y + 0.1, g.z);
    goal.needsUpdate = true;
    (this.botLines.aim.material as THREE.LineBasicMaterial).color.set(d.visible ? "#ff3fa4" : "#888888");
    if (!this.botLines.aim.parent) this.scene.add(this.botLines.aim, this.botLines.goal);
    const head = this.tmpA.set(st.pos.x, st.pos.y + 2.2, st.pos.z).project(this.camera);
    const label = `${d.persona ? `${PERSONA_DATA[d.persona].label} ` : ""}${this.botSkill} · ${d.state}${d.launching ? " · LAUNCH" : ""} · aim ${(d.aimError * 57.3).toFixed(0)}°`;
    this.hud.debugTag(head.z < 1 ? label : null, head.x, head.y);
  }

  private static makeBotLines(): { aim: THREE.Line; goal: THREE.Line } {
    const line = (color: string) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false }));
      l.renderOrder = 20;
      l.frustumCulled = false;
      return l;
    };
    return { aim: line("#ff3fa4"), goal: line("#4dd0e1") };
  }

  // ---- launch camera kick-out ----------------------------------------------------
  private static loadKickSetting(): boolean {
    try {
      return localStorage.getItem(KICK_KEY) !== "off";
    } catch {
      return true; // storage blocked: default on
    }
  }

  private toggleKick(): void {
    this.kickOn = !this.kickOn;
    this.kickT = 99;
    try {
      localStorage.setItem(KICK_KEY, this.kickOn ? "on" : "off");
    } catch {
      // storage blocked: the toggle still works for this session
    }
    this.hud.notice(this.kickOn ? "LAUNCH CAMERA ON" : "LAUNCH CAMERA OFF");
  }

  /** Only big launches (speed in m/s at the YEET) pop the camera out (playtest: every pistol hop was too often). */
  /**
   * hold (s): a forced kick-out held that long (the hero landing). It ignores the C toggle, aiming, the speed and
   * the cooldown (playtest: hero landings should always pop out); only reduce motion stops it.
   */
  private startKick(speed: number, hold?: number, side = KICK.side): void {
    if (shell.settings.access.reduce_motion) return;
    if (hold === undefined && (!this.kickOn || this.aim > KICK.maxAim || speed < KICK.minSpeed || this.time < this.kickReady)) return;
    this.kickHold = hold ?? KICK.hold;
    this.kickSide = side;
    this.kickT = 0;
    this.kickReady = this.time + KICK.cooldown;
    // the tour and ?tumble runs log YEET_MARK_kick mid-swing (stills of the kick-out: ?hold=kick)
    if (this.autoplay || this.debugTumble) {
      this.marks.push([this.sim.time + KICK.out + this.kickHold * 0.5, "kick"]);
      this.marks.sort((a, b) => a[0] - b[0]);
    }
  }

  /** 0..1: how far the kick-out camera is swung out right now. */
  private kickBlend(): number {
    const t = this.kickT;
    const hold = this.kickHold;
    if (t >= KICK.out + hold + KICK.back) return 0;
    if (t < KICK.out) return t / KICK.out;
    if (t < KICK.out + hold) return 1;
    return 1 - (t - KICK.out - hold) / KICK.back;
  }

  private syncDummyViews(): void {
    for (let i = this.views.length; i < this.sim.dummies.length; i++) {
      const [color, name] = SUITS[i % SUITS.length];
      const fig = makeDummy(color);
      const stars = makeStars();
      stars.root.position.y = 1.85 - PIVOT;
      fig.root.add(stars.root);
      fig.setHp(1);
      this.scene.add(fig.root);
      this.views.push({ fig, stars, quat: facing(0), name: `${name} Dummy`, lastWeapon: "pistol" });
    }
  }

  private drawDummies(dt: number): void {
    const axis = this.tmpA;
    const q = new THREE.Quaternion();
    const up = new THREE.Quaternion();
    this.sim.dummies.forEach((d, i) => {
      const v = this.views[i];
      if (this.tutorial) v.fig.setHp(d.hp / TUNING.dummy.hp);
      v.fig.root.position.set(d.pos.x, d.pos.y + PIVOT, d.pos.z);
      const flying = !d.onGround || Math.abs(d.tumble) > 1.5;
      if (flying) {
        // tumble about the axis across the direction of travel: it reads as being knocked head over heels
        axis.set(d.vel.z, 0, -d.vel.x);
        if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
        axis.normalize();
        q.setFromAxisAngle(axis, d.tumble * dt);
        v.quat.premultiply(q);
      } else {
        facing(d.face, up);
        if (d.down > 0) up.multiply(LYING);
        v.quat.slerp(up, 1 - Math.exp(-10 * dt));
      }
      v.fig.root.quaternion.copy(v.quat);
      v.fig.setAlert(d.aiming > 0 ? 1 : 0);
      v.fig.update(dt, this.camera);
      v.stars.update(dt, d.stun > 0 && d.down === 0);
      v.stars.root.quaternion.copy(v.quat).invert(); // stars stay level over the head
      v.fig.root.visible = !(d.down > 0 && d.down < 0.4 && Math.floor(this.time * 20) % 2 === 0); // blink before respawn
    });
  }

  /** Duel: the other player, drawn from the server's snapshots ~100 ms behind, smoothed (src/game/net/remote.ts). */
  private drawOthers(dt: number): void {
    if (this.brain) {
      this.drawBot(dt);
      return;
    }
    if (!this.link) return;
    const link = this.link;
    const now = performance.now();
    this.others.forEach((fig, j) => {
      let v = j === link.slot ? null : link.remote.sample(j, now - INTERP_MS);
      // on your scythe hook they move with you: draw them from your prediction (at the blade's end, no lag),
      // not from the snapshot buffer ~100 ms behind, which left them trailing behind the scythe
      const mine = this.sim.players[link.slot];
      if (v && mine && mine.hook === PLAYER_CODE + j) {
        const st = this.sim.players[j];
        v = { ...v, pos: st.pos, yaw: st.yaw, state: st };
      }
      fig.root.visible = !!v && link.active[j] && !v.state.swallowed;
      if (!v) return;
      const st = v.state;
      fig.root.position.set(v.pos.x, v.pos.y + PIVOT - heroLandingBodyDrop(this.sim.kneelDepth(st)), v.pos.z);
      this.otherRoll[j] = koRoll(this.otherRoll[j], st, dt);
      facing(v.yaw, fig.root.quaternion).multiply(this.qA.setFromAxisAngle(X_AXIS, this.otherRoll[j]));
      const aiming = link.predictor.heldBy(j)?.aiming ?? false;
      fig.setPose(this.otherPose(j, st, aiming, this.sim.kneelDepth(st), dt, fig.root.quaternion));
      if (link.party?.options.mode === "ringout") fig.setDamagePercent(st.damage, st.dead === 0);
      else fig.setHp(st.hp / TUNING.player.hp);
      fig.update(dt, this.camera, false, (name) => this.sound.play(name, falloffDb(fig.root.position.distanceTo(this.camera.position))));
    });
  }

  /**
   * Another player's pose (the bot's or a remote one's): their state, plus what only their events tell, acted
   * out so you can read them. They look where they look (head, body, gun); the gun comes up to the shoulder while they
   * aim or just after a shot; a Reaper's Kick flip turns the whole figure once (backflip, front-flip, or a cartwheel
   * toward the side they moved) with the knees tucked; a gunblade slash sweeps the blade across. Turns `q` (the
   * figure's facing) by the flip.
   */
  private otherPose(j: number, st: PlayerState, aiming: boolean, kneel: number, dt: number, q: THREE.Quaternion): PoseInput {
    const a = this.otherAnim[j];
    const base = inputFromPlayer(st, this.sim.time, 0, kneel / TUNING.reaper.heroLanding.kneel);
    if (!a) return base;
    a.flipT += dt;
    a.slashT += dt;
    const shotAgo = this.sim.time - st.lastShotAt;
    const aim = aiming || (shotAgo >= 0 && shotAgo < 0.8) ? 1 : 0.35; // ready, gun following the look
    const flipK = a.flipT / TUNING.reaper.flipTime;
    let flip = 0;
    if (flipK >= 0 && flipK < 1 && !shell.settings.access.reduce_motion) {
      flip = flipK;
      const turn = Math.PI * 2 * (flipK * flipK * (3 - 2 * flipK));
      const [p, r] = FLIP_AXIS[a.kind];
      // the figure faces its +Z: a backflip turns the head back (-X turn), a front-flip forward; a cartwheel turns
      // about the facing, the head toward the side moved (+Z turn sends the head to -X, the figure's right)
      if (p !== 0) q.multiply(this.qA.setFromAxisAngle(X_AXIS, -p * turn));
      if (r !== 0) q.multiply(this.qA.setFromAxisAngle(Z_AXIS, r * turn * a.side));
    }
    const slash = a.slashT >= 0 && a.slashT < SLASH_ANIM ? a.slashT / SLASH_ANIM : 0;
    return { ...base, aim, flip, slash };
  }

  private shieldBashFeedback(e: Extract<YeetEvent, { type: "shieldBash" }>): void {
    this.sound.play(e.hits ? "bonk" : "swish");
    if (e.charged) { this.hud.pop("BASHED!", true); this.sound.rex("bashed"); }
  }

  /** Duel: the server's events. Your own moves already played from prediction; the hits and knockouts are the
   * server's call, and the other player's moves are heard and seen from here. */
  private onServerEvent(e: TaggedEvent): void {
    const me = this.link?.slot ?? 0;
    if (e.type === "shieldBash" && e.p === me) {
      this.shieldBashFeedback(e);
      return;
    }
    if (e.p !== me && this.onWorldEvent(e)) return;
    if (e.type === "pvpHit") {
      if (e.blocked) { // only a real block: the Sakura finisher's 0-damage knock is not one (2026-12-17 playtest)
        if (e.target === me) this.hud.pop("SHIELD BLOCK");
        const away = this.sim.players[e.target]?.pos;
        if (away) this.sound.play("shield_block", e.target === me ? 0 : falloffDb(Math.hypot(away.x - this.camera.position.x, away.y - this.camera.position.y, away.z - this.camera.position.z)));
        return;
      }
      if (e.target === me) {
        this.hud.hurtFlash(this.bearingFrom(this.sim.players[e.by]?.pos));
        this.sound.play("ouch");
        this.shake.addTrauma(0.35);
      } else if (e.by === me) {
        if (e.headshot) { this.hud.pop("HEADSHOT", true); this.sound.rex("headshot"); }
        this.hud.hitMarker();
        this.sound.play("thwack");
      }
      return;
    }
    if (e.type === "pvpDown") {
      // the whole lobby's knockouts show, each with the move that did it (playtest 2026-11-29)
      const verb = killVerb(e.how);
      const tier = this.streaks.down(e.by, e.target, (this.sim.players[e.by]?.dead ?? 0) > 0);
      if (e.target === me) {
        this.killer = this.playerName(e.by);
        if (!this.link && e.by >= 0) this.killView = { slot: e.by, name: this.killer, at: e.time, how: e.how,
          camera: e.how === "bonk" ? "victim" : e.environment ? "environment" : "fight", environment: e.environment };
        this.killerOp = this.link?.profiles[e.by]?.operator;
        this.hud.feedLine(`GOT ${verb} BY`, this.killer);
        this.sound.play("ko");
        this.sound.play("crowd_aww");
      } else if (e.by === me) {
        this.barks.ko(me);
        this.hud.feedLine(verb, this.playerName(e.target));
        // the authoritative YEETREAP (the predicted hook can miss online): its own stamp
        this.hud.pop(e.how === "yeetreap" ? "YEETREAP!" : "KNOCKOUT!", true);
        // bots and players: the announcer only knew dummy knockouts (playtest 2026-11-30); YEETREAP has its own line
        const ownLine = e.how === "yeetreap" || e.how === "shark";
        if (tier) {
          this.hud.pop(tier.stamp, false, true);
          // the streak line replaces "Knockout!" (and outranks a move's own line)
          if (!this.announce(tier.line)) this.announce("knockout"); // a line with no audio
        } else if (!ownLine && !(e.how === "blast" && this.announceStamp("kaboom"))) {
          this.announce("knockout");
        }
        this.sound.play("ko");
        this.sound.play("crowd_cheer");
      } else {
        this.hud.feedKill(this.playerName(e.by), verb, this.playerName(e.target));
      }
      return;
    }
    if (e.p === undefined || e.p === me) return; // your own moves were predicted (and already played)
    // their figure acts out their flips and slashes
    // (online their figure is drawn INTERP_MS behind the snapshot that carried the event: start the move that late)
    const anim = this.otherAnim[e.p];
    const start = this.link ? -INTERP_MS / 1000 : 0;
    if (anim && e.type === "flip") {
      anim.flipT = start;
      anim.kind = e.kind;
      anim.side = e.side || 1;
    }
    if (anim && (e.type === "slash" || e.type === "ultraslash" || e.type === "shieldBash" && !e.followup)) anim.slashT = start;
    switch (e.type) {
      case "fire": {
        // their shot is quieter the farther away it is (playtest 2026-11-30: "always loud, even far away")
        const shooter = this.others[e.p]?.root.position;
        const db = shooter ? falloffDb(shooter.distanceTo(this.camera.position)) : 0;
        this.sound.play(e.weapon === "rocket" ? "rocket_backblast" : FIRE_SOUND[e.weapon], db);
        this.others[e.p]?.fire(e.weapon);
        this.sound.play("fizz", db - (e.weapon === "pistol" || e.weapon === "shotgun" ? 8 : 0));
        for (const t of e.tracers) {
          const muzzle = e.weapon === "copter" ? this.others[e.p]?.muzzleWorld(e.weapon, this.tmpA) : null;
          this.fx.tracer(muzzle ?? this.tmpA.set(t.from.x, t.from.y - 0.2, t.from.z), this.tmpB.set(t.to.x, t.to.y, t.to.z), t.hit);
          this.fx.puff(this.tmpB);
        }
        break;
      }
      case "slash":
      case "ultraslash":
        if (this.others[e.p]) this.slashTrail(false, this.others[e.p].root);
        this.sound.play(e.hits > 0 ? "shing" : "swish", this.otherDb(e.p));
        break;
      case "shieldBash":
        this.sound.play(e.hits ? "bonk" : "swish", this.otherDb(e.p));
        break;
      case "axeCanisterCue": {
        const actor = this.others[e.p];
        if (actor) this.sound.play(e.sound, falloffDb(actor.root.position.distanceTo(this.camera.position)));
        break;
      }
      case "grenadeSlash":
        this.others[e.p]?.fireAlternate("axe");
        this.sound.play("swish", this.otherDb(e.p));
        break;
      case "yeetreap":
        this.sound.play("kaboom", this.otherDb(e.p)); // their YEETREAP: the feed names it; the stamps are yours
        break;
      case "bonk":
        this.sound.play("bonk", this.otherDb(e.p));
        break;
      case "yeet":
        this.sound.yeet(e.speed, this.otherDb(e.p));
        break;
      case "yeetSlam": {
        const p = this.sim.players[e.p];
        if (!p) break;
        const at = this.tmpA.set(p.pos.x, p.pos.y, p.pos.z);
        this.fx.slam(at);
        const distance = at.distanceTo(this.camera.position);
        this.sound.play("thud", falloffDb(distance));
        this.shake.addTrauma(Math.max(0, .55 - distance / 28));
        break;
      }
      case "crash":
        this.sound.play("kaboom", falloffDb(this.tmpA.set(e.at.x, e.at.y, e.at.z).distanceTo(this.camera.position)));
        this.fx.puff(this.tmpA.set(e.at.x, e.at.y + 0.3, e.at.z), true);
        break;
      default:
        break;
    }
  }

  /** How much quieter another player's sound is from here. Every sound they make goes through a falloff:
   *  unscaled, a bot's yeet across the map was as loud as your own (playtest 2026-12-15). */
  private otherDb(slot: number): number {
    const at = this.others[slot]?.root.position;
    return at ? falloffDb(at.distanceTo(this.camera.position)) : 0;
  }

  /** The dummies' balls: a pool of meshes, one per live ball. */
  private drawBalls(): void {
    const balls = this.sim.balls;
    while (this.balls.length < balls.length) {
      const m = new THREE.Mesh(this.ballGeo, this.ballMat);
      m.castShadow = true;
      this.scene.add(m);
      this.balls.push(m);
    }
    this.balls.forEach((m, i) => {
      m.visible = i < balls.length;
      if (m.visible) m.position.set(balls[i].pos.x, balls[i].pos.y, balls[i].pos.z);
    });
  }
}
