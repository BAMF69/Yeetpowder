// ---------------------------------------------------------------------------
// viewmodel.ts
// Purpose : What you see of yourself in first person: the operative's navy sleeves and black tactical gloves holding
//           the current gun (low-poly models from gunModels.ts), legs that only show when you are thrown, and the
//           recoil poses that sell each gun's kick:
//             Pea Pistol  -> the wrist snaps, then the gun hand whips up and back over your head, swings back
//             Boomstick   -> both arms and both legs fling forward into view as you are thrown backward
//             Spin Doctor -> a hard arm kick;  Gatling Copter -> a constant judder while firing
//           Right-click aim brings the gun to the centre (the Spin Doctor hides it behind its scope); aimed shots
//           are braced, so their poses are smaller (wrist kick only for the pistol, a half fling for the Boomstick).
// Usage   : const vm = new Viewmodel(); camera.add(vm.root); vm.show("shotgun"); vm.fired("shotgun", trauma);
//           vm.update(dt, copterFiring); vm.muzzleWorld(out) is where tracers start.
// Notes   : Everything is in camera space (root sits at the eye). The right arm is one pivot at the shoulder that
//           carries sleeve, glove and gun, so rotating it swings the whole arm. The left arm points at the gun's
//           foregrip every frame (Object3D.lookAt), so it follows any pose. Tracers start at the gun's REST muzzle,
//           not the animated one, so a shot fired while the hand is behind your head still comes from the front.
//           Presentation numbers only: gameplay recoil lives in src/core/yeet/tuning.ts.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// Updated : 2026-11-21 with Claude (Opus 5.5, claude-opus-5-5): arms, legs and per-gun recoil poses (playtest)
//           2026-11-22 with Claude (Opus 5.5, claude-opus-5-5): art pass 2 (navy sleeves, gloves, gun models)
//           2026-11-28 with Claude (Opus 5.5, claude-opus-5-5): setOperator: the chosen operator's own arms and legs
//           (firstPersonSkin.ts) over the code-built ones, which still carry the poses
// ---------------------------------------------------------------------------
import { SAKURA_CUTS, SAKURA_TIMING } from "../../core/yeet/sakuraCombo";
import * as THREE from "three";
import { firearmId, TUNING, type WeaponId } from "../../core/yeet/tuning";

const TUNING_ORDER = TUNING.weaponOrder;
import { buildGlove } from "./glove";
import type { GripAdjustment, HandAdjustment } from "./gripEditor";
import { seatFist, sakuraView } from "./sakuraView";
import { buildWeapon, hasWeaponArt, type WeaponAnimation, type WeaponAnimationState } from "./gunModels";
import { reloadPose } from "./reloadPose";
import { magazineReloadPresentation, pistolReloadPalmUp } from "./magazineAnimation";
import { shotgunHipReach, shotgunReloadPalmDown } from "./sandboxWeaponAnimation";
import { MaterialBank } from "./materials";
import { buildMuzzleFlash } from "./muzzleFlash";
import { buildHealthPack, healthPackGrip } from "./healthPack";
import { healPose } from "./healPose";
import { FirstPersonSkin } from "./firstPersonSkin";
import { FLAT_HANDS, hasHdOperator, loadOperatorArt, operatorArtEnabled, operatorHdAllowed } from "./operatorArt";
import { baseOf, type OperatorId } from "../../net/profile";

// ---- Tunables (presentation) --------------------------------------------------
/** Sleeve radius at the wrist and at the shoulder (a tapered six-sided tube: the GDD's faceted N64 look). */
const SLEEVE = { wrist: 0.032, shoulder: 0.046, sides: 6 };
/**
 * How each gun is held (the grip, foregrip and muzzle come from its model, gunModels.ts): the gun hand's offset
 * from HAND_R and the gun's tilt about the grip (sizes come from the models). The Gatling is held low by its rear
 * D-handle with the left hand on the carry handle (playtest); the scythe is tilted up and right so its crescent
 * stays clear of the crosshair. `aim` replaces the usual aimed pose (barrel under the crosshair): the Gatling slides
 * to the middle but stays at hip height and straightens, so it never covers what you shoot at (playtest).
 */
interface Hold {
  hand: THREE.Vector3;
  tilt: THREE.Euler;
  aim?: { hand: THREE.Vector3; tilt: THREE.Euler };
}
const HOLD: Partial<Record<WeaponId, Hold>> = {
  copter: {
    hand: new THREE.Vector3(0.1, -0.2, 0.12),
    tilt: new THREE.Euler(0.1, 0.18, 0),
    aim: { hand: new THREE.Vector3(0, -0.43, -0.3), tilt: new THREE.Euler(0.08, 0, 0) },
  },
  reaper: { hand: new THREE.Vector3(0.02, -0.05, 0.06), tilt: new THREE.Euler(0.12, -0.22, 0) },
  // Kaboomerax (playtests 2026-11-24): from the hip the knobbed butt points down at your feet, the blade forward and
  // the block up by your hand; aimed it is up above your right shoulder, butt forward, blade on top
  axe: {
    hand: new THREE.Vector3(-0.04, 0.1, -0.14), // held up high, a little in and out from the eye (playtest: "should be up higher")
    tilt: new THREE.Euler(-Math.PI / 2 + 0.12, -0.18, 0.12),
    aim: { hand: new THREE.Vector3(0.24, -0.04, -0.14), tilt: new THREE.Euler(-0.04, 0.03, 0) },
  },
};
/** Glove size: chunky, but small enough that the Pea Pistol still shows in the fist. */
const GLOVE_SCALE = 0.85;
const SOLE = "#2b2d32";
/** The right glove's turn in the hand (rad): fingers forward, the cuff angled back toward the sleeve. */
/** A Sakura cut in view: hand metres per reach, and how much of the blade's turn the arm (from the shoulder) and the
 *  wrist each take. Mostly arm: turning the wrist alone swung the blade out of frame. */
