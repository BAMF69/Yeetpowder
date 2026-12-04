// ---------------------------------------------------------------------------
// gripTransfer.ts
// Purpose : Copies a hand grip between the first-person viewmodel and the third-person body. The two views store a hand
//           as an offset in different spaces (the viewmodel's mount and glove tilt, the body's gun mount and wrist bone),
//           and draw the same gun model at different scales, so the numbers cannot be copied as they are. Instead the
//           hand is measured where it sits on the gun model itself (model space, the gun's own units), and the other
//           view's offset that puts its hand at that spot is solved for.
// Usage   : const at = handOnModel(glove, gunModel)                    // measure (after the view has posed)
//           const q = matchFrame(at.q, srcRest.q, dstRest.q)           // the hand turned as the other view wears it
//           thirdPersonHand({ p: at.p, q }, mount, gunModel, leftGrip) // or firstPersonHand(...)
// Notes   : The two hands are different models with different local axes (a glove tilted onto the grip, a wrist bone of
//           the code figure), so turns go through each view's rest hand: both rest hands hold the grip "the same way",
//           and the difference between them is the fixed turn from one hand's axes to the other's. Positions are kept as
//           measured (the grip point is where the hand closes, in either view). Pure maths on Object3D matrices: tested
//           without a renderer (tests/gripTransfer.test.ts).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-03
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { HandAdjustment } from "./gripEditor";

type V3 = [number, number, number];
/** A hand on the gun: its position in model units and its turn, both in the gun model's own space. */
export interface ModelPose { p: THREE.Vector3; q: THREE.Quaternion }

const m = new THREE.Matrix4();
const n = new THREE.Matrix4();
const euler = new THREE.Euler();

const round = (v: number, places = 4): number => Number(v.toFixed(places));
const v3 = (v: THREE.Vector3, places = 4): V3 => [round(v.x, places), round(v.y, places), round(v.z, places)];
const degrees = (q: THREE.Quaternion): V3 => {
  euler.setFromQuaternion(q);
  return [euler.x, euler.y, euler.z].map((r) => round(THREE.MathUtils.radToDeg(r), 2)) as V3;
};
const worldQ = (o: THREE.Object3D): THREE.Quaternion => {
  o.updateWorldMatrix(true, false);
  return new THREE.Quaternion().setFromRotationMatrix(m.extractRotation(o.matrixWorld));
};

/** Where the hand object sits on the gun model: position in model units, turn in model space. */
export function handOnModel(hand: THREE.Object3D, model: THREE.Object3D): ModelPose {
  hand.updateWorldMatrix(true, false);
  model.updateWorldMatrix(true, false);
  const p = new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld).applyMatrix4(n.copy(model.matrixWorld).invert());
  const q = worldQ(model).invert().multiply(worldQ(hand));
  return { p, q };
}

/**
 * The source hand's turn as the destination hand wears it: the destination reference turn, plus how far the source has
 * turned from its own reference (q = q_src * q_srcRef^-1 * q_dstRef, so the reference grip maps exactly to the other).
 */
export function matchFrame(src: THREE.Quaternion, srcRef: THREE.Quaternion, dstRef: THREE.Quaternion): THREE.Quaternion {
  return src.clone().multiply(srcRef.clone().invert()).multiply(dstRef);
}

/**
 * A first-person glove pose as the third-person wrist wears it. `refF` and `refT` are one grip that looks right in
 * both views (the first-person default hold and the shipped third-person grip): the glove's origin is the palm, the
 * wrist sits behind it, and the gap between them (in the wrist's own axes) is read from that pair. So the reference
 * maps exactly onto the reference, and an edit carries over as the same move and turn on the gun.
 */
export function firstToThird(fp: ModelPose, refF: ModelPose, refT: ModelPose): ModelPose {
  const q = matchFrame(fp.q, refF.q, refT.q);
  return { p: fp.p.clone().sub(palmGap(refF, refT).applyQuaternion(q)), q };
}

/** A third-person wrist pose as the first-person glove wears it (the inverse of firstToThird). */
export function thirdToFirst(tp: ModelPose, refT: ModelPose, refF: ModelPose): ModelPose {
  return { p: tp.p.clone().add(palmGap(refF, refT).applyQuaternion(tp.q)), q: matchFrame(tp.q, refT.q, refF.q) };
}

/** Wrist to palm, in the third-person wrist's axes (model units), from a reference pair. */
function palmGap(refF: ModelPose, refT: ModelPose): THREE.Vector3 {
  return refF.p.clone().sub(refT.p).applyQuaternion(refT.q.clone().invert());
}

/** A model-space point and turn, expressed in another object's space (the gun mount, a glove's parent). */
function inSpaceOf(pose: ModelPose, model: THREE.Object3D, space: THREE.Object3D): ModelPose {
  model.updateWorldMatrix(true, false);
  space.updateWorldMatrix(true, false);
  const p = pose.p.clone().applyMatrix4(model.matrixWorld).applyMatrix4(n.copy(space.matrixWorld).invert());
  const q = worldQ(space).invert().multiply(worldQ(model)).multiply(pose.q);
  return { p, q };
}

/**
 * The third-person grip for a hand at `pose` (operative.ts): the wrist goes to mount.localToWorld(position) (the left
 * hand's offset counts from the foregrip, `leftGrip`), and with rotationSpace "weapon" the wrist turns to
 * mount * euler(rotation).
 */
export function thirdPersonHand(pose: ModelPose, mount: THREE.Object3D, model: THREE.Object3D, leftGrip: THREE.Vector3 | null): HandAdjustment {
  const at = inSpaceOf(pose, model, mount);
  if (leftGrip) at.p.sub(leftGrip);
  return { position: v3(at.p), rotation: degrees(at.q), rotationSpace: "weapon" };
}

/**
 * The first-person grip for a glove at `pose` (viewmodel.ts): the glove sits at rest + position in its parent and turns
 * to rest * euler(rotation). `rest` is the glove's own place and turn with no adjustment, measured in its parent.
 */
export function firstPersonHand(pose: ModelPose, glove: THREE.Object3D, model: THREE.Object3D, rest: ModelPose): HandAdjustment {
  const at = inSpaceOf(pose, model, glove.parent!);
  return { position: v3(at.p.sub(rest.p)), rotation: degrees(rest.q.clone().invert().multiply(at.q)) };
}

/** A glove's place and turn in its parent (the rest pose, read with no adjustment on). */
export function localPose(o: THREE.Object3D): ModelPose {
  return { p: o.position.clone(), q: o.quaternion.clone() };
}

// ---------------------------------------------------------------------------
// End of gripTransfer.ts
// ---------------------------------------------------------------------------
