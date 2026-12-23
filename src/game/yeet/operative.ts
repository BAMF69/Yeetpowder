import { calibratedGrip } from "./thirdPersonGrips";
import { withOperatorOffset, type ModelDetail } from "./operatorGripOffsets";
import { hasHdOperator, loadOperatorArt, operatorArtEnabled, operatorHdAllowed } from "./operatorArt";
import { DetailLod, type Detail } from "../../core/operatorDetail";
// ---------------------------------------------------------------------------
// operative.ts
// Purpose : The third-person operative (GDD character design, the keyframes' navy operative): a segmented N64-style
//           figure built in code from faceted, painted parts - a box head with a painted stern face and hair, a
//           tactical vest with pouches over the jumpsuit, a belt, fingerless gloves, chunky boots - holding the
//           current gun. Used for your own body (tumbles, the launch camera) and for duel opponents.
// Usage   : const op = makeOperative("#3b4a78"); scene.add(op.root);
//           each frame: op.setPose(inputFromPlayer(pl, sim.time, aim, kneel)); op.update(dt, camera)
// Notes   : Rigid parts on joints (hips > torso > head and shoulders > elbows; hips > thighs > knees), the way N64
//           characters were built, so poses are rotations (operativePose.ts) and nothing deforms. The gun is held at
//           a pose-driven point in torso space and both arms reach it with a two-bone solve (solveArm), so every
//           gun sits in the hands in every pose. Same DummyFigure interface as the toy dummies (health bar, hit
//           flash, alert glow). Faces +Z; root's origin is the figure's middle (PIVOT) so it tumbles about it.
//           Budget (GDD): under 6,000 triangles plus the held weapon (tests/operative.test.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { Log } from "../../core/log";
import { buildHealthPack, healthPackGrip } from "./healthPack";
import { OPERATORS, type OperatorId } from "../../net/profile";
import { BODY_MOTION, crouch, Flinch, landDrop, landSquash, landStrength, Sway } from "../../core/yeet/bodyMotion";
import { TUNING, type WeaponId } from "../../core/yeet/tuning";
import type { DummyFigure } from "./figures";
import { PIVOT } from "./figures";
import { buildGlove } from "./glove";
import type { GripAdjustment, HandAdjustment } from "./gripEditor";
import { buildWeapon, hasWeaponArt, type WeaponAnimation } from "./gunModels";
import { reloadPose, reloadWrist } from "./reloadPose";
import type { ReloadFrame } from "./reloadKeyframes";
import { rocketReloadPresentation } from "./rocketAnimation";
import { shotgunReloadPalmDown } from "./sandboxWeaponAnimation";
import { MaterialBank } from "./materials";
import { buildMuzzleFlash } from "./muzzleFlash";
import { POSE, blownHold, heroLandingBodyDrop, targetPose, type PoseInput, type PoseTargets, type V3 } from "./operativePose";
import { ClipLayer } from "./clipLayer";
import { attachSkin, type Skin } from "./operativeSkin";
import { applyKit } from "./kitColor";
import { RagdollRig } from "./ragdollRig";

// ---- Proportions (metres before BODY_SCALE) ------------------------------------
const BODY_SCALE = 0.93; // about 1.73 m tall: the sim's player is 1.7 m
const HIP_Y = 0.92;
const SPINE_Y = 0.08; // torso pivot above the hips
const SHOULDER = { x: 0.265, y: 0.47 };
export const UPPER_ARM = 0.29;
export const FOREARM = 0.27;
const THIGH = 0.44;
const SHIN = 0.4;
const HEAD_Y = 0.6;
const GLOVE_SIZE = 1.25;
/** A worn skin's height in body units (the code figure's top of the head; x BODY_SCALE = about 1.75 m). */
const SKIN_HEIGHT = 1.86;
/** How fast joints ease toward their pose (1/s). */
const EASE = 16;
const BOOT_DARK = "#1c1c1f";
/** Muzzle flash: seconds shown, and size per gun (bigger than first person: it is seen from metres away). */
const FLASH_TIME = 0.06;
const FLASH_SIZE: Partial<Record<WeaponId, number>> = { shotgun: 3, sniper: 2.6, copter: 2, reaper: 2.6 };
const ROCKET_RELOAD_PITCH = 0.06;

export interface Operative extends DummyFigure {
  setDamagePercent(damage: number, visible: boolean): void;
  setOperator(operator: OperatorId): void;
  /**
   * Menu portraits: wear HD whenever the operator has an HD model (whatever the Display setting or distance say), and
   * report skinReady() so the caller can keep the figure hidden until the chosen operator's skin is on (no low-res flash).
   */
  preferHd(on: boolean): void;
  /** True once the skin of the selected operator is worn (or art is off, so none will come). */
  skinReady(): boolean;
  setTargetGlow(on: boolean): void;
  /** Dev (grip editor): the centre of the worn skin's hand mesh relative to the held gun's grip point, in this figure's own space. */
  gripGap(side?: "right" | "left", finger?: "extent"): V3 | null;
  /** What the operative is doing (operativePose.ts): applied, eased, on the next update. */
  setPose(input: PoseInput): void;
  /** Ragdoll-lite spring limbs on or off for this figure (on by default; ragdollRig.ts). */
  setRagdoll(on: boolean): void;
  update(dt: number, camera: THREE.Camera, frozen?: boolean, playCue?: (name: string) => void): void;
  /** A shot: the pink muzzle flash at the held gun's barrel for a moment. */
  fire(weapon: WeaponId): void;
  fireAlternate(weapon: WeaponId): void;
  /** The muzzle of this operative's visible gun, in world space. */
  muzzleWorld(weapon: WeaponId, out: THREE.Vector3): THREE.Vector3 | null;
  alternateMuzzleWorld(weapon: WeaponId, out: THREE.Vector3): THREE.Vector3 | null;
  /**
   * Wears a rigged model (a loaded glTF scene, Mixamo bones: the Meshy operative) instead of the code-built parts,
   * which stay as its invisible skeleton (operativeSkin.ts). The gun and the muzzle flash stay as they are.
   */
  useSkin(source: THREE.Object3D | null): void;
  setEquipment(model: THREE.Object3D | null): void;
  setGripAdjustment(value: GripAdjustment | null): void;
  /** A grip chosen by the caller (replays, the weapon sandbox) with this operator's offsets added for the skin it wears. */
  withOffset(grip: GripAdjustment | null, weapon: string | null, aim?: number): GripAdjustment | null;
  /** Dev (grip editor): how far the arm is stretched (hand's distance from the shoulder over arm length, 0 to 1): low means folded into the chest. */
  armReach(side?: "right" | "left"): number | null;
  /** Which operator and model detail the worn skin is (what offsets are keyed by); null until a skin is on. */
  skinContext(): { operator: OperatorId; detail: ModelDetail } | null;
  gripHandPosition(side: "right" | "left", pinned: boolean): V3 | null;
  captureGripHand(side: "right" | "left", pinned: boolean): HandAdjustment | undefined;
  /** The held gun's model, its mount, both wrists and the left hand's foregrip offset: for copying grips between views. */
  gripFrames(): { model: THREE.Object3D; mount: THREE.Object3D; right: THREE.Object3D; left: THREE.Object3D; leftGrip: THREE.Vector3 } | null;
  captureReloadWrist(): Omit<ReloadFrame, "at" | "action"> | null;
}

export interface Arm {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  wrist: THREE.Group;
  side: 1 | -1;
  /** Segment lengths when fitted to a skin's arms (gripFit); UPPER_ARM and FOREARM + 0.03 otherwise. */
  lengths?: { upper: number; lower: number };
}

/** How far a fitted arm may be scaled from the code figure's (a rig with odd bones should not fold the arm away). */
export const GRIP_FIT_LIMITS = { min: 0.6, max: 1.4 };

interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  side: 1 | -1;
}