/** The way the Sakura arm reaches in view space: in from the bottom of the screen, so the elbow never crosses the view. */
const SAKURA_FOREARM = new THREE.Vector3(-0.2, 0.3, -0.93).normalize();
const GLOVE_R_TILT = new THREE.Euler(0.45, Math.PI - 0.25, 0);
const COPTER_REAR_GRIP = new THREE.Vector3(0.016, 0.012, 0.048);
const COPTER_THUMB_UP = new THREE.Euler(0, Math.PI, -Math.PI / 2, "ZYX");
const SHOULDER_R = new THREE.Vector3(0.32, -0.42, 0.12);
const SHOULDER_L = new THREE.Vector3(-0.26, -0.48, 0.02);
const HAND_R = new THREE.Vector3(0.2, -0.21, -0.38); // rest position of the gun hand
const HIPS_REST = new THREE.Vector3(0, -1.05, 0.15);
const HIPS_FLUNG = new THREE.Vector3(0, -0.55, -0.1); // the body folds as you fly: legs come up into view
const LEFT_FLUNG = new THREE.Vector3(-0.3, -0.05, -0.5);
const LEFT_PISTOL_RELOAD_REST = new THREE.Vector3(-0.31, -0.62, -0.30);
const LEFT_SHOTGUN_HIP = new THREE.Vector3(-0.41, -0.79, -0.38);
const ARM_FLUNG_SHIFT = new THREE.Vector3(-0.08, 0.16, -0.2); // the gun arm reaches forward into view
const GRENADE_PRIME = { hand: new THREE.Vector3(-0.08, 0.13, -0.09), turn: -0.24 };

/** Pea Pistol blowback (playtest 2: slow enough to see): the wrist snaps first, then the arm whips over the head. */
const BLOW = { angle: 1.95, twist: -0.5, rise: 0.36, hold: 0.12, back: 4, aimedAngle: 0.35 };
/** First half of the blowback: the hand jerks this far up across the screen (m) before flipping over the head. */
const BLOW_UP = 0.32;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** The wrist snap that throws the barrel up. Aimed shots keep most of it (playtest: the aimed pistol felt dead). */
const FLIP = { angle: 1.0, rise: 0.05, hold: 0.06, back: 7, aimed: 0.75 };
/** Boomstick fling: arms up, legs swing forward into view. Aimed: half as much. */
const FLING = { arm: 0.22, leg: 2.0, rise: 0.09, hold: 0.32, back: 3.2, wiggle: 0.22, aimed: 0.5 };
/** Where the gun hand goes when aiming: centred, a little below the eye (the barrel lines up with the crosshair). */
const AIM_Z = -0.42;
const AIM_BELOW = 0.1;
/** Above this much aim the Spin Doctor's scope covers the view and the gun hides. */
export const SCOPE_AT = 0.85;
/** Gunblade slash swing: seconds of the cut, how far the arm sweeps (rad), and how far the blade tilts flat. */
const SWING = { time: 0.2, back: 0.14, reaper: 1.5, sakura: 1.1, axe: 1.7, tilt: 1.0 };
/** A grenade throw (playtest: "should look like a throw"): s winding the arm up overhead, swinging it through, and
 *  settling back; the arm's turn at the top of the wind-up and at the end of the swing (rad, + raises it). */
const THROW = { wind: 0.12, swing: 0.1, settle: 0.28, up: 1.3, through: -0.6 };
/** Kaboomerax with F held: raised this much (m) and turned 20 degrees clockwise as you see it. */
const RAISE = { up: 0.14, roll: -(20 * Math.PI) / 180 };
/** Reverse grip keeps the hilt in frame while the blade points behind the player. */
const STANCE = { rise: 0.1, reach: 0.12, armPitch: 0.12 };
/** Reaper's Kick hooking: the gunblade rolls this far counter-clockwise (as you look down it), blade to the left. */
const HOOK_ROLL = Math.PI / 2;

interface GunModel {
  group: THREE.Group;
  /** In gun space (unscaled): where the right hand holds it, the left hand (or null), and the barrel's end. */
  grip: THREE.Vector3;
  fore: THREE.Vector3 | null;
  muzzle: THREE.Vector3;
  /** At the hand: carries the gun's tilt (HOLD), eased toward the aimed tilt while aiming. */
  pivot: THREE.Group;
  /** Model units to metres (from the model). */
  scale: number;
  spinner?: THREE.Object3D;
  animation?: WeaponAnimation;
  viewportY?: number;
}

/** 0 -> 1 (ease-out, or smoothstep when smooth), hold, then ease back to 0: a recoil pose over time t (s). */
function envelope(t: number, rise: number, hold: number, back: number, smooth = false): number {
  if (t < 0) return 0;
  if (t < rise) {
    const k = t / rise;
    return smooth ? k * k * (3 - 2 * k) : 1 - (1 - k) * (1 - k);
  }
  if (t < rise + hold) return 1;
  return Math.exp(-(t - rise - hold) * back);
}

export class Viewmodel {
  readonly root = new THREE.Group();
  private readonly guns = new Map<WeaponId, GunModel>();
  private current: WeaponId = "pistol";
  private readonly shieldRoot = new THREE.Group();
  private treating = false;
  private treatP = 0;
  private medkit = new THREE.Group();
  private readonly armR = new THREE.Group(); // pivot at the right shoulder
  private readonly mount = new THREE.Group(); // at the right hand: the gun hangs here
  private readonly sleeveR: THREE.Mesh;
  private readonly gloveR: THREE.Group;
  private readonly pistolGlove: THREE.Group;
  private equipment: THREE.Object3D | null = null;
  private readonly hand = new THREE.Vector3(); // the right hand, relative to the shoulder pivot
  private readonly dir = new THREE.Vector3();
  private readonly armL = new THREE.Group(); // at the left shoulder, aimed at the foregrip
  private readonly sleeveL: THREE.Mesh;
  private readonly gloveL: THREE.Group;
  /** Shared materials and the geometry they are built on (materials.ts). */
  private readonly bank = new MaterialBank();
  private readonly hips = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly flash: THREE.Group;
  private readonly flashMats: THREE.Material[];
  private readonly updateFlash: (age: number) => void;
  private kickAmt = 0;
  private flashT = 0;
  private blowT = 99;
  private flingT = 99;
  private blowAmp = BLOW.angle;
  private flingAmp = 1;
  private flipAmp = 1;
  private aim = 0;
  /** Reload progress 0..1 (0 = not reloading): the gun dips and tilts. */
  private reloadP = 0;
  private swingT = 99;
  /** Six-Shot Sakura's keyframed cut (core/yeet/sakuraCombo.ts): which, s since it began, s it takes. */
  private cut = { n: 0, since: 99, swing: SAKURA_TIMING.swing };
  private swingDir = 1;
  private swingAmp = SWING.sakura;
  /** Hold-move poses, eased 0..1: the Sakura's reversed blade (dash stance) and the scythe pulled in (hook). */
  private stancePose = 0;
  private hookPose = 0;
  private holdKind: "none" | "stance" | "hook" | "raise" = "none";
  /** 0..1: the Kaboomerax raised with F held. */
  private raisePose = 0;
  /** s since a grenade throw (99 = none). */
  private throwT = 99;
  /** True while the Spin Doctor's scope covers the view (the HUD draws the scope). */
  scoped = false;
  private spin = 0;
  private time = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly qRest = new THREE.Quaternion();
  private readonly qAim = new THREE.Quaternion();
  private editorGrip: GripAdjustment | null = null;
  private previewGrip = false;
  private previewShieldPistol = false;
  private readonly editorRotation = new THREE.Quaternion();
  private readonly editorEuler = new THREE.Euler();
  private readonly editorWrist = new THREE.Vector3();
  /** The operator whose arms and legs show (setOperator), the one whose art was last asked for, and its skin. */
  private operator: OperatorId | null = null;
  private requestedKey: string | null = null;
  private skin: FirstPersonSkin | null = null;
  private disposed = false;

