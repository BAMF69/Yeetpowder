// ---------------------------------------------------------------------------
// gripCopier.ts
// Purpose : The grip editors' "Copy hands from first/third person" (gripEditor.ts CrossViewCopy). Both views live in the
//           same world (the viewmodel and the third-person body), so the other view's saved hands are posed for real,
//           measured on the gun model, and solved into this view's offsets (the maths in gripTransfer.ts).
// Usage   : const copier = new GripCopier(vm, body, poseBody)   // poseBody: wear a grip on the body for some frames
//           copier.copy(firstPerson, want, current)             // -> { right, left } or a reason it could not
// Notes   : The viewmodel is posed synchronously (its editor grip sets the gloves directly; a few updates let the eased
//           hold poses settle). The body eases its gun toward a pose, so it is given frames to settle (poseBody). Each
//           hand goes through a reference pair that looks right in both views: the first-person default hold (no
//           hand edits) and the shipped third-person grip (data/yeet/third-person-grips.json; the body's rest when a
//           gun has none). That pair fixes the turn between the two hands' axes and the wrist-to-palm gap, so the
//           shipped third-person grip copies to the default first-person hold and back. Slash states are measured at
//           their hold pose, not mid-swing.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-03
// ---------------------------------------------------------------------------
import type * as THREE from "three";
import type { WeaponId } from "../../core/yeet/tuning";
import { gripFor, savedEditorPresets, type GripConnections, type Stance } from "./gripEditor";
import { firstPersonHand, firstToThird, handOnModel, localPose, thirdPersonHand, thirdToFirst, type ModelPose } from "./gripTransfer";
import type { Operative } from "./operative";
import { THIRD_PERSON_GRIPS } from "./thirdPersonGrips";
import type { Viewmodel } from "./viewmodel";

type Grip = ReturnType<typeof gripFor>;
interface Hands { right: ModelPose | null; left: ModelPose | null }

/** The first-person hold pose a gunblade state uses (YeetWorld.previewFirstPersonState's mapping). */
export function holdFor(state: string): "none" | "stance" | "hook" | "raise" {
  return state === "stance" || state === "dash" ? "stance" : state === "hook" || state === "reap" ? "hook"
    : state === "raise" || state === "grenade" ? "raise" : "none";
}

const withoutHands = (grip: Grip): Grip => { const { right: _r, left: _l, ...rest } = grip; return rest; };
/** The third-person half of the reference pair: the shipped grip for this gun, pose and state. */
const shippedThirdPerson = (weapon: WeaponId, stance: Stance, state: string): Grip => gripFor(THIRD_PERSON_GRIPS, weapon, stance, state);

export class GripCopier {
  constructor(
    private readonly vm: Viewmodel,
    private readonly body: Operative,
    /** Wears `grip` on the third-person body in `stance` for `frames` frames, then resolves (YeetWorld drives it). */
    private readonly poseBody: (grip: Grip, stance: Stance, frames: number) => Promise<void>,
  ) {}