interface HeldGun {
  holder: THREE.Group;
  /** Inside the holder, turned round: gun models point their barrels along -Z, the operative faces +Z. */
  mount: THREE.Group;
  grip: THREE.Vector3;
  fore: THREE.Vector3 | null;
  muzzle: THREE.Vector3;
  scale: number;
  /** The gun model itself (in the mount, scaled): the space a copied grip is measured in (gripTransfer.ts). */
  model: THREE.Group;
  /** Built from an art model (meshyArt.ts): when that changes (the art loaded later), the gun is built again. */
  art: boolean;
  animation?: WeaponAnimation;
}

/** A tapered prism (a limb or torso segment): `sides` facets, radius rTop/rBot, depth squashed by `depth`. */
function prism(rTop: number, rBot: number, h: number, sides: number, depth = 1, hang = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, sides);
  g.rotateY(Math.PI / sides); // a flat face to the front
  g.scale(1, 1, depth);
  if (hang) g.translate(0, -h / 2, 0); // the top at the joint, hanging along -Y
  return g;
}

/** bank: where materials come from (a test passes one without painted textures: Node has no canvas). */
export function makeOperative(suit: string, bank = new MaterialBank()): Operative {
  let selectedOperator: OperatorId | null = null;
  let requestedOperator: OperatorId | null = null;
  /** HD or low-res skin by camera distance (core/operatorDetail.ts); requestedDetail is what was last asked for. */
  const lod = new DetailLod();
  let requestedDetail: Detail | null = null;
  let hdPreferred = false;
  /** The operator whose skin is on the figure now. */
  let skinnedOperator: OperatorId | null = null;
  let skinnedDetail: ModelDetail | null = null;
  const lodTmp = new THREE.Vector3();
  let sourceSkin: THREE.Object3D | null = null;
  let disposed = false;
  const tintSkin = () => {
    if (!worn || !selectedOperator) return;
    const id = selectedOperator;
    worn.root.traverse((o) => {
      if (o instanceof THREE.Mesh && worn!.materials.includes(o.material as THREE.MeshStandardMaterial))
        applyKit(o.material as THREE.Material, id);
    });
  };
  const extraMats: THREE.Material[] = [];
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = -PIVOT;
  body.scale.setScalar(BODY_SCALE);
  root.add(body);

  const cloth = bank.paint("fabric", { tint: suit }).clone(); // its own copy: the hit flash tints it
  extraMats.push(cloth);
  const vest = bank.paint("vest");
  const leather = bank.paint("leather");
  const skin = bank.paint("skin");
  const hair = bank.paint("hair");
  const dark = bank.plain(BOOT_DARK);

  const parts: THREE.Object3D[] = []; // the code-built body (hidden when a skin is worn)
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(bank.geo(geo), mat);
    parts.push(m);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const joint = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const j = new THREE.Group();
    j.position.set(x, y, z);
    parent.add(j);
    return j;
  };

  // hips: pelvis and belt with a buckle and pouches
  const hips = joint(body, 0, HIP_Y, 0);
  mesh(prism(0.19, 0.17, 0.16, 8, 0.66), cloth, hips, 0, -0.03, 0);
  mesh(prism(0.198, 0.196, 0.06, 8, 0.7), leather, hips, 0, 0.04, 0);
  mesh(new THREE.BoxGeometry(0.06, 0.045, 0.02), bank.plain("#8a8d93"), hips, 0, 0.04, 0.14);
  for (const x of [-0.14, 0.14]) mesh(new THREE.BoxGeometry(0.075, 0.085, 0.055), vest, hips, x, 0.0, 0.11);

  // torso: jumpsuit chest, the vest over it with pouches and shoulder straps, collar and neck
  const torso = joint(hips, 0, SPINE_Y, 0);
  mesh(prism(0.245, 0.18, 0.52, 8, 0.62), cloth, torso, 0, 0.26, 0);
  mesh(prism(0.235, 0.195, 0.36, 8, 0.72), vest, torso, 0, 0.27, 0);
  for (const x of [-0.09, 0, 0.09]) mesh(new THREE.BoxGeometry(0.075, 0.095, 0.05), vest, torso, x, 0.2, 0.15);
  mesh(new THREE.BoxGeometry(0.065, 0.075, 0.045), vest, torso, -0.13, 0.34, 0.14); // radio pouch
  for (const x of [-0.15, 0.15]) mesh(new THREE.BoxGeometry(0.08, 0.03, 0.33), vest, torso, x, 0.47, 0);
  mesh(prism(0.08, 0.1, 0.05, 8, 0.9), cloth, torso, 0, 0.54, 0); // collar
  mesh(prism(0.058, 0.064, 0.08, 6), skin, torso, 0, 0.58, 0); // neck

  // head: a box with the painted face on its front, an angular jaw, nose, ears and hair
  const head = joint(torso, 0, HEAD_Y, 0.01);
  const faceMat = bank.paint("face");
  // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z (back)
  mesh(new THREE.BoxGeometry(0.19, 0.23, 0.21), [skin, skin, hair, skin, faceMat, hair], head, 0, 0.125, 0);
  mesh(prism(0.135, 0.085, 0.07, 4, 0.75), skin, head, 0, 0.01, 0.025); // jaw
  mesh(new THREE.BoxGeometry(0.028, 0.05, 0.03), skin, head, 0, 0.11, 0.115); // nose
  for (const x of [-0.1, 0.1]) mesh(new THREE.BoxGeometry(0.02, 0.05, 0.04), skin, head, x, 0.12, -0.01);
  mesh(new THREE.BoxGeometry(0.205, 0.05, 0.225), hair, head, 0, 0.255, -0.005); // hair on top
  const quiff = mesh(new THREE.BoxGeometry(0.17, 0.04, 0.06), hair, head, 0.01, 0.27, 0.085);
  quiff.rotation.x = -0.35;
  mesh(new THREE.BoxGeometry(0.2, 0.15, 0.03), hair, head, 0, 0.18, -0.105); // back of the head

  // arms: sleeve segments with a shoulder cap; the fingerless glove at the wrist
  const arm = (side: 1 | -1): Arm => {
    const shoulder = joint(torso, side * SHOULDER.x, SHOULDER.y, 0);
    mesh(new THREE.IcosahedronGeometry(0.09, 0), cloth, shoulder, 0, -0.02, 0);
    mesh(prism(0.078, 0.066, UPPER_ARM, 6, 1, true), cloth, shoulder);
    const elbow = joint(shoulder, 0, -UPPER_ARM, 0);
    mesh(prism(0.066, 0.055, FOREARM, 6, 1, true), cloth, elbow);
    const wrist = joint(elbow, 0, -FOREARM - 0.03, 0);
    const glove = buildGlove(bank, side, cloth);
    glove.rotation.set(Math.PI / 2, 0, 0); // knuckles along the forearm
    glove.scale.setScalar(GLOVE_SIZE);
    wrist.add(glove);
    parts.push(glove);
    return { shoulder, elbow, wrist, side };
  };
  // facing +Z, the figure's left is +X
  const armL = arm(1);
  const armR = arm(-1);

  // legs: trouser segments, knee pads, boots with soles
  const leg = (side: 1 | -1): Leg => {
    const hip = joint(hips, side * 0.11, -0.02, 0);
    mesh(prism(0.108, 0.085, THIGH, 6, 1, true), cloth, hip);
    const knee = joint(hip, 0, -THIGH, 0);
    mesh(new THREE.BoxGeometry(0.11, 0.11, 0.04), leather, knee, 0, -0.02, 0.08); // knee pad
    mesh(prism(0.084, 0.07, SHIN, 6, 1, true), cloth, knee);
    const ankle = joint(knee, 0, -SHIN, 0);
    mesh(prism(0.078, 0.082, 0.11, 6), leather, ankle, 0, 0.025, 0); // boot cuff
    mesh(new THREE.BoxGeometry(0.135, 0.11, 0.28), leather, ankle, 0, -0.01, 0.05);
    mesh(new THREE.BoxGeometry(0.145, 0.035, 0.295), dark, ankle, 0, -0.065, 0.05);
    return { hip, knee, ankle, side };
  };
  const legs = [leg(1), leg(-1)]; // left, right

  // guns: built on first use, held at a pose-driven point in torso space
  const guns = new Map<WeaponId, HeldGun>();
  let treatment: THREE.Group | null = null;
  let wasHealing = false;
  const gunFor = (id: WeaponId): HeldGun => {
    let g = guns.get(id);
    if (g && g.art !== hasWeaponArt(id)) {
      g.animation?.dispose?.();
      g.holder.removeFromParent(); // its art arrived after it was built (the world poses while it loads)
      guns.delete(id);
      g = undefined;
    }
    if (!g) {
      const m = buildWeapon(id, bank.gunKit(id));
      const holder = joint(torso, 0, 0, 0);
      const mount = joint(holder, 0, 0, 0);
      mount.rotation.y = Math.PI;
      m.group.scale.setScalar(m.scale);
      m.group.position.copy(m.grip).multiplyScalar(-m.scale); // the grip at the holder's origin
      m.group.traverse((o) => (o.castShadow = true));
      mount.add(m.group);
      g = { holder, mount, grip: m.grip, fore: m.fore, muzzle: m.muzzle, scale: m.scale, model: m.group, art: hasWeaponArt(id),
        animation: m.animation };
      guns.set(id, g);
    }
    return g;
  };

  // ---- animated pink muzzle flash (a billboard reads from any side) ----
  const muzzle = buildMuzzleFlash(bank, { crossed: true });
  extraMats.push(...muzzle.materials);
  let muzzleT = 0;

  // ---- health bar (as the toy dummies) ----
  const barRoot = new THREE.Group();
  barRoot.position.y = 1.15;
  root.add(barRoot);
  const barBg = new THREE.MeshBasicMaterial({ color: "#222", depthTest: false, transparent: true, opacity: 0.6 });
  const barFg = new THREE.MeshBasicMaterial({ color: "#5be36b", depthTest: false });
  extraMats.push(barBg, barFg);
  const barGeo = bank.geo(new THREE.PlaneGeometry(0.7, 0.08));
  const bg = new THREE.Mesh(barGeo, barBg);
  const fg = new THREE.Mesh(barGeo, barFg);
  fg.position.z = 0.001;
  bg.renderOrder = fg.renderOrder = 10;
  barRoot.add(bg, fg);
  let damageLabel: { sprite: THREE.Sprite; texture: THREE.CanvasTexture; context: CanvasRenderingContext2D; value: number } | undefined;

  // ---- pose state ----
  let thrown = 0; // blown-back amount on show (operativePose.ts blownHold)
  let input: PoseInput = { weapon: "pistol", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 };
  let equipment: THREE.Object3D | null = null;
  let adjustedGrip: GripAdjustment | null = null;
  let gripOverride: GripAdjustment | null | undefined;
  /** The shipped grip for the current pose, with this operator's offsets for the skin it wears (operatorGripOffsets.ts). */
  const refreshGrip = () => {
    adjustedGrip = gripOverride === undefined
      ? (input.weapon && hasWeaponArt(input.weapon) ? withOperatorOffset(calibratedGrip(input), skinnedOperator, input.weapon, skinnedDetail, input.aim) : null)
      : gripOverride;
  };
  let rightAdjusted = false;
  let leftAdjusted = false;
  let time = 0;
  let stride = 0;
  const updateEmission = () => {
    const e = flashT > 0 ? 0.9 : 0;
    const red = alert > 0 ? (0.45 + 0.35 * Math.sin(pulse)) * alert : 0;
    cloth.emissive.setRGB(Math.max(e, red, targetGlow ? 0.68 : 0), Math.max(e, targetGlow ? 0.15 : 0), Math.max(e, targetGlow ? 0.38 : 0));
    if (worn) for (const m of worn.materials) m.emissive.copy(cloth.emissive);
  };
  let flashT = 0;
  let targetGlow = false;
  let alert = 0;
  let pulse = 0;
  let first = true;
  // ragdoll-lite: spring limbs that flop around the body's real motion (cosmetic; ragdollRig.ts)
  const ragdoll = new RagdollRig(root, {
    head, shoulderL: armL.shoulder, elbowL: armL.elbow, shoulderR: armR.shoulder, elbowR: armR.elbow,
    hipL: legs[0].hip, kneeL: legs[0].knee, hipR: legs[1].hip, kneeR: legs[1].knee,
  });
  let worn: Skin | null = null;
  /**
   * The shared grips fitted to the worn skin's body (new rigs): the code arms move to its shoulders and take its arm
   * length, and every torso-space grip point (the gun, pinned hands) is placed relative to the shoulders and scaled
   * by the same ratio. null: the code figure's own body (the classic rig, no skin).
   */
  let gripFit: { from: THREE.Vector3; to: THREE.Vector3; scale: number } | null = null;
  /** A torso-space grip point moved onto the fitted body (unchanged without a fit). */
  const fitPoint = (v: THREE.Vector3): THREE.Vector3 => gripFit ? v.sub(gripFit.from).multiplyScalar(gripFit.scale).add(gripFit.to) : v;
  /** Real clips over the code pose on the skin: the legs' walk and run, the get-ups (clipLayer.ts). */
  let clips: ClipLayer | null = null;
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpC = new THREE.Vector3();

  /** Fits the code arms (and so the shared grips) to a new-rig skin's shoulders and arm length (see gripFit). */
  const fitArms = (skin: Skin) => {
    const f = skin.fit;
    if (!f) return;
    const scale = Math.min(GRIP_FIT_LIMITS.max, Math.max(GRIP_FIT_LIMITS.min, f.armLength / (UPPER_ARM + FOREARM + 0.03)));
    body.updateMatrixWorld(true);
    const from = armL.shoulder.position.clone().add(armR.shoulder.position).multiplyScalar(0.5); // torso space
    for (const [a, at] of [[armL, f.shoulders.left], [armR, f.shoulders.right]] as const) {
      a.shoulder.position.copy(torso.worldToLocal(body.localToWorld(at.clone())));
      a.lengths = { upper: UPPER_ARM * scale, lower: (FOREARM + 0.03) * scale };
      a.elbow.position.set(0, -a.lengths.upper, 0);
      a.wrist.position.set(0, -a.lengths.lower, 0);
    }
    const to = armL.shoulder.position.clone().add(armR.shoulder.position).multiplyScalar(0.5);
    gripFit = { from, to, scale };
  };
  /** Puts the code arms back to the code figure's own body. */
  const unfitArms = () => {
    if (!gripFit) return;
    for (const a of [armL, armR]) {
      a.shoulder.position.set(a.side * SHOULDER.x, SHOULDER.y, 0);
      a.elbow.position.set(0, -UPPER_ARM, 0);
      a.wrist.position.set(0, -FOREARM - 0.03, 0);
      delete a.lengths;
    }
    gripFit = null;
  };
  const wristWorld = new THREE.Quaternion();
  const parentWorld = new THREE.Quaternion();
  const referenceWorld = new THREE.Quaternion();
  const wristEuler = new THREE.Euler();
  const wristBasis = new THREE.Matrix4();
  const forearmAxis = new THREE.Vector3();
  const handBack = new THREE.Vector3();
  const handSide = new THREE.Vector3();
  const rightWrist = new THREE.Vector3();
  let pistolReturnAge = Infinity;
  const gloveToWrist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const launcherPivot = new THREE.Vector3();
  const launcherRest = new THREE.Vector3();
  const launcherTurn = new THREE.Quaternion();
  const keyedWristRotation = new THREE.Quaternion();
  const bendAnchors = { right: new THREE.Vector3(), left: new THREE.Vector3() };
  const hingeAngle = (rest: number, bend: number) => THREE.MathUtils.clamp(rest - THREE.MathUtils.degToRad(bend), -Math.PI + 0.05, 0);
  const solveEditedArm = (arm: Arm, target: THREE.Vector3, elbowEdit: HandAdjustment | undefined, bendHinge: boolean) => {
    solveArm(arm, target, torso);
    const swivel = elbowEdit?.rotation[0] ?? 0;
    const bend = bendHinge ? elbowEdit?.rotation[1] ?? 0 : 0;
    if (!swivel && !bend) return;
    arm.wrist.getWorldQuaternion(wristWorld);
    if (swivel) solveArm(arm, target, torso, THREE.MathUtils.degToRad(swivel));
    if (bend) {
      arm.wrist.getWorldPosition(bendAnchors[arm.side === -1 ? "right" : "left"]);
      arm.elbow.rotation.x = hingeAngle(arm.elbow.rotation.x, bend);
    }
    arm.elbow.getWorldQuaternion(parentWorld).invert();
    arm.wrist.quaternion.copy(parentWorld.multiply(wristWorld));
  };
  const alignCopiedWrist = (arm: Arm, hand: HandAdjustment | undefined, mount: THREE.Object3D) => {
    if (!hand?.rotationSpace) return;
    const reference = hand.rotationSpace === "torso" ? torso : mount;
    reference.getWorldQuaternion(referenceWorld);
    arm.elbow.getWorldQuaternion(parentWorld).invert();
    wristEuler.set(...hand.rotation.map(THREE.MathUtils.degToRad) as V3);
    arm.wrist.quaternion.copy(parentWorld.multiply(referenceWorld).multiply(wristWorld.setFromEuler(wristEuler)));
  };
  const turnPistolSupportPalm = (progress: number) => {
    const smooth = THREE.MathUtils.smoothstep;
    const turn = Math.PI / 2 * smooth(progress, 0.05, 0.22);
    const weight = smooth(progress, 0.015, 0.085) * (1 - smooth(progress, 0.87, 0.99));
    torso.getWorldQuaternion(referenceWorld);
    forearmAxis.set(0.24, 0, -1).normalize().applyQuaternion(referenceWorld);
    // Face the palm inward first, then turn it up while the thumb leads.
    handBack.set(Math.cos(turn), -Math.sin(turn), 0).applyQuaternion(referenceWorld);
    handBack.addScaledVector(forearmAxis, -handBack.dot(forearmAxis)).normalize();
    handSide.crossVectors(forearmAxis, handBack);
    wristWorld.setFromRotationMatrix(wristBasis.makeBasis(handSide, forearmAxis, handBack));
    armL.elbow.getWorldQuaternion(parentWorld).invert();
    armL.wrist.quaternion.slerp(wristWorld.premultiply(parentWorld), weight);
  };
  const leftGrip = (held: HeldGun, out: THREE.Vector3) => held.fore
    ? out.copy(held.fore).sub(held.grip).multiplyScalar(held.scale)
    : out.set(-0.08, 0, 0);

  const easeEuler = (o: THREE.Object3D, to: V3, k: number) => {
    o.rotation.x += (to[0] - o.rotation.x) * k;
    o.rotation.y += (to[1] - o.rotation.y) * k;
    o.rotation.z += (to[2] - o.rotation.z) * k;
  };

  // ---- reactions added over the eased pose (core/yeet/bodyMotion.ts): landing squash, flinch, starts and stops ----
  const flinch = new Flinch(), sway = new Sway();
  let airborne = false, fall = 0, landAge = Infinity, landing = 0, squash = 0;
  const added: { joint: THREE.Object3D; x: number; z: number }[] = [];
  const add = (joint: THREE.Object3D, x: number, z = 0) => { joint.rotation.x += x; joint.rotation.z += z; added.push({ joint, x, z }); };
  /** Takes last frame's additions back off, so the easing never chases them. */
  const removeReactions = () => {
    for (const a of added) { a.joint.rotation.x -= a.x; a.joint.rotation.z -= a.z; }
    added.length = 0;
  };
  /** Watches for landings and hits, and moves the reactions on. */
  const stepReactions = (dt: number) => {
    const p = input, B = BODY_MOTION;
    if (p.dead || p.tumbling || p.getUp || p.kneel > 0.05 || p.vy === undefined) {
      flinch.clear(); sway.clear();
      airborne = false; fall = 0; landAge = Infinity; squash = 0;
      return;
    }
    if (!p.onGround) { airborne = true; fall = Math.max(p.vy < 0 ? fall : 0, -p.vy); landAge = Infinity; }
    else if (airborne) {
      airborne = false;
      landing = landStrength(fall) * (1 - B.land.running * Math.min(1, p.speed / POSE.runFull));
      landAge = 0; fall = 0;
    } else landAge += dt;
    squash = landSquash(landAge, landing);
    flinch.hit(p.hit);
    flinch.step(dt);
    const a = p.moveAngle ?? 0;
    sway.step(p.speed * Math.cos(a), p.speed * Math.sin(a), p.onGround && !p.blown, dt);
  };
  const addReactions = () => {
    const B = BODY_MOTION, jolt = Math.hypot(flinch.f, flinch.l);
    const drop = squash * landDrop(landing) + Math.min(0.12, jolt * B.flinch.buckle * landDrop(0.4));
    hips.position.y = HIP_Y - drop;
    if (drop < 1e-4 && jolt < 1e-4 && Math.abs(sway.f) + Math.abs(sway.l) < 1e-4) return;
    const lean = squash * landing * B.land.lean;
    add(torso, lean + flinch.f + sway.f, -(flinch.l + sway.l)); // a turn about +Z tips the head to -X, the right
    add(head, -lean * B.land.head + flinch.f * B.flinch.head - sway.f * 0.6, -flinch.l * B.flinch.head);
    if (input.onGround && drop > 1e-4) {
      const bend = crouch(drop, THIGH, SHIN);
      for (const l of legs) { add(l.hip, -bend.hip); add(l.knee, bend.knee); add(l.ankle, bend.hip - bend.knee); }
    }
  };

  const apply = (t: PoseTargets, k: number, dt: number, playCue?: (name: string) => void) => {
    removeReactions();
    if (input.healing && !wasHealing) {
      treatment?.removeFromParent();
      treatment = buildHealthPack(bank);
      treatment.position.set(0, 0.17, 0.32);
      torso.add(treatment);
    }
    if (treatment) treatment.visible = !!input.healing && !input.dead;
    wasHealing = !!input.healing;
    const poseRotation = (key: "head" | "torso" | "leftFoot" | "rightFoot", x = 0, y = 0): V3 => {
      const degrees = adjustedGrip?.[key]?.rotation;
      return degrees ? [x + THREE.MathUtils.degToRad(degrees[0]), y + THREE.MathUtils.degToRad(degrees[1]), THREE.MathUtils.degToRad(degrees[2])] : [x, y, 0];
    };
    easeEuler(torso, poseRotation("torso", t.lean, t.twist), k);
    easeEuler(head, poseRotation("head", -t.head), k); // negative X tips the face up
    legs.forEach((l, i) => {
      easeEuler(l.hip, t.legs[i].hip, k);
      l.knee.rotation.x += (t.legs[i].knee - l.knee.rotation.x) * k;
      easeEuler(l.ankle, poseRotation(l.side === 1 ? "leftFoot" : "rightFoot"), k);
    });
    addReactions();
    // the gun: show the current one where the pose holds it
    let held: HeldGun | null = null;
    const interrupted = input.dead || input.tumbling || input.healing || equipment;
    const progress = interrupted ? 0 : (input.reload ?? 0);
    const alternate = interrupted ? 0 : (input.alternateReload ?? 0);
    const pose = input.weapon && !interrupted ? reloadPose(input.weapon, progress, alternate) : undefined;
    const preview = input.reloadWristPreview;
    const wristFrame = !interrupted && input.weapon && !preview?.source && (preview || progress > 0 || alternate > 0)
      ? reloadWrist(preview?.track ?? (input.weapon === "axe" && alternate > 0 ? "axe-grenade" : input.weapon),
        preview?.at ?? (alternate > 0 ? alternate : progress), keyedWristRotation)
      : undefined;
    const matchFirstPerson = input.weapon === "axe" || input.weapon === "shotgun";
    const launcherPivots = input.weapon === "rocket" && progress > 0;
    const primary = input.weapon === "shield" ? "pistol" : input.weapon;
    for (const [id, g] of guns) g.holder.visible = id === primary && t.gun !== null;
    let reload = progress;
    let drumGrip: THREE.Object3D | undefined;
    if (input.weapon && t.gun) {
      held = gunFor(input.weapon === "shield" ? "pistol" : input.weapon);
      const presentation = held.animation ? pose : undefined;
      if (presentation && alternate === 0) reload = presentation.action;
      const motionState = alternate > 0 && presentation ? { ...input, alternateReload: presentation.action } : input;
      held.animation?.setState?.(interrupted ? {} : motionState);
      held.animation?.update(dt, reload, playCue);
      held.holder.visible = true;
      held.mount.visible = !equipment;
      if (input.weapon === "pistol" && adjustedGrip) held.mount.position.set(0, 0, 0);
      if (equipment) held.holder.add(equipment);
      const gun = equipment ? undefined : adjustedGrip?.gun;
      const offset = gun?.position ?? [0, 0, 0];
      const rotation = gun?.rotation ?? [0, 0, 0];
      const rocket = input.weapon === "rocket";
      const present = rocket && presentation ? rocketReloadPresentation(progress) : 0;
      const leftward = -(presentation?.x ?? 0) * (matchFirstPerson ? 0.65 : 0.5);
      const canisterReach = alternate > 0 && input.weapon === "axe"
        ? 0.25 * THREE.MathUtils.smoothstep(alternate, 0, 0.18) * (1 - THREE.MathUtils.smoothstep(alternate, 0.82, 1)) : 0;
      const forward = -(presentation?.z ?? 0) * (matchFirstPerson ? 0.52 : rocket ? 0.48 : 0.30) + canisterReach;
      const p = held.holder.position;
      const height = (presentation?.y ?? 0) * (matchFirstPerson ? 0.60 : 0.35);
      const want = fitPoint(tmpC.set(t.gun.pos[0] + offset[0] + leftward, t.gun.pos[1] + offset[1] + height, t.gun.pos[2] + offset[2] + forward));
      if (!gripFit) want.y += worn?.shoulderOffset.y ?? 0;
      const basePitch = -t.gun.rot[0] - (input.weapon === "copter" && !input.onGround ? t.lean : 0);
      // pose pitch is + up; with the barrel along the holder's +Z, a positive x turn points it down: negate
      easeEuler(held.holder, [
        THREE.MathUtils.lerp(basePitch, ROCKET_RELOAD_PITCH, present) + THREE.MathUtils.degToRad(rotation[0] - (presentation?.pitch ?? 0)),
        t.gun.rot[1] + THREE.MathUtils.degToRad(rotation[1] + (presentation?.yaw ?? 0) * (matchFirstPerson || rocket ? 1 : 0.68)),
        t.gun.rot[2] + THREE.MathUtils.degToRad(rotation[2] - (presentation?.roll ?? 0) * (matchFirstPerson || rocket ? 1 : 0.85)),
      ], k);
      if (launcherPivots && held.animation) {
        const right = adjustedGrip?.right;
        launcherTurn.setFromEuler(wristEuler.set(basePitch + THREE.MathUtils.degToRad(rotation[0]),
          t.gun.rot[1] + THREE.MathUtils.degToRad(rotation[1]), t.gun.rot[2] + THREE.MathUtils.degToRad(rotation[2])));
        if (right?.pinned) {
          fitPoint(launcherRest.set(t.gun.pos[0] + offset[0], t.gun.pos[1] + offset[1], t.gun.pos[2] + offset[2]));
          if (!gripFit) launcherRest.y += worn?.shoulderOffset.y ?? 0;
          launcherPivot.copy(fitPoint(tmpA.set(...right.position))).sub(launcherRest).applyQuaternion(parentWorld.copy(launcherTurn).invert());
        } else {
          held.mount.updateMatrix();
          launcherPivot.set(...(right?.position ?? [0, 0, 0])).applyMatrix4(held.mount.matrix);
        }
        // Compensate exactly for the pivot's rotation so the trigger hand remains on the same point.
        want.add(tmpA.copy(launcherPivot).applyQuaternion(launcherTurn))
          .sub(tmpB.copy(launcherPivot).applyQuaternion(held.holder.quaternion));
      }
      p.lerp(want, k);
      // Only while reloading: the rest of the time the left hand rests on the top carry handle (the shared grip's fore point).
      if (input.weapon === "copter" && !interrupted && (held.animation?.wantsSupportHand?.(reload) ?? reload > 0)) drumGrip = held.mount.getObjectByName("magazine_grip");
    }
    body.updateMatrixWorld(true);
    // arms: onto the gun (two-bone solve) or posed freely
    const right = !equipment && t.rightArm === "grip" ? adjustedGrip?.right : undefined;
    const left = !equipment && !t.loose && (t.leftArm === "fore" || t.rightArm === "grip") ? adjustedGrip?.left : undefined;
    const rightElbow = !equipment ? adjustedGrip?.rightElbow : undefined;
    const leftElbow = !equipment ? adjustedGrip?.leftElbow : undefined;
    rightAdjusted = Boolean(held && !equipment && t.rightArm === "grip" && adjustedGrip);
    const holdingShield = input.weapon === "shield" && !input.dead && !input.healing;
    pistolReturnAge = input.weapon !== "pistol" || interrupted ? Infinity : reload > 0 ? 0 : pistolReturnAge + dt;
    const pistolRelease = input.weapon === "pistol" && (reload > 0 || pistolReturnAge < 0.18);
    const reloadingWithBothHands = held?.animation && input.weapon !== "shield" && !interrupted
      && (pistolRelease || (held.animation.wantsSupportHand?.(reload) ?? reload > 0));
    leftAdjusted = Boolean(held && !equipment && (left || reloadingWithBothHands || drumGrip || wristFrame
      || (adjustedGrip && t.leftArm === "fore" && held.fore)));
    const setWrist = (arm: Arm, adjustment: HandAdjustment | undefined) => {
      const degrees = adjustment?.rotation ?? [0, 0, 0];
      arm.wrist.rotation.set(THREE.MathUtils.degToRad(degrees[0]), THREE.MathUtils.degToRad(degrees[1]), THREE.MathUtils.degToRad(degrees[2]));
    };
    setWrist(armR, right);
    setWrist(armL, left);
    if (held && t.rightArm === "grip") {
      const anchor = right?.pinned ? torso : held.mount;
      const target = right ? anchor.localToWorld(right.pinned ? fitPoint(tmpA.set(...right.position)) : tmpA.set(...right.position)) : held.holder.localToWorld(tmpA.set(0, 0, 0));
      if (launcherPivots && held.animation) held.holder.localToWorld(target.copy(launcherPivot));
      solveEditedArm(armR, target, rightElbow, !right?.rotationSpace);
      alignCopiedWrist(armR, right, held.mount);
    } else if (t.rightArm !== "grip") {
      const bend = rightElbow?.rotation[1];
      freeArm(armR, bend ? { ...t.rightArm, elbow: hingeAngle(t.rightArm.elbow, bend) } : t.rightArm, k);
    }
    if (holdingShield) {
      const shield = gunFor("shield"); shield.holder.visible = true;
      const offset = adjustedGrip?.shield?.position ?? [0, 0, 0];
      const rotation = adjustedGrip?.shield?.rotation ?? [0, 0, 0];
      shield.holder.position.set(0.25 - input.aim * 0.14 + offset[0], 0.18 + input.aim * 0.26 + offset[1], 0.38 + offset[2]);
      shield.holder.rotation.set(
        THREE.MathUtils.degToRad(rotation[0]), THREE.MathUtils.degToRad(rotation[1]), THREE.MathUtils.degToRad(rotation[2]),
      );
      body.updateMatrixWorld(true);
      const hand = equipment ? undefined : adjustedGrip?.left;
      const target = tmpA.set(...(hand?.position ?? [0, 0, 0]));
      if (hand?.pinned) torso.localToWorld(fitPoint(target));
      else shield.holder.localToWorld(target);
      setWrist(armL, hand);
      solveEditedArm(armL, target, leftElbow, !hand?.rotationSpace);
      alignCopiedWrist(armL, hand, shield.holder);
      leftAdjusted = Boolean(hand || leftElbow);
      if (!input.previewShieldPistol && input.aim > 0.5 && shield.fore) {
        if (held) held.holder.visible = false;
        solveArm(armR, shield.mount.localToWorld(tmpB.copy(shield.fore).sub(shield.grip).multiplyScalar(shield.scale)), torso);
      }
    }
    else if (held && !equipment && ((t.leftArm === "fore" && held.fore) || left || reloadingWithBothHands || drumGrip || wristFrame)) {
      if (wristFrame) {
        solveArm(armL, torso.localToWorld(tmpA.set(wristFrame.x, wristFrame.y, wristFrame.z)), torso);
      } else if (drumGrip) {
        const underDrum = torso.worldToLocal(drumGrip.localToWorld(tmpA.set(0, -0.03, 0.04)));
        // Stay in front of the chest even if the original hold puts the far edge of the drum beyond reach.
        underDrum.z = Math.max(underDrum.z, 0.24);
        solveArm(armL, torso.localToWorld(underDrum), torso);
      } else if (left?.pinned && !reloadingWithBothHands) {
        solveEditedArm(armL, torso.localToWorld(fitPoint(tmpA.set(...left.position))), leftElbow, !left.rotationSpace);
      } else {
        const fore = leftGrip(held, tmpB);
        if (left) fore.add(tmpA.set(...left.position));
        const target = held.mount.localToWorld(fore);
        if (reloadingWithBothHands) held.animation?.guideSupportHand(reload, target);
        if (reloadingWithBothHands && input.weapon === "pistol") {
          // Approach the magazine from the left and below the trigger hand.
          torso.worldToLocal(armR.wrist.getWorldPosition(rightWrist));
          torso.worldToLocal(target);
          target.x = Math.max(target.x, rightWrist.x + 0.10);
          target.y = Math.min(target.y, rightWrist.y - 0.10);
          torso.localToWorld(target);
        }
        solveEditedArm(armL, target, matchFirstPerson && reloadingWithBothHands ? undefined : leftElbow, !left?.rotationSpace);
      }
      alignCopiedWrist(armL, left, held.mount);
      if (!wristFrame && reloadingWithBothHands && pistolRelease && !left && t.leftArm !== "fore") {
        const settle = reload > 0 ? 0 : THREE.MathUtils.smoothstep(pistolReturnAge, 0.04, 0.18);
        wristWorld.setFromEuler(wristEuler.set(...t.leftArm.shoulder));
        armL.shoulder.quaternion.slerp(wristWorld, settle);
        armL.elbow.rotation.x = THREE.MathUtils.lerp(armL.elbow.rotation.x, t.leftArm.elbow, settle);
      }
      if (reloadingWithBothHands && input.weapon === "shotgun") {
        armL.wrist.getWorldQuaternion(wristWorld).invert();
        const up = tmpA.set(0, 1, 0).applyQuaternion(wristWorld);
        armL.wrist.rotateY(Math.atan2(up.x, up.z) * shotgunReloadPalmDown(reload));
      }
      if (reloadingWithBothHands) {
        const weight = held.animation?.supportHandRotation?.(reload, wristWorld) ?? 0;
        if (weight > 0) {
          armL.elbow.getWorldQuaternion(parentWorld).invert();
          armL.wrist.quaternion.slerp(wristWorld.multiply(gloveToWrist).premultiply(parentWorld), weight);
        }
      }
    } else if (t.leftArm !== "fore") {
      const bend = leftElbow?.rotation[1];
      freeArm(armL, bend ? { ...t.leftArm, elbow: hingeAngle(t.leftArm.elbow, bend) } : t.leftArm, k);
    }
    else freeArm(armL, { shoulder: [-0.15, 0, -0.12], elbow: -0.35 }, k);
    if (wristFrame) {
      torso.getWorldQuaternion(referenceWorld);
      armL.elbow.getWorldQuaternion(parentWorld).invert();
      armL.wrist.quaternion.copy(parentWorld.multiply(referenceWorld).multiply(keyedWristRotation));
    } else if (input.weapon === "pistol" && !interrupted && reload > 0) {
      turnPistolSupportPalm(reload);
    }
    if (treatment?.visible) {
      solveArm(armL, healthPackGrip(treatment, 1, tmpA), torso);
      solveArm(armR, healthPackGrip(treatment, -1, tmpA), torso);
      leftAdjusted = rightAdjusted = true;
    } else if (input.kneel > 0.15 && !input.dead) {
      const depth = heroLandingBodyDrop(input.kneel * TUNING.reaper.heroLanding.kneel);
      // The anchor is at the wrist. Leave clearance for the hand below it.
      const groundGrip = root.localToWorld(tmpB.set(0.23, -PIVOT + depth + 0.115, 0.3));
      const contact = THREE.MathUtils.smoothstep(input.kneel, 0.15, 0.9);
      const target = armL.wrist.getWorldPosition(tmpA).lerp(groundGrip, contact);
      solveArm(armL, target, torso);
      const wrist = armL.wrist.rotation;
      wrist.set(wrist.x * (1 - contact), wrist.y * (1 - contact), wrist.z * (1 - contact));
      leftAdjusted = true;
    }
  };


  const api: Operative = {
    root,
    gripGap(side = "right", finger) {
      const hand = side === "left" ? worn?.leftHand : worn?.rightHand, g = input.weapon ? guns.get(input.weapon === "shield" ? "pistol" : input.weapon) : undefined;
      if (!hand || !g || !worn) return null;
      root.updateMatrixWorld(true);
      // The hand's own mesh, not its bone: the bone sits at the same place on every skin, the palm does not.
      const bone = hand.getWorldPosition(tmpA.set(0, 0, 0)), p = new THREE.Vector3(), pts: THREE.Vector3[] = [];
      worn.root.traverse((o) => {
        const mesh = o as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        const at = mesh.skeleton.bones.indexOf(hand);
        if (at < 0) return;
        const index = mesh.geometry.getAttribute("skinIndex"), weight = mesh.geometry.getAttribute("skinWeight");
        for (let v = 0; v < index.count; v++) {
          let w = 0;
          for (let k = 0; k < 4; k++) if (index.getComponent(v, k) === at) w += weight.getComponent(v, k);
          if (w < 0.5) continue;
          mesh.getVertexPosition(v, p).applyMatrix4(mesh.matrixWorld);
          if (p.distanceTo(bone) > 0.1) continue;
          pts.push(root.worldToLocal(p.clone()));
        }
      });
      if (!pts.length) return null;
      const mount = root.worldToLocal(g.mount.getWorldPosition(tmpB));
      if (finger) {
        // The rigs have no finger bones, so the pointer finger is read off the hand's shape: across (its centre), and how far
        // up and forward the hand reaches (the trigger finger is the high, forward part of a hand on a pistol grip).
        const top = (axis: "y" | "z") => pts.map((q) => q[axis]).sort((x, y) => x - y)[Math.floor(pts.length * 0.95)];
        return [pts.reduce((t, q) => t + q.x, 0) / pts.length - mount.x, top("y") - mount.y, top("z") - mount.z];
      }
      const sum = pts.reduce((t, q) => t.add(q), new THREE.Vector3()).divideScalar(pts.length);
      return [sum.x - mount.x, sum.y - mount.y, sum.z - mount.z];
    },
    skinContext() { return skinnedOperator && skinnedDetail ? { operator: skinnedOperator, detail: skinnedDetail } : null; },
    withOffset(grip, weapon, aim = 0) { return withOperatorOffset(grip, skinnedOperator, weapon, skinnedDetail, aim); },
    armReach(side = "right") {
      const hand = side === "left" ? worn?.leftHand : worn?.rightHand, fore = hand?.parent, upper = fore?.parent;
      if (!hand || !fore || !upper) return null;
      root.updateMatrixWorld(true);
      const a = upper.getWorldPosition(new THREE.Vector3()), b = fore.getWorldPosition(new THREE.Vector3()), c = hand.getWorldPosition(new THREE.Vector3());
      return a.distanceTo(c) / (a.distanceTo(b) + b.distanceTo(c));
    },
    preferHd(on) { hdPreferred = on; },
    skinReady() { return !operatorArtEnabled() || (selectedOperator !== null && skinnedOperator === selectedOperator); },
    setOperator(operator) { if (selectedOperator === operator) return; selectedOperator = operator; cloth.color.set(OPERATORS[operator].color); tintSkin(); },
    setRagdoll(on) {
      ragdoll.enabled = on;
    },
    setPose(p) {
      if (input.weapon && (p.weapon !== input.weapon || p.dead && !input.dead)) {
        guns.get(input.weapon === "shield" ? "pistol" : input.weapon)?.animation?.reset();
      }
      input = p;
      refreshGrip();
    },
    useSkin(source) {
      if (sourceSkin === source) return;
      worn?.dispose(); worn = null; sourceSkin = source;
      clips?.dispose(); clips = null;
      unfitArms();
      for (const p of parts) p.visible = !source;
      hips.position.set(0, HIP_Y, 0);
      if (!source) { first = true; return; }
      // the skin binds to the code figure at rest: its joints as built (no pose has run, or put them back)
      for (const j of [hips, torso, head, ...[armL, armR].flatMap((a) => [a.shoulder, a.elbow, a.wrist]), ...legs.flatMap((l) => [l.hip, l.knee, l.ankle])]) {
        j.quaternion.identity();
      }
      const posed = !first;
      worn = attachSkin(body, { hips, torso, head, arms: [armL, armR], legs }, source, SKIN_HEIGHT);
      clips = new ClipLayer(worn.root); // reads the skin's bind pose: before anything poses it
      fitArms(worn);
      tintSkin();
      if (posed) first = true; // snap back into the current pose on the next update
    },
    setEquipment(model) {
      equipment?.removeFromParent();
      equipment = model;
    },
    setGripAdjustment(value) {
      gripOverride = value;
      adjustedGrip = value;
    },
    gripHandPosition(side, pinned) {
      const held = input.weapon ? guns.get(input.weapon) : undefined;
      if (!held?.holder.visible) return null;
      const arm = side === "right" ? armR : armL;
      const adjusted = side === "right" ? rightAdjusted : leftAdjusted;
      const bend = !adjustedGrip?.[side]?.rotationSpace && adjustedGrip?.[side === "right" ? "rightElbow" : "leftElbow"]?.rotation[1];
      const wrist = adjusted && bend ? tmpA.copy(bendAnchors[side]) : arm.wrist.getWorldPosition(tmpA);
      const shieldHand = side === "left" && input.weapon === "shield";
      (pinned ? torso : shieldHand ? held.holder : held.mount).worldToLocal(wrist);
      if (pinned && gripFit) wrist.sub(gripFit.to).divideScalar(gripFit.scale).add(gripFit.from);
      if (!pinned && side === "left" && !shieldHand) wrist.sub(leftGrip(held, tmpB));
      return [wrist.x, wrist.y, wrist.z].map((axis) => Number(axis.toFixed(4))) as V3;
    },
    captureReloadWrist() {
      if (!input.weapon || !root.visible) return null;
      torso.worldToLocal(armL.wrist.getWorldPosition(tmpA));
      torso.getWorldQuaternion(referenceWorld).invert();
      armL.wrist.getWorldQuaternion(wristWorld).premultiply(referenceWorld);
      wristEuler.setFromQuaternion(wristWorld);
      const deg = THREE.MathUtils.radToDeg;
      return { x: tmpA.x, y: tmpA.y, z: tmpA.z, pitch: deg(wristEuler.x), yaw: deg(wristEuler.y), roll: deg(wristEuler.z) };
    },
    gripFrames() {
      const held = input.weapon ? guns.get(input.weapon) : undefined;
      if (!held?.holder.visible) return null;
      return { model: held.model, mount: held.mount, right: armR.wrist, left: armL.wrist, leftGrip: leftGrip(held, new THREE.Vector3()) };
    },
    captureGripHand(side, pinned) {
      const held = input.weapon ? guns.get(input.weapon) : undefined;
      if (!held?.holder.visible || !(side === "right" ? rightAdjusted : leftAdjusted)) return undefined;
      const arm = side === "right" ? armR : armL;
      const shieldHand = side === "left" && input.weapon === "shield";
      const reference = pinned ? torso : shieldHand ? held.holder : held.mount;
      const wrist = reference.worldToLocal(arm.wrist.getWorldPosition(tmpA));
      if (pinned && gripFit) wrist.sub(gripFit.to).divideScalar(gripFit.scale).add(gripFit.from);
      if (!pinned && side === "left" && !shieldHand) wrist.sub(leftGrip(held, tmpB));
      reference.getWorldQuaternion(referenceWorld).invert();
      wristEuler.setFromQuaternion(referenceWorld.multiply(arm.wrist.getWorldQuaternion(wristWorld)));
      return {
        position: [wrist.x, wrist.y, wrist.z],
        rotation: [wristEuler.x, wristEuler.y, wristEuler.z].map(THREE.MathUtils.radToDeg) as V3,
        ...(pinned ? { pinned: true } : {}),
        rotationSpace: pinned ? "torso" : "weapon",
      };
    },
    fire(weapon) {
      const g = gunFor(weapon);
      g.animation?.fire();
      if (weapon === "grenade") {
        muzzleT = 0;
        muzzle.group.visible = false;
        return;
      }
      g.mount.add(muzzle.group);
      muzzle.group.position.copy(g.muzzle).sub(g.grip).multiplyScalar(g.scale);
      muzzle.group.scale.setScalar(FLASH_SIZE[weapon] ?? 1.6);
      muzzle.group.rotation.z = Math.random() * Math.PI; // cosmetic only, never part of the sim
      muzzleT = FLASH_TIME;
    },
    fireAlternate(weapon) { gunFor(weapon).animation?.fireAlternate?.(); },
    muzzleWorld(weapon, out) {
      const g = guns.get(weapon);
      if (!g || !root.visible || !g.holder.visible || !g.mount.visible) return null;
      return g.mount.localToWorld(out.copy(g.muzzle).sub(g.grip).multiplyScalar(g.scale));
    },
    alternateMuzzleWorld(weapon, out) {
      return guns.get(weapon)?.mount.getObjectByName("axe_grenade_muzzle")?.getWorldPosition(out) ?? null;
    },
    setDamagePercent(damage, visible) {
      barRoot.visible = false;
      if (!visible) {
        if (damageLabel) damageLabel.sprite.visible = false;
        return;
      }
      if (!damageLabel) {
        const canvas = document.createElement("canvas");
        canvas.width = 192;
        canvas.height = 64;
        const context = canvas.getContext("2d");
        if (!context) return;
        const texture = new THREE.CanvasTexture(canvas);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false, toneMapped: false }));
        sprite.position.y = barRoot.position.y;
        sprite.scale.set(1.35, .45, 1);
        root.add(sprite);
        damageLabel = { sprite, texture, context, value: -1 };
      }
      const value = Math.round(damage);
      const label = damageLabel;
      label.sprite.visible = true;
      if (label.value === value) return;
      label.value = value;
      const ctx = label.context;
      ctx.clearRect(0, 0, 192, 64);
      ctx.font = "bold 48px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 8;
      ctx.strokeStyle = "#171319";
      ctx.fillStyle = "#fff0d3";
      ctx.strokeText(`${value}%`, 96, 32, 176);
      ctx.fillText(`${value}%`, 96, 32, 176);
      label.texture.needsUpdate = true;
    },
    setHp(frac) {
      if (damageLabel) damageLabel.sprite.visible = false;
      const f = Math.max(0, Math.min(1, frac));
      fg.scale.x = Math.max(0.001, f);
      fg.position.x = -0.35 * (1 - f);
      barFg.color.set(f > 0.5 ? "#5be36b" : f > 0.25 ? "#f2c14e" : "#ef5350");
      barRoot.visible = f > 0 && f < 1;
    },
    flash() {
      flashT = 0.08;
    },
    setTargetGlow(on) {
      if (targetGlow === on) return;
      targetGlow = on;
      updateEmission();
    },
    setAlert(v) {
      alert = Math.max(0, Math.min(1, v));
    },
    update(dt, camera, frozen = false, playCue) {
      if (operatorArtEnabled() && selectedOperator) {
        const id = selectedOperator;
        const distance = camera.getWorldPosition(lodTmp).distanceTo(root.getWorldPosition(tmpA));
        const detail = hdPreferred && hasHdOperator(id) ? "hd" : lod.pick(distance, dt, operatorHdAllowed() && hasHdOperator(id));
        if (requestedOperator !== id || requestedDetail !== detail) {
          requestedOperator = id; requestedDetail = detail;
          Log.info("art", `OPERATOR_DETAIL ${id} ${detail} at ${distance.toFixed(1)} m`);
          // HD failing to load (null) keeps the low skin: ask for it instead, so a figure is never left bare
          void loadOperatorArt(id, detail === "hd").then(source => source ?? (detail === "hd" ? loadOperatorArt(id) : null)).then(source => {
            if (source && !disposed && selectedOperator === id && requestedDetail === detail && operatorArtEnabled()) { api.useSkin(source); skinnedOperator = id; skinnedDetail = detail; refreshGrip(); }
          });
        }
      }
      if (!frozen) {
        time += dt;
        stride += (input.weapon === "copter" && !input.onGround ? 13 : input.speed * POSE.runRate) * dt;
      }
      thrown = frozen || first ? input.blown ?? 0 : blownHold(thrown, input, dt);
      const shown = thrown === (input.blown ?? 0) ? input : { ...input, blown: thrown };
      ragdoll.remove();
      stepReactions(frozen ? 0 : dt);
      apply(targetPose(shown, frozen ? 0 : time, frozen ? 0 : stride), first || frozen ? 1 : 1 - Math.exp(-EASE * dt), frozen ? 0 : dt, playCue);
      first = false;
      // a get-up clip owns the whole body, so the flop stands aside for it. A knockout was the stiff spin (BAMF69,
      // 2026-12-06) so it reads differently from a launch; now its cause does that, and it flops by koFlop
      const flop = input.getUp ? 0 : input.dead ? koFlop(input) : input.tumbling ? TUNING.ragdoll.tumbleWeight : input.onGround ? 0 : TUNING.ragdoll.airWeight * (1 - 0.5 * thrown); // at full weight the springs drag the thrown legs back
      if (!frozen) ragdoll.apply(dt, flop);
      worn?.update();
      // Reset wrist translation before the get-up takes over. Pinning after the blend stretches the
      // forearm back toward a grip that is already hidden, and the clip only drives wrist rotation.
      const recovering = !!input.getUp || (clips?.bodyWeight ?? 0) > 0.001;
      worn?.positionHand("right", !recovering && rightAdjusted ? armR.wrist.getWorldPosition(tmpA) : null);
      worn?.positionHand("left", !recovering && leftAdjusted ? armL.wrist.getWorldPosition(tmpA) : null);
      clips?.update(squash > 0 ? { ...shown, squash } : shown, frozen ? 0 : dt);
      // getting up: the clip has the whole body, so the code figure's grip is not where the hand is: no gun
      if (clips && clips.bodyWeight > 0.3) for (const g of guns.values()) g.holder.visible = false;
      if (input.weapon === "pistol" && worn?.rightHand) {
        const pistol = guns.get("pistol");
        if (pistol?.art && pistol.holder.visible && !adjustedGrip) {
          // The skin's arm lengths differ from the procedural rig. Put the grip just ahead of its actual wrist.
          pistol.holder.worldToLocal(worn.rightHand.getWorldPosition(tmpA));
          pistol.mount.position.copy(tmpA);
          pistol.mount.position.z += 0.025;
        }
      }
      flashT = Math.max(0, flashT - dt);
      muzzle.group.visible = muzzleT > 0 && input.weapon !== null && !input.dead; // shown before the countdown:
      muzzle.update(FLASH_TIME - muzzleT);
      muzzleT = Math.max(0, muzzleT - dt); // a shot always gets at least one drawn frame
      pulse += dt * 14;
      updateEmission();
      barRoot.quaternion.copy(root.quaternion).invert().multiply(camera.quaternion);
    },
    dispose() {
      disposed = true;
      worn?.dispose();
      clips?.dispose();
      for (const g of guns.values()) g.animation?.dispose?.();
      damageLabel?.texture.dispose();
      damageLabel?.sprite.material.dispose();
      bank.dispose();
      for (const m of extraMats) m.dispose();
    },
  };
  return api;
}