  constructor() {
    const suit = this.bank.paint("navy");

    // right arm: a pivot at the shoulder (it swings the whole arm); inside it the hand moves (aim, the pistol's
    // jerk) and the sleeve is re-stretched from the shoulder to the hand every frame, so the shoulder never moves.
    // The glove rides in the mount with the gun, so wrist flicks and slashes turn the fist with the grip.
    this.armR.position.copy(SHOULDER_R);
    this.root.add(this.armR);
    this.sleeveR = this.limb(suit);
    this.armR.add(this.sleeveR);
    this.armR.add(this.mount);
    this.gloveR = this.glove(1);
    this.gloveR.rotation.copy(GLOVE_R_TILT);
    this.mount.add(this.gloveR);
    this.pistolGlove = this.glove(1, true);
    this.pistolGlove.rotation.copy(GLOVE_R_TILT);
    this.pistolGlove.scale.y *= 1.25;
    this.mount.add(this.pistolGlove);
    this.placeHand(HAND_R.clone().sub(SHOULDER_R));

    // left arm: a unit sleeve stretched to reach the foregrip; the glove turns with the forearm each frame
    this.armL.position.copy(SHOULDER_L);
    this.root.add(this.armL);
    this.sleeveL = this.limb(suit);
    this.armL.add(this.sleeveL);
    this.gloveL = this.glove(-1);
    this.root.add(this.gloveL);

    // legs: hidden below the view until a Boomstick shot throws them forward
    this.hips.position.copy(HIPS_REST);
    this.root.add(this.hips);
    for (const x of [-0.14, 0.14]) {
      const leg = new THREE.Group();
      leg.position.x = x;
      const thigh = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.068, 0.085, 0.76, 6)), suit);
      thigh.position.y = -0.38;
      const boot = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.15, 0.13, 0.27)), this.bank.paint("leather"));
      boot.position.set(0, -0.8, -0.05);
      const sole = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.16, 0.035, 0.29)), this.bank.plain(SOLE));
      sole.position.set(0, -0.875, -0.05);
      leg.add(thigh, boot, sole);
      this.hips.add(leg);
      this.legs.push(leg);
    }
    this.hips.visible = false;

    // the guns: low-poly models (gunModels.ts) held by the hand at their grip
    for (const id of TUNING_ORDER) this.addGun(id);
    this.rebuildHealthPack();

    // Animated pink flash at the barrel, over the first-person gun (muzzleFlash.ts).
    const flash = buildMuzzleFlash(this.bank, { overlay: true });
    this.flash = flash.group;
    this.flashMats = flash.materials;
    this.updateFlash = flash.update;
    this.mount.add(this.flash);
    this.show("pistol");
  }

  show(id: WeaponId): void {
    if (this.current !== id) this.guns.get(firearmId(this.current))?.animation?.reset();
    if (this.current === "copter" && id !== "copter") {
      this.gloveR.position.set(0, 0, 0);
      this.gloveR.rotation.copy(GLOVE_R_TILT);
      this.pistolGlove.position.set(0, 0, 0);
      this.pistolGlove.rotation.copy(GLOVE_R_TILT);
    }
    this.guns.get(this.current)!.group.visible = false;
    this.guns.get("pistol")!.group.visible = false;
    this.current = id;
    this.pistolGlove.visible = !this.equipment && id === "pistol" && hasWeaponArt(id);
    this.gloveR.visible = !this.pistolGlove.visible;
    const g = this.guns.get(id)!;
    g.group.visible = !this.equipment;
    this.kickAmt = -0.4; // a little dip as the new gun comes up
    this.blowT = this.flingT = 99;
  }
  get weapon(): WeaponId { return this.current; }
  get hasAnimatedRocket(): boolean { return Boolean(this.guns.get("rocket")?.animation); }
  usesTimedReloadSound(weapon: WeaponId): boolean {
    return (weapon === "rocket" || weapon === "shotgun") && Boolean(this.guns.get(weapon)?.animation);
  }
  private weaponAnimationState: WeaponAnimationState = {};
  setWeaponAnimationState(state: WeaponAnimationState): void {
    this.weaponAnimationState = state;
  }
  firedAlternate(): void { this.guns.get(this.current)?.animation?.fireAlternate?.(); }
  /** Using a health pack; `progress` 0..1 through the treatment drives its motion (healPose). */
  setTreatment(on: boolean, progress = 0): void { this.treating = on; this.treatP = on ? progress : 0; }
  rebuildHealthPack(): void {
    this.medkit.removeFromParent(); this.medkit = buildHealthPack(this.bank);
    this.medkit.position.set(0, -0.24, -0.55); this.medkit.visible = false; this.root.add(this.medkit);
  }

  setEquipment(model: THREE.Object3D | null): void {
    this.equipment?.removeFromParent();
    this.equipment = model;
    if (model) this.mount.add(model);
    this.show(this.current);
  }

  /** A shot of weapon: the general kick plus that gun's pose (smaller when aimed). trauma ~0..1. */
  fired(weapon: WeaponId, trauma: number, aimed = false): void {
    if (weapon === firearmId(this.current)) this.guns.get(weapon)?.animation?.fire();
    if (weapon === "grenade") {
      this.throwT = 0; // a throw: no kick, no muzzle flash
      return;
    }
    this.kickAmt = Math.min(1.2, this.kickAmt + (trauma * 1.6 + 0.15) * (aimed ? 0.5 : 1));
    this.flashT = 0.05;
    this.flash.rotation.z = Math.random() * Math.PI; // purely cosmetic randomness: not part of the sim
    if (weapon === "pistol") {
      this.blowT = 0;
      this.blowAmp = aimed ? BLOW.aimedAngle : BLOW.angle;
      this.flipAmp = aimed ? FLIP.aimed : 1;
    }
    if (weapon === "shotgun" || weapon === "rocket" || weapon === "axe") {
      this.flingT = 0;
      this.flingAmp = aimed ? FLING.aimed : 1;
    }
  }

  /** The grenade has left the hand and the next is not up yet: the hand shows empty (grenades only). */
  setEmpty(on: boolean): void {
    const g = this.guns.get(this.current);
    if (g) g.group.visible = !this.equipment && !(on && this.current === "grenade" && this.throwT > THROW.wind);
  }

  /** The arm's extra turn for a grenade throw this frame: up overhead, through, back. */
  private throwTurn(dt: number): number {
    this.throwT += dt;
    const t = this.throwT;
    const { wind, swing, settle, up, through } = THROW;
    if (t < wind) return up * (t / wind);
    if (t < wind + swing) return up + (through - up) * ((t - wind) / swing);
    if (t < wind + swing + settle) return through * (1 - (t - wind - swing) / settle);
    return 0;
  }

  /** Debug (?flash): keeps the muzzle flash showing, for stills. */
  holdFlash(): void {
    this.flashT = Math.max(this.flashT, 0.05);
  }

  /** A gunblade slash: the arm sweeps across (Sakura cuts alternate direction through a combo). */
  /** Poses the Sakura `since` s into cut n (the lab scrubs with this; slashed() starts one). */
  holdCut(n: number, since: number, swing = SAKURA_TIMING.swing): void {
    this.cut = { n, since, swing };
    this.swingT = 99;
  }

  slashed(weapon: WeaponId, combo: number, swing = SAKURA_TIMING.swing): void {
    if (weapon === "sakura" && combo > 0) { this.holdCut((combo - 1) % SAKURA_CUTS + 1, 0, swing); return; }
    this.swingT = 0;
    if (weapon === "shield") { this.swingAmp = 0; return; }
    this.swingAmp = weapon === "reaper" ? SWING.reaper : weapon === "axe" ? SWING.axe : SWING.sakura;
    this.swingDir = 1;
  }

  /** The hold move's pose: "stance" (blade held backwards), "hook" (scythe wrapped round an enemy) or "none". */
  setHold(kind: "none" | "stance" | "hook" | "raise"): void {
    this.holdKind = kind;
  }

  /** A bigger, slower sweep (the ULTRASLASH). */
  ultra(): void {
    this.swingT = 0;
    this.swingAmp = SWING.reaper * 1.3;
    this.swingDir = 1;
  }

  /** Reload progress 0..1 (0 when not reloading). */
  setReload(p: number): void {
    this.reloadP = Math.max(0, Math.min(1, p));
  }

  /** How far the gun is raised to the sights, 0 (hip) .. 1 (aimed). */
  setAim(a: number): void {
    this.aim = Math.max(0, Math.min(1, a));
  }

  /**
   * The current gun's model and the gloves holding it (the left one only when it is on the gun): for copying grips
   * between views (gripTransfer.ts). Positions and turns are read after update().
   */
  editorHandFrames(): { model: THREE.Object3D; right: THREE.Object3D; left: THREE.Object3D | null } | null {
    const g = this.guns.get(this.current);
    if (!g || this.current === "shield") return null;
    return { model: g.group, right: this.pistolGlove.visible ? this.pistolGlove : this.gloveR, left: this.gloveL.visible ? this.gloveL : null };
  }

  private readonly editorLeftBase = new THREE.Vector3();

  /** Convert the displayed hand pose when changing its attachment frame. */
  captureGripHand(side: "right" | "left", pinned: boolean): HandAdjustment | undefined {
    const glove = side === "left" ? this.gloveL : this.pistolGlove.visible ? this.pistolGlove : this.gloveR;
    if (!glove.visible) return undefined;
    const pivot = this.gripGunPivot(side);
    const position = pinned ? pivot.worldToLocal(glove.getWorldPosition(new THREE.Vector3())) : glove.position.clone();
    if (!pinned && side === "left") position.sub(this.editorLeftBase);
    const reference = pinned ? pivot.getWorldQuaternion(new THREE.Quaternion())
      : side === "left" ? this.armL.quaternion.clone() : new THREE.Quaternion().setFromEuler(GLOVE_R_TILT);
    const turn = reference.invert().multiply(pinned ? glove.getWorldQuaternion(new THREE.Quaternion()) : glove.quaternion);
    const { x, y, z } = new THREE.Euler().setFromQuaternion(turn);
    const degrees = THREE.MathUtils.radToDeg;
    return { position: position.toArray(), rotation: [degrees(x), degrees(y), degrees(z)], ...(pinned ? { pinned: true } : {}) };
  }

  private gripGunPivot(side: "right" | "left"): THREE.Object3D {
    const shield = this.current === "shield" && (side === "left" || (this.aim > 0.55 && !this.previewShieldPistol));
    return this.guns.get(shield ? "shield" : firearmId(this.current))!.pivot;
  }

  private placePinnedGlove(glove: THREE.Object3D, side: "right" | "left", adjustment: HandAdjustment): void {
    const pivot = this.gripGunPivot(side);
    glove.position.copy(glove.parent!.worldToLocal(pivot.localToWorld(this.editorWrist.fromArray(adjustment.position))));
    glove.parent!.getWorldQuaternion(glove.quaternion).invert().multiply(pivot.getWorldQuaternion(this.editorRotation));
    this.applyEditorRotation(glove, adjustment);
  }

  /** A grip editor's fit for the current gun; null goes back to the game's own hold (the Animation Lab toggles it). */
  setEditorGrip(grip: GripAdjustment | null, preview = true, showShieldPistol = false): void {
    this.editorGrip = grip;
    this.previewGrip = grip !== null && preview;
    this.previewShieldPistol = this.previewGrip && showShieldPistol;
  }

  /**
   * Wear this operator's arms and legs (its model, loaded once and shared with the third-person body). The colour
   * operators wear the default model tinted, as in third person. Without art (?noart) the code arms stay.
   */
  setOperator(id: OperatorId): void {
    this.operator = id;
    this.requestSkin();
  }

  private requestSkin(): void {
    const id = this.operator;
    // first person is always close: HD whenever the operator detail setting allows it (core/operatorDetail.ts)
    const hd = operatorHdAllowed() && hasHdOperator(id ?? "navy");
    const key = id && `${id}:${hd ? "hd" : "low"}`;
    if (!id || this.requestedKey === key || !operatorArtEnabled()) return;
    this.requestedKey = key;
    // a failed HD load (null) falls back to the low-res model rather than the code arms
    void loadOperatorArt(id, hd).then((source) => source ?? (hd ? loadOperatorArt(id) : null)).then((source) => {
      if (this.disposed || this.operator !== id || this.requestedKey !== key) return;
      const skin = source ? new FirstPersonSkin(source, id, FLAT_HANDS.has(baseOf(id))) : null;
      this.useSkin(skin?.ok ? skin : null);
      if (skin && !skin.ok) skin.dispose();
    });
  }

  private useSkin(skin: FirstPersonSkin | null): void {
    this.skin?.dispose();
    this.skin = skin;
    if (skin) this.root.add(skin.root);
    // the code meshes hide, their groups stay: they still carry the poses the skin follows
    const show = !skin;
    this.sleeveR.visible = this.sleeveL.visible = show;
    for (const glove of [this.gloveR, this.pistolGlove, this.gloveL]) for (const m of glove.children) m.visible = show;
    for (const leg of this.legs) for (const m of leg.children) m.visible = show;
  }

  resetEditorMotion(): void {
    this.kickAmt = this.flashT = 0;
    this.blowT = this.flingT = this.throwT = this.swingT = this.cut.since = 99;
  }

  private applyEditorRotation(object: THREE.Object3D, adjustment: HandAdjustment | undefined): void {
    if (!adjustment) return;
    const [x, y, z] = adjustment.rotation;
    const radians = Math.PI / 180;
    this.editorEuler.set(x * radians, y * radians, z * radians);
    object.quaternion.multiply(this.editorRotation.setFromEuler(this.editorEuler));
  }

  /** The gun hand's aimed position for the current gun (centred so the barrel sits under the crosshair). */
  private aimHand(out: THREE.Vector3): THREE.Vector3 {
    const g = this.guns.get(this.current === "shield" ? "pistol" : this.current)!;
    const own = HOLD[this.current]?.aim;
    if (own) return out.copy(own.hand);
    return out.set(0, -(g.muzzle.y - g.grip.y) * g.scale - AIM_BELOW, AIM_Z);
  }

  /** Where tracers start in world space. Live effects can follow the rendered pose instead of the rest pose. */
  muzzleWorld(out: THREE.Vector3, live = false): THREE.Vector3 {
    const g = this.guns.get(this.current === "shield" ? "pistol" : this.current)!;
    if (live) return g.group.localToWorld(out.copy(g.muzzle));
    const hand = this.aimHand(new THREE.Vector3()).lerp(this.restHand(this.tmp2), 1 - this.aim);
    out.copy(g.muzzle).sub(g.grip).multiplyScalar(g.scale).applyQuaternion(g.pivot.quaternion).add(hand);
    return this.root.localToWorld(out);
  }
  alternateMuzzleWorld(out: THREE.Vector3): THREE.Vector3 | null {
    return this.guns.get(this.current)?.group.getObjectByName("axe_grenade_muzzle")?.getWorldPosition(out) ?? null;
  }

  private fuseFlick = 1;
  primeGrenade(): void { this.fuseFlick = 0; }
  update(dt: number, copterFiring: boolean, playCue?: (name: string) => void, holdSlash = false): void {
    this.fuseFlick += dt;
    this.time += dt;
    this.blowT += dt;
    this.flingT += dt;
    this.kickAmt *= Math.exp(-10 * dt);
    const k = this.kickAmt;
    const g = this.guns.get(firearmId(this.current))!;
    const animation = g.animation;
    const rocket = this.current === "rocket" && animation;
    const progress = animation && (this.equipment || this.treating) ? 0 : this.reloadP;
    const alternate = this.current === "axe" && !this.equipment && !this.treating ? (this.weaponAnimationState.alternateReload ?? 0) : 0;
    const prime = animation && this.current === "grenade" && !this.equipment && !this.treating
      ? THREE.MathUtils.smoothstep(this.weaponAnimationState.grenadeCook ?? 0, 0, 0.13) : 0;
    const pose = animation && reloadPose(this.current, progress, alternate);
    const reload = alternate > 0 ? progress : pose?.action ?? progress;
    const motionState = alternate > 0 && pose ? { ...this.weaponAnimationState, alternateReload: pose.action } : this.weaponAnimationState;
    animation?.setState?.(motionState);
    const recoil = pose && !rocket ? 1 - magazineReloadPresentation(Math.max(progress, alternate)) : 1;
    const blow = envelope(this.blowT, BLOW.rise, BLOW.hold, BLOW.back, true) * (this.blowAmp / BLOW.angle) * recoil;
    const flip = (this.current === "pistol" || this.current === "shield" ? envelope(this.blowT, FLIP.rise, FLIP.hold, FLIP.back) : 0) * recoil;
    const flung = envelope(this.flingT, FLING.rise, FLING.hold, FLING.back) * recoil;
    const fling = flung * this.flingAmp; // the arms: half as much when aimed (braced)
    const wig = Math.sin(this.time * 24) * FLING.wiggle * fling;
    const judder = copterFiring ? Math.sin(this.time * 70) * 0.025 : 0;

    // pistol blowback in two halves: the hand jerks up across the screen, then the arm flips over the head
    const up = Math.min(1, blow / 0.5);
    const over = Math.max(0, (blow - 0.5) / 0.5);
    // right arm: general kick + blowback + Boomstick fling (up and forward)
    // (the general kick is muted while flung, or it would carry the gun up out of view)
    const kick = Math.max(0, k) * 0.3 * (1 - fling);
    this.armR.rotation.set(kick + over * BLOW.angle + fling * FLING.arm + wig + judder + this.throwTurn(dt), 0, over * BLOW.twist - fling * 0.25);
    this.armR.position.set(SHOULDER_R.x, SHOULDER_R.y - Math.max(0, -k) * 0.12, SHOULDER_R.z + Math.max(0, k) * 0.06 * (1 - fling));
    this.armR.position.addScaledVector(ARM_FLUNG_SHIFT, fling);
    // the hand: rest -> aimed (centre) as the right mouse is held, plus the blowback's upward jerk
    const aimNow = this.aim * (1 - fling); // a Boomstick fling knocks you off your sights
    const hand = this.aimHand(this.tmp).lerp(this.restHand(this.tmp2), 1 - aimNow).sub(SHOULDER_R);
    if (pose) {
      hand.x += pose.x;
      hand.y += pose.y;
      hand.z += pose.z;
    }
    hand.addScaledVector(GRENADE_PRIME.hand, prime);
    hand.y += up * BLOW_UP + this.raisePose * RAISE.up + this.stancePose * STANCE.rise;
    if (this.current === "grenade" && !animation && this.fuseFlick < .23) hand.y += .09 * Math.sin(this.fuseFlick / .23 * Math.PI * 2);
    hand.z -= up * 0.05 + this.stancePose * STANCE.reach;
    this.cut.since += dt;
    this.placeGunPivot(firearmId(this.current), aimNow, this.editorGrip?.gun);
    const sword = this.guns.get(firearmId(this.current))!.pivot.quaternion;
    const cut = this.current === "sakura"
      ? sakuraView(this.cut.n, this.cut.since, this.cut.swing, this.tmp2.copy(hand).add(SHOULDER_R), sword) : null;
    if (cut) hand.copy(cut.hand).sub(SHOULDER_R);
    this.placeHand(hand);
    if (this.current === "shield") this.placeGunPivot("shield", aimNow, this.editorGrip?.shield);
    if (this.equipment || this.treating) animation?.reset();
    else animation?.update(dt, reload, playCue, copterFiring);
    // Tip the weapon at the wrist as the support hand reaches the animated part.
    const dip = Math.sin(Math.PI * reload);
    this.armR.rotation.x -= dip * (animation ? 0.16 : 0.55);
    // the wrist snaps the barrel up before the arm follows (pistol)
    this.mount.rotation.x = flip * FLIP.angle * this.flipAmp + THREE.MathUtils.degToRad(pose?.pitch ?? 0);
    this.mount.rotation.z = pose ? THREE.MathUtils.degToRad(pose.roll) : dip * 0.9;
    // hold moves: the Sakura's blade turns to point behind you; the scythe is pulled in tight around its catch
    const ease = 1 - Math.exp(-14 * dt);
    this.stancePose += ((this.holdKind === "stance" ? 1 : 0) - this.stancePose) * ease;
    this.hookPose += ((this.holdKind === "hook" ? 1 : 0) - this.hookPose) * ease;
    this.raisePose += ((this.holdKind === "raise" ? 1 : 0) - this.raisePose) * ease;
    this.mount.rotation.y = this.stancePose * Math.PI * 0.85 + THREE.MathUtils.degToRad(pose?.yaw ?? 0) + prime * GRENADE_PRIME.turn;
    this.armR.rotation.x -= this.stancePose * STANCE.armPitch;
    this.armR.rotation.x += this.hookPose * 0.35;
    this.armR.rotation.y += this.hookPose * 0.45;
    this.mount.rotation.z += this.hookPose * HOOK_ROLL; // + about the view axis (toward you) turns it counter-clockwise
    this.mount.rotation.z += this.raisePose * RAISE.roll; // the Kaboomerax with F held: clockwise
    // a slash: sweep from right to left (or back), the blade laid flat for the cut, then settle
    this.swingT = holdSlash ? SWING.time * 0.4 : this.swingT + dt;
    if (this.swingT < SWING.time + SWING.back) {
      const k = Math.min(1, this.swingT / SWING.time);
      const sweep = this.swingT < SWING.time ? 1 - 2 * (k * k * (3 - 2 * k)) : -1 + (this.swingT - SWING.time) / SWING.back;
      this.armR.rotation.y += this.swingDir * sweep * this.swingAmp * 0.6;
      this.mount.rotation.z += this.swingDir * SWING.tilt * Math.sin(Math.PI * Math.min(1, this.swingT / (SWING.time + SWING.back)));
    }
    if (cut) {
      // the cut turns the blade itself: the arm's kicks stand aside
      this.armR.rotation.set(0, 0, 0);
      this.mount.quaternion.copy(cut.sword).multiply(sword.clone().invert());
    }
    if (rocket && progress > 0) {
      const pivot = this.editorGrip?.right ? this.editorWrist.fromArray(this.editorGrip.right.position) : g.pivot.position;
      this.mount.position.add(pivot).sub(this.tmp.copy(pivot).applyQuaternion(this.mount.quaternion));
    }
    this.scoped = !this.previewGrip && !(rocket && progress > 0)
      && (this.current === "sniper" || this.current === "rocket" || this.current === "reaper") && this.aim > SCOPE_AT;
    this.armR.visible = !this.scoped;

    // left hand: on the foregrip, flung loose by the Boomstick; hidden for the one-handed pistol
    const twoHanded = !this.equipment && g.fore !== null;
    const reloadingWithBothHands = animation && this.current !== "shield"
      && (animation.wantsSupportHand?.(reload) ?? reload > 0);
    this.armL.visible = this.gloveL.visible = (twoHanded || Boolean(reloadingWithBothHands) || fling > 0.05) && !this.scoped;
    if (this.armL.visible) {
      this.root.updateMatrixWorld(true);
      const target = this.tmp;
      if (g.fore) g.group.localToWorld(target.copy(g.fore));
      else this.root.localToWorld(target.copy(this.current === "pistol" && reloadingWithBothHands ? LEFT_PISTOL_RELOAD_REST : LEFT_FLUNG));
      const left = this.editorGrip?.left;
      if (left && this.current !== "shield") {
        this.root.worldToLocal(target).add(this.editorWrist.fromArray(left.position));
        this.root.localToWorld(target);
      }
      if (reloadingWithBothHands) animation.guideSupportHand(reload, target);
      this.root.worldToLocal(target);
      if (reloadingWithBothHands && this.current === "shotgun") target.lerp(LEFT_SHOTGUN_HIP, shotgunHipReach(reload));
      target.lerp(LEFT_FLUNG, fling);
      target.y += Math.cos(this.time * 21) * FLING.wiggle * 0.3 * fling;
      const reach = target.clone().sub(SHOULDER_L);
      this.sleeveL.scale.z = reach.length();
      this.armL.lookAt(this.root.localToWorld(target.clone()));
      this.gloveL.position.copy(target);
      this.gloveL.quaternion.copy(this.armL.quaternion); // the fist points along the forearm
    }

    // legs: swing forward into view while flung, kicking a little out of step (always in full, aimed or not:
    // the legs are what sells a Boomstick launch)
    this.hips.visible = flung > 0.02;
    if (this.hips.visible) {
      this.hips.position.lerpVectors(HIPS_REST, HIPS_FLUNG, flung);
      this.legs.forEach((leg, i) => {
        leg.rotation.x = flung * FLING.leg + (i ? 1 : -1) * Math.sin(this.time * 18) * 0.25 * flung;
      });
    }

    // visible first, then count down: a shot always shows for at least one drawn frame, even when a frame takes
    // longer than the flash (slow devices, the headless smoke browser)
    this.flash.visible = this.flashT > 0;
    if (this.flash.visible) {
      this.flash.position.copy(g.muzzle).sub(g.grip).multiplyScalar(g.scale)
        .applyQuaternion(g.pivot.quaternion).add(g.pivot.position);
    }
    this.updateFlash(0.05 - this.flashT);
    this.flashT = Math.max(0, this.flashT - dt);
    this.flash.scale.setScalar(this.current === "shotgun" ? 2.2 : this.current === "sniper" ? 1.8 : 1);
    this.spin += (copterFiring ? 30 : 0) * dt;
    if (g.spinner) g.spinner.rotation.z = this.spin;
    if (this.current === "shield") {
      const pistolVisible = this.aim < 0.55 || this.previewShieldPistol;
      this.pistolGlove.visible = pistolVisible && hasWeaponArt("pistol");
      this.gloveR.visible = !this.pistolGlove.visible;
      const shield = this.guns.get("shield")!;
      const bash = this.swingT < .28 ? Math.sin(Math.PI * this.swingT / .28) * .24 : 0;
      this.shieldRoot.position.set(-0.38 * (1 - this.aim) - 0.18 * shield.scale, -((shield.viewportY ?? 0.4) + 0.1) * shield.scale, -0.55 - bash);
      this.shieldRoot.rotation.set(0, -0.18 * (1 - this.aim), 0);
      shield.group.visible = !this.treating;
      g.group.visible = pistolVisible && !this.treating;
      this.root.updateMatrixWorld(true);
      const target = shield.group.localToWorld(shield.grip.clone()); this.root.worldToLocal(target);
      if (this.editorGrip?.left) target.add(this.editorWrist.fromArray(this.editorGrip.left.position));
      this.armL.visible = this.gloveL.visible = !this.treating;
      this.placeLeftHand(target);
      if (!pistolVisible && shield.fore) {
        const right = shield.group.localToWorld(shield.fore.clone()); this.root.worldToLocal(right);
        this.armR.rotation.set(0, 0, 0); this.placeHand(right.sub(SHOULDER_R));
      }
    } else this.shieldRoot.visible = false;
    if (this.current === "shield") this.shieldRoot.visible = !this.treating;
    const copterGrip = this.current === "copter";
    if (this.editorGrip || copterGrip) {
      const right = this.editorGrip?.right;
      for (const glove of [this.gloveR, this.pistolGlove]) {
        glove.position.set(0, 0, 0);
        if (copterGrip) glove.position.copy(g.pivot.position).add(COPTER_REAR_GRIP);
        glove.rotation.copy(copterGrip ? COPTER_THUMB_UP : GLOVE_R_TILT);
        if (right?.pinned) this.placePinnedGlove(glove, "right", right);
        else {
          if (right) glove.position.add(this.editorWrist.fromArray(right.position));
          this.applyEditorRotation(glove, right);
        }
      }
      if (right || copterGrip) {
        this.editorWrist.copy(this.gloveR.position).applyQuaternion(this.mount.quaternion).add(this.mount.position);
        this.sleeveR.scale.z = this.editorWrist.length();
        this.sleeveR.quaternion.setFromUnitVectors(Z_AXIS, this.editorWrist.normalize());
      }
      const left = this.editorGrip?.left;
      this.editorLeftBase.copy(this.gloveL.position);
      if (left && this.gloveL.visible) {
        if (left.pinned) this.placePinnedGlove(this.gloveL, "left", left);
        else this.gloveL.position.add(this.editorWrist.fromArray(left.position));
        this.sleeveL.scale.z = this.editorWrist.copy(this.gloveL.position).sub(SHOULDER_L).length();
        this.armL.lookAt(this.root.localToWorld(this.editorWrist.copy(this.gloveL.position)));
        if (!left.pinned) {
          this.gloveL.quaternion.copy(this.armL.quaternion);
          this.applyEditorRotation(this.gloveL, left);
        }
      }
    }
    // the Sakura's fist is seated on the handle by rule (a saved offset can't follow the cuts); the grip editor
    // still shows its own numbers
    if (this.current === "sakura" && !this.previewGrip) {
      const arm = SAKURA_FOREARM.clone().applyQuaternion(this.mount.quaternion.clone().invert());
      for (const glove of [this.gloveR, this.pistolGlove]) {
        glove.position.copy(g.pivot.position);
        seatFist(glove, g.pivot.quaternion, arm);
      }
      this.editorWrist.copy(this.gloveR.position).applyQuaternion(this.mount.quaternion).add(this.mount.position);
      this.sleeveR.scale.z = this.editorWrist.length();
      this.sleeveR.quaternion.setFromUnitVectors(Z_AXIS, this.editorWrist.normalize());
    }
    if (reloadingWithBothHands && this.current === "pistol" && this.gloveL.visible) {
      const palmUp = this.editorRotation.setFromAxisAngle(Z_AXIS, Math.PI).premultiply(this.armL.quaternion);
      this.gloveL.quaternion.slerp(palmUp, pistolReloadPalmUp(reload));
    }
    if (reloadingWithBothHands && this.current === "shotgun" && this.gloveL.visible) {
      this.gloveL.quaternion.slerp(this.armL.quaternion, shotgunReloadPalmDown(reload));
    }
    if (reloadingWithBothHands && this.gloveL.visible) {
      const weight = animation.supportHandRotation?.(reload, this.editorRotation) ?? 0;
      if (weight > 0) {
        this.root.getWorldQuaternion(this.qRest).invert();
        this.gloveL.quaternion.slerp(this.editorRotation.premultiply(this.qRest), weight);
      }
    }
    g.pivot.visible = !this.treating;
    this.medkit.visible = this.treating;
    // playtest 2026-12-09 ("needs an animation to show it is working"): the pack rises into view, is pressed in on
    // every heal tick, and lifts away as it finishes (healPose.ts)
    const heal = healPose(this.treating ? this.treatP : 0, TUNING.supplies.applyTime, TUNING.supplies.healTick);
    this.medkit.position.set(0, -0.24 + heal.y, -0.55 + heal.z);
    this.medkit.rotation.set(heal.pitch, 0, this.treating ? Math.sin(this.time * 5) * 0.03 : 0);
    this.medkit.scale.set(1 + heal.squash * 0.5, 1 - heal.squash, 1 + heal.squash * 0.5);
    if (this.treating) {
      this.armR.visible = this.armL.visible = this.gloveL.visible = true;
      this.flash.visible = false;
      for (const glove of [this.gloveR, this.pistolGlove]) {
        glove.position.set(0, 0, 0);
        glove.rotation.copy(GLOVE_R_TILT);
      }
      this.armR.position.copy(SHOULDER_R);
      this.armR.rotation.set(0, 0, 0);
      this.mount.rotation.set(0, 0, 0);
      this.placeHand(this.root.worldToLocal(healthPackGrip(this.medkit, 1, this.tmp)).sub(SHOULDER_R));
      this.placeLeftHand(this.root.worldToLocal(healthPackGrip(this.medkit, -1, this.tmp)));
    }
    this.requestSkin(); // art switched on after setOperator (the world loads it after making the view)
    if (this.skin) {
      const right = this.pistolGlove.visible ? this.pistolGlove : this.gloveR;
      this.skin.update({
        right: { visible: this.armR.visible && (this.gloveR.visible || this.pistolGlove.visible), shoulder: this.armR, glove: right, grip: this.current === "sakura" },
        left: { visible: this.armL.visible && this.gloveL.visible, shoulder: this.armL, glove: this.gloveL },
        legs: { visible: this.hips.visible, hips: this.hips, legs: this.legs },
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.skin?.dispose();
    for (const g of this.guns.values()) g.animation?.dispose?.();
    this.bank.dispose();
    for (const m of this.flashMats) m.dispose();
  }

  /** Puts the gun hand at h (relative to the shoulder pivot) and stretches the sleeve to it. */
  private placeHand(h: THREE.Vector3): void {
    // copy first: callers pass this.tmp, and normalizing it in place once made every sleeve 1 m long
    // (the "second arm sticking out of the gun", playtest 3)
    this.hand.copy(h);
    this.mount.position.copy(this.hand);
    this.sleeveR.scale.z = this.hand.length();
    this.sleeveR.quaternion.setFromUnitVectors(Z_AXIS, this.dir.copy(this.hand).normalize());
  }

  private placeLeftHand(target: THREE.Vector3): void {
    this.gloveL.position.copy(target);
    this.sleeveL.scale.z = this.dir.copy(target).sub(SHOULDER_L).length();
    this.armL.lookAt(this.root.localToWorld(target.clone()));
    this.gloveL.quaternion.copy(this.armL.quaternion);
  }

  // ---- building --------------------------------------------------------------
  private geo<T extends THREE.BufferGeometry>(g: T): T {
    return this.bank.geo(g);
  }

  /** A sleeve from the group's origin along +Z, 1 m long (scale.z stretches it), tapering to the wrist. */
  private limb(mat: THREE.Material): THREE.Mesh {
    const g = this.geo(new THREE.CylinderGeometry(SLEEVE.wrist, SLEEVE.shoulder, 1, SLEEVE.sides));
    g.rotateX(Math.PI / 2); // +Y (the wrist end) -> +Z
    g.translate(0, 0, 0.5);
    return new THREE.Mesh(g, mat);
  }

  /** The operative's fingerless glove (glove.ts), a little smaller in first person so the Pea Pistol shows. */
  private glove(thumbSide: number, triggerFinger = false): THREE.Group {
    const g = buildGlove(this.bank, thumbSide, this.bank.paint("navy"), triggerFinger);
    g.scale.setScalar(GLOVE_SCALE);
    return g;
  }

  /** The gun hand's rest position for the current gun (HAND_R plus its HOLD offset). */
  private restHand(out: THREE.Vector3): THREE.Vector3 {
    out.copy(HAND_R);
    if (this.current === "rocket" && this.hasAnimatedRocket) {
      out.y += 0.15;
      out.z -= 0.21;
    }
    if (this.current === "axe" && this.guns.get("axe")?.animation) {
      out.x += 0.08;
      out.y -= 0.035;
      out.z -= 0.18;
    }
    if ((this.current === "pistol" || this.current === "shield") && hasWeaponArt("pistol")) out.y -= 0.065;
    const h = HOLD[this.current === "shield" ? "pistol" : this.current];
    return h ? out.add(h.hand) : out;
  }

  /**
   * Builds a gun again (an art model registered after the view was made: meshyArt.ts). The old one's meshes stay
   * with the bank until it is disposed; it only leaves the view.
   */
  rebuildGun(id: WeaponId): void {
    const old = this.guns.get(id);
    if (old) {
      old.animation?.dispose?.();
      old.pivot.removeFromParent();
    }
    this.addGun(id);
    if (this.current === id) this.show(id);
  }

  private addGun(id: WeaponId): void {
    const model = buildWeapon(id, this.bank.gunKit(id));
    const { group, grip, fore, muzzle } = model;
    // a pivot at the hand carries the gun's tilt, so a tilted gun still sits in the hand by its grip
    const pivot = new THREE.Group();
    const tilt = HOLD[id]?.tilt;
    if (tilt) pivot.rotation.copy(tilt);
    const scale = model.scale;
    group.scale.setScalar(scale);
    group.position.copy(grip).multiplyScalar(-scale); // the grip sits in the hand
    group.visible = false;
    pivot.add(group);
    if (id === "shield") { this.root.add(this.shieldRoot); this.shieldRoot.add(pivot); pivot.rotation.set(0, 0, 0); }
    else this.mount.add(pivot);
    this.guns.set(id, { group, grip, fore, muzzle, pivot, scale, spinner: model.spinner, viewportY: model.viewportY,
      animation: model.animation });
  }

  private placeGunPivot(id: WeaponId, aim: number, adjustment?: HandAdjustment): void {
    const { pivot } = this.guns.get(id)!;
    pivot.position.set(0, 0, 0);
    if (adjustment) pivot.position.fromArray(adjustment.position);
    const hold = HOLD[id];
    if (hold?.aim) {
      this.qRest.setFromEuler(hold.tilt);
      this.qAim.setFromEuler(hold.aim.tilt);
      pivot.quaternion.slerpQuaternions(this.qRest, this.qAim, aim);
    } else if (hold) pivot.rotation.copy(hold.tilt);
    else pivot.rotation.set(0, 0, 0);
    this.applyEditorRotation(pivot, adjustment);
  }
}