  /**
   * The other view's hands for this editor's weapon, stance and state. `current` is this editor's own grip (its gun
   * placement is kept: the hands are solved against where this view's gun sits now).
   */
  async copy(firstPerson: boolean, want: { weapon: WeaponId; stance: Stance; state: string }, current: Grip): Promise<GripConnections | string> {
    try {
      return firstPerson ? await this.toFirstPerson(want, current) : await this.toThirdPerson(want, current);
    } catch (error) {
      return `Could not copy: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  // ---- first person -> third person -------------------------------------------------------------------------------
  private async toThirdPerson(want: { weapon: WeaponId; stance: Stance; state: string }, _current: Grip): Promise<GripConnections | string> {
    const source = gripFor(savedEditorPresets(true), want.weapon, want.stance, want.state);
    if (!source.right && !source.left) return "No first-person hand edits are saved for this gun and pose in this browser.";
    const fpRef = this.measureViewmodel(withoutHands(source), want.state);
    const fpSrc = this.measureViewmodel(source, want.state);
    this.vm.setEditorGrip(null);
    if (!fpRef || !fpSrc) return "The first-person gun is not ready yet.";
    const tpRef = await this.measureBody(shippedThirdPerson(want.weapon, want.stance, want.state), want.stance);
    const frames = this.body.gripFrames();
    if (!tpRef || !frames) return "The third-person gun is not in hand.";
    const out: GripConnections = {};
    if (source.right && fpSrc.right && fpRef.right && tpRef.right) {
      out.right = thirdPersonHand(firstToThird(fpSrc.right, fpRef.right, tpRef.right), frames.mount, frames.model, null);
    }
    if (source.left && fpSrc.left && fpRef.left && tpRef.left) {
      out.left = thirdPersonHand(firstToThird(fpSrc.left, fpRef.left, tpRef.left), frames.mount, frames.model, frames.leftGrip);
    }
    return out.right || out.left ? out : "The first-person hands are not on this gun.";
  }

  // ---- third person -> first person -------------------------------------------------------------------------------
  private async toFirstPerson(want: { weapon: WeaponId; stance: Stance; state: string }, current: Grip): Promise<GripConnections | string> {
    const source = gripFor(savedEditorPresets(false, THIRD_PERSON_GRIPS), want.weapon, want.stance, want.state);
    if (!source.right && !source.left) return "No third-person hand grip is saved or shipped for this gun and pose.";
    const tpSrc = await this.measureBody(source, want.stance);
    const tpRef = await this.measureBody(shippedThirdPerson(want.weapon, want.stance, want.state), want.stance);
    if (!tpSrc || !tpRef) return "The third-person gun is not in hand.";
    const restGrip = withoutHands(current);
    const fpRef = this.measureViewmodel(restGrip, want.state);
    const frames = this.vm.editorHandFrames();
    if (!fpRef || !frames) return "The first-person gun is not ready yet.";
    const out: GripConnections = {};
    if (source.right && tpSrc.right && tpRef.right && fpRef.right) {
      out.right = firstPersonHand(thirdToFirst(tpSrc.right, tpRef.right, fpRef.right), frames.right, frames.model, localPose(frames.right));
    }
    if (source.left && frames.left && tpSrc.left && tpRef.left && fpRef.left) {
      // the left glove is re-aimed from the shoulder when it moves, so its rest turn is read again at the new place
      const wantLeft = thirdToFirst(tpSrc.left, tpRef.left, fpRef.left);
      const restLeft = localPose(frames.left);
      const placed = firstPersonHand(wantLeft, frames.left, frames.model, restLeft);
      this.measureViewmodel({ ...restGrip, ...(out.right ? { right: out.right } : {}), left: { position: placed.position, rotation: [0, 0, 0] } }, want.state);
      const reAimed = localPose(frames.left);
      reAimed.p.copy(restLeft.p); // the offset still counts from the rest place
      out.left = { position: placed.position, rotation: firstPersonHand(wantLeft, frames.left, frames.model, reAimed).rotation };
    }
    return out.right || out.left ? out : "The third-person hands are not on this gun.";
  }

  /** Poses the viewmodel with `grip` and reads both gloves on the gun model. */
  private measureViewmodel(grip: Grip, state: string): Hands | null {
    this.vm.setEditorGrip(grip);
    this.vm.resetEditorMotion();
    this.vm.setHold(holdFor(state));
    for (let i = 0; i < 90; i++) this.vm.update(1 / 60, false);
    const f = this.vm.editorHandFrames();
    if (!f) return null;
    return { right: handOnModel(f.right, f.model), left: f.left ? handOnModel(f.left, f.model) : null };
  }

  /** Wears `grip` on the body until it settles and reads both wrists on the gun model. */
  private async measureBody(grip: Grip, stance: Stance): Promise<Hands | null> {
    await this.poseBody(grip, stance, 40);
    const f = this.body.gripFrames();
    if (!f) return null;
    return { right: handOnModel(f.right as THREE.Object3D, f.model), left: handOnModel(f.left, f.model) };
  }
}

// ---------------------------------------------------------------------------
// End of gripCopier.ts
// ---------------------------------------------------------------------------