/** How loose a knocked out body is: by what did it in the air, a last twitch on the floor. */
function koFlop(p: PoseInput): number {
  if (!p.ko) return TUNING.ragdoll.koWeight;
  const { causes, groundFlop } = BODY_MOTION.ko;
  return THREE.MathUtils.lerp(causes[p.ko.cause].flop, groundFlop, p.ko.down ?? 0);
}

// ---- arms ----------------------------------------------------------------------
const sv = { s: new THREE.Vector3(), d: new THREE.Vector3(), pole: new THREE.Vector3(), u: new THREE.Vector3(), x: new THREE.Vector3(), z: new THREE.Vector3() };
const basis = new THREE.Matrix4();

/** Poses an arm by angles (eased). */
function freeArm(a: Arm, pose: { shoulder: V3; elbow: number }, k: number): void {
  a.shoulder.rotation.x += (pose.shoulder[0] - a.shoulder.rotation.x) * k;
  a.shoulder.rotation.y += (pose.shoulder[1] - a.shoulder.rotation.y) * k;
  a.shoulder.rotation.z += (pose.shoulder[2] - a.shoulder.rotation.z) * k;
  a.elbow.rotation.x += (pose.elbow - a.elbow.rotation.x) * k;
}

/**
 * Two-bone solve: turns the shoulder and bends the elbow so the wrist lands on `target` (world space), with the
 * elbow pointing down and out (the pole). Works in the torso's space, where the arm lengths are defined.
 */
