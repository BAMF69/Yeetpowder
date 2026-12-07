// ---------------------------------------------------------------------------
// fingerCurl.ts
// Purpose : Closes a flat first-person hand round the gun. The operator rigs have no finger bones, so a model made
//           with straight fingers held them straight and its support hand read as resting beside the gun (Viking,
//           Ninja, Alien, Black Widow). This bends the hand's vertices past the knuckles toward the palm, once per
//           model, on a copy of the geometry (third person and other viewmodels keep the model's own hand).
// Usage   : geometry = curlFingers(mesh, geometry, hand, forearm, root)   // in bind pose; operatorArt says who
// Notes   : Frame as firstPersonSkin.ts's Arm: fingers carry on from the forearm, the back of the hand faces up in the
//           bind pose. The bend is an arc of constant radius, then straight, so the fingers keep their length.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-07
// ---------------------------------------------------------------------------
import * as THREE from "three";

export const FINGER_CURL = {
  /** The knuckles, as a share of the hand's length from the wrist. */
  knuckle: 0.46,
  /** The share of the hand's length the bend is spread over. */
  bend: 0.32,
  /** How far the fingertips turn toward the palm (rad). */
  angle: 1.75,
};

/** A point `along` the fingers and `up` from the back of the hand, after the bend; angle is how far it turned. */
export function curlPoint(along: number, up: number, knuckle: number, length: number, angle: number): { along: number; up: number; angle: number } {
  if (along <= knuckle || length <= 0 || angle <= 0) return { along, up, angle: 0 };
  const radius = length / angle;
  const arc = Math.min(along - knuckle, length);
  const turned = arc / radius, rest = along - knuckle - arc;
  const sin = Math.sin(turned), cos = Math.cos(turned);
  return { along: knuckle + (radius + up) * sin + rest * cos, up: -radius + (radius + up) * cos - rest * sin, angle: turned };
}

/** A copy of `geometry` with the fingers weighted to `hand` curled, or `geometry` itself when there are none. */
export function curlFingers(mesh: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, hand: THREE.Bone, forearm: THREE.Bone,
  root: THREE.Object3D): THREE.BufferGeometry {
  const handIndex = mesh.skeleton.bones.indexOf(hand);
  if (handIndex < 0) return geometry;
  const toModel = new THREE.Matrix4().copy(root.matrixWorld).invert()
    .multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse)
    .multiply(hand.matrixWorld).multiply(mesh.skeleton.boneInverses[handIndex]).multiply(mesh.bindMatrix);
  const fromModel = toModel.clone().invert();
  const inRoot = (o: THREE.Object3D) => root.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
  const wrist = inRoot(hand);
  const fingers = wrist.clone().sub(inRoot(forearm)).normalize();
  const back = new THREE.Vector3(0, 1, 0).addScaledVector(fingers, -fingers.y).normalize();

  const position = geometry.getAttribute("position"), normal = geometry.getAttribute("normal");
  const skinIndex = geometry.getAttribute("skinIndex"), skinWeight = geometry.getAttribute("skinWeight");
  const held: number[] = [];
  const p = new THREE.Vector3();
  let length = 0;
  for (let v = 0; v < position.count; v++) {
    let w = 0;
    for (let k = 0; k < skinIndex.itemSize; k++) if (skinIndex.getComponent(v, k) === handIndex) w += skinWeight.getComponent(v, k);
    if (w < 0.5) continue;
    held.push(v);
    length = Math.max(length, p.fromBufferAttribute(position, v).applyMatrix4(toModel).sub(wrist).dot(fingers));
  }
  if (!held.length || length <= 0) return geometry;

  const outPosition = new Float32Array(position.count * 3), outNormal = normal ? new Float32Array(position.count * 3) : null;
  for (let v = 0; v < position.count; v++) {
    p.fromBufferAttribute(position, v).toArray(outPosition, v * 3);
    if (outNormal) p.fromBufferAttribute(normal, v).toArray(outNormal, v * 3);
  }
  const side = new THREE.Vector3().crossVectors(fingers, back);
  const turn = new THREE.Quaternion(), n = new THREE.Vector3(), rel = new THREE.Vector3();
  const rotation = new THREE.Matrix3().setFromMatrix4(toModel), back3 = rotation.clone().invert();
  for (const v of held) {
    rel.fromBufferAttribute(position, v).applyMatrix4(toModel).sub(wrist);
    const along = rel.dot(fingers), up = rel.dot(back), across = rel.dot(side);
    const bent = curlPoint(along, up, length * FINGER_CURL.knuckle, length * FINGER_CURL.bend, FINGER_CURL.angle);
    if (!bent.angle) continue;
    p.copy(wrist).addScaledVector(fingers, bent.along).addScaledVector(back, bent.up).addScaledVector(side, across)
      .applyMatrix4(fromModel).toArray(outPosition, v * 3);
    if (outNormal) {
      turn.setFromAxisAngle(side, -bent.angle);
      n.fromBufferAttribute(normal, v).applyMatrix3(rotation).applyQuaternion(turn).applyMatrix3(back3).normalize().toArray(outNormal, v * 3);
    }
  }
  const out = geometry.clone();
  out.setAttribute("position", new THREE.BufferAttribute(outPosition, 3));
  if (outNormal) out.setAttribute("normal", new THREE.BufferAttribute(outNormal, 3));
  out.deleteAttribute("tangent"); // none in these models; a stale one would light the bent fingers wrongly
  out.boundingSphere = geometry.boundingSphere?.clone() ?? null;
  return out;
}

// ---------------------------------------------------------------------------
// End of fingerCurl.ts
// ---------------------------------------------------------------------------
