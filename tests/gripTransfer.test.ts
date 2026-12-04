// ---------------------------------------------------------------------------
// gripTransfer.test.ts
// Purpose : The grip copy between first and third person (src/game/yeet/gripTransfer.ts): a hand measured on the gun
//           model in one view, solved back into the other view's offset, lands on the same spot with the same turn,
//           whatever the two views' gun scales, mounts and hand axes are.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-03
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { firstPersonHand, firstToThird, handOnModel, localPose, thirdPersonHand, thirdToFirst } from "../src/game/yeet/gripTransfer";

const rad = THREE.MathUtils.degToRad;
const close = (a: THREE.Vector3, b: THREE.Vector3) => expect(a.distanceTo(b)).toBeLessThan(1e-3);
const sameTurn = (a: THREE.Quaternion, b: THREE.Quaternion) => expect(a.angleTo(b)).toBeLessThan(1e-3);
const qOf = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(x), rad(y), rad(z)));

/** A third-person rig: torso -> holder -> mount -> gun model (scaled, offset so the grip sits at the mount). */
function thirdPersonRig() {
  const torso = new THREE.Group(); torso.position.set(0.3, 1.2, -0.4); torso.rotation.set(0.1, 0.7, 0);
  const mount = new THREE.Group(); mount.position.set(0.2, 0.1, 0.35); mount.rotation.set(-0.2, Math.PI, 0.05);
  const model = new THREE.Group(); model.scale.setScalar(0.62); model.position.set(-0.1, 0.03, 0);
  torso.add(mount); mount.add(model);
  const wrist = new THREE.Group(); torso.add(wrist);
  return { torso, mount, model, wrist };
}

/** A first-person rig: camera root -> mount -> gun pivot -> gun model, and a glove in the mount. */
function firstPersonRig() {
  const root = new THREE.Group(); root.rotation.set(0.05, -0.3, 0);
  const mount = new THREE.Group(); mount.position.set(0.25, -0.3, -0.5); mount.rotation.set(0.1, 0.2, -0.1);
  const pivot = new THREE.Group(); pivot.rotation.set(0, 0.15, 0);
  const model = new THREE.Group(); model.scale.setScalar(0.4); model.position.set(0.02, -0.01, 0.05);
  const glove = new THREE.Group(); glove.rotation.set(rad(-20), rad(10), rad(5)); // its rest tilt
  root.add(mount); mount.add(pivot); pivot.add(model); mount.add(glove);
  return { root, mount, model, glove };
}

/** Applies a third-person hand the way operative.ts does (unpinned, rotationSpace "weapon"). */
function wearThirdPerson(rig: ReturnType<typeof thirdPersonRig>, hand: { position: number[]; rotation: number[] }, leftGrip: THREE.Vector3 | null) {
  rig.torso.updateMatrixWorld(true);
  const local = new THREE.Vector3(...hand.position as [number, number, number]);
  if (leftGrip) local.add(leftGrip);
  const world = rig.mount.localToWorld(local);
  rig.wrist.position.copy(rig.torso.worldToLocal(world));
  const mountQ = rig.mount.getWorldQuaternion(new THREE.Quaternion());
  const want = mountQ.multiply(qOf(...hand.rotation as [number, number, number]));
  rig.wrist.quaternion.copy(rig.torso.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want));
}

/** Applies a first-person hand the way viewmodel.ts does: rest + position, rest turn then the euler. */
function wearFirstPerson(glove: THREE.Object3D, rest: { p: THREE.Vector3; q: THREE.Quaternion }, hand: { position: number[]; rotation: number[] }) {
  glove.position.copy(rest.p).add(new THREE.Vector3(...hand.position as [number, number, number]));
  glove.quaternion.copy(rest.q).multiply(qOf(...hand.rotation as [number, number, number]));
}

describe("grip transfer between first and third person", () => {
  it("a solved third-person hand lands where it was measured", () => {
    const tp = thirdPersonRig();
    const want = { p: new THREE.Vector3(0.4, -0.3, 0.02), q: qOf(30, -40, 15) };
    for (const leftGrip of [null, new THREE.Vector3(-0.25, 0.04, 0)]) {
      wearThirdPerson(tp, thirdPersonHand(want, tp.mount, tp.model, leftGrip), leftGrip);
      const got = handOnModel(tp.wrist, tp.model);
      close(got.p, want.p); sameTurn(got.q, want.q);
    }
  });

  it("a solved first-person glove lands where it was measured", () => {
    const fp = firstPersonRig();
    const rest = localPose(fp.glove);
    const want = { p: new THREE.Vector3(0.6, -0.2, 0.05), q: qOf(-10, 70, 20) };
    wearFirstPerson(fp.glove, rest, firstPersonHand(want, fp.glove, fp.model, rest));
    const got = handOnModel(fp.glove, fp.model);
    close(got.p, want.p); sameTurn(got.q, want.q);
  });

  it("the reference pair maps exactly, edits carry across as the same move, and the two ways invert", () => {
    const refF = { p: new THREE.Vector3(0.02, -0.03, 0.01), q: qOf(-20, 10, 5) };   // the first-person default glove
    const refT = { p: new THREE.Vector3(0.11, -0.06, 0.07), q: qOf(12, 80, -5) };   // the shipped third-person wrist
    const atT = firstToThird(refF, refF, refT);
    close(atT.p, refT.p); sameTurn(atT.q, refT.q);
    const atF = thirdToFirst(refT, refT, refF);
    close(atF.p, refF.p); sameTurn(atF.q, refF.q);
    // an edited glove: there and back again lands where it started
    const edit = { p: new THREE.Vector3(0.05, 0.01, -0.02), q: qOf(15, -25, 10) };
    const back = thirdToFirst(firstToThird(edit, refF, refT), refT, refF);
    close(back.p, edit.p); sameTurn(back.q, edit.q);
    // a pure slide of the glove slides the wrist the same way (no turn: the palm gap is unchanged)
    const slid = { p: refF.p.clone().add(new THREE.Vector3(0.03, 0, 0)), q: refF.q.clone() };
    close(firstToThird(slid, refF, refT).p, refT.p.clone().add(new THREE.Vector3(0.03, 0, 0)));
  });
});

// ---------------------------------------------------------------------------
// End of gripTransfer.test.ts
// ---------------------------------------------------------------------------