export function solveArm(a: Arm, target: THREE.Vector3, torso: THREE.Object3D, swivel = 0): void {
  const s = sv.s.copy(a.shoulder.position);
  const d = torso.worldToLocal(sv.d.copy(target)).sub(s);
  const UA = a.lengths?.upper ?? UPPER_ARM, LA = a.lengths?.lower ?? FOREARM + 0.03;
  const reach = UA + LA;
  const dist = Math.min(Math.max(d.length(), 0.05), reach * 0.999);
  d.normalize();
  // the upper arm leans off the shoulder-to-hand line toward the pole by angle A (law of cosines)
  const cosA = (UA * UA + dist * dist - LA ** 2) / (2 * UA * dist);
  const A = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const cosB = (UA * UA + LA ** 2 - dist * dist) / (2 * UA * LA);
  const bend = Math.PI - Math.acos(Math.max(-1, Math.min(1, cosB)));
  // pole: down, out to the arm's side and a little back; its part across the reach line
  const pole = sv.pole.set(a.side * 0.6, -1, -0.4);
  pole.addScaledVector(d, -pole.dot(d)).normalize();
  if (swivel) pole.applyAxisAngle(d, swivel);
  const u = sv.u.copy(d).multiplyScalar(Math.cos(A)).addScaledVector(pole, Math.sin(A)); // upper arm direction
  // shoulder frame: local -Y along the upper arm, local +Z toward where the forearm bends (away from the pole)
  const z = sv.z.copy(pole).negate().addScaledVector(u, pole.dot(u)).normalize();
  const y = u.negate(); // -Y along the arm
  const x = sv.x.crossVectors(y, z);
  basis.makeBasis(x, y, z);
  a.shoulder.quaternion.setFromRotationMatrix(basis);
  a.elbow.rotation.set(-bend, 0, 0);
}

/** Triangles in the figure (the GDD budget check): everything but the held guns. */
export function bodyTriangles(op: Operative): number {
  let n = 0;
  op.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const g = o.geometry as THREE.BufferGeometry;
    n += (g.index ? g.index.count : g.getAttribute("position").count) / 3;
  });
  return n;
}

