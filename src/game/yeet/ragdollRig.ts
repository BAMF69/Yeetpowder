// ---------------------------------------------------------------------------
// ragdollRig.ts
// Purpose : Glue between the ragdoll-lite springs (core/yeet/ragdoll.ts) and an operative's joints. It reads how the
//           figure's root actually moved since last frame (velocity change, spin), so no world has to pass physics
//           in: whatever moves the operative (the sim, prediction, a replay) drives the flop the same way.
// Usage   : const rig = new RagdollRig(root, { head, shoulderL: armL.shoulder, ... });
//           each frame: rig.remove(); <pose the figure>; rig.apply(dt, weight)
// Notes   : remove() takes last frame's swing back off before the pose eases its joints, so eased joints never
//           drift toward the swing. Joints a two-bone solve overwrites (gun arms) just get overwritten. A jump of
//           more than TELEPORT metres in one frame (respawn, replay cut) restarts the tracking instead of reading
//           as a launch. Debug: `?noragdoll` turns it off; window.__ragdoll holds the last rig's weight and inputs.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { Ragdoll, RAGDOLL_JOINTS, type RagdollJoint, type V3 } from "../../core/yeet/ragdoll";
import { TUNING } from "../../core/yeet/tuning";

const TELEPORT = 4;
const disabledByUrl = typeof location !== "undefined" && new URLSearchParams(location.search).has("noragdoll");

const tmpP = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpW = new THREE.Vector3();
const inv = new THREE.Quaternion();
const dq = new THREE.Quaternion();

export class RagdollRig {
  private ragdoll = new Ragdoll(disabledByUrl ? { ...TUNING.ragdoll, enabled: false } : TUNING.ragdoll);
  private applied = new Map<RagdollJoint, { x: number; z: number }>();
  private lastP = new THREE.Vector3();
  private lastQ = new THREE.Quaternion();
  private lastV = new THREE.Vector3();
  private lastW = new THREE.Vector3();
  private tracking = false;
  /** Off: the figure keeps its plain pose (the comparison preview's left figure). */
  enabled = true;

  constructor(private root: THREE.Object3D, private joints: Record<RagdollJoint, THREE.Object3D>) {}

  /** Takes last frame's swing back off the joints (call before posing). */
  remove(): void {
    for (const [name, o] of this.applied) {
      const j = this.joints[name];
      j.rotation.x -= o.x;
      j.rotation.z -= o.z;
    }
    this.applied.clear();
  }

  /** Measures the root's motion, steps the springs and adds the swing to the joints (call after posing). */
  apply(dt: number, weight: number): void {
    if (!this.enabled) { this.tracking = false; return; }
    if (dt <= 0) { this.swing(); return; } // time stands still (a replay's last frame): hold the swing, do not drop it
    this.root.getWorldPosition(tmpP);
    this.root.getWorldQuaternion(tmpQ);
    if (!this.tracking || tmpP.distanceTo(this.lastP) > TELEPORT) {
      this.lastP.copy(tmpP); this.lastQ.copy(tmpQ); this.lastV.set(0, 0, 0); this.lastW.set(0, 0, 0);
      this.tracking = true;
      this.ragdoll.reset();
      return;
    }
    // world velocity and its change; felt kick = gravity*dt - dv (zero in free fall)
    tmpV.copy(tmpP).sub(this.lastP).divideScalar(dt);
    const kickW = new THREE.Vector3(0, -TUNING.gravity * dt, 0).sub(tmpV.clone().sub(this.lastV));
    // angular velocity from the change of orientation
    dq.copy(tmpQ).multiply(inv.copy(this.lastQ).invert());
    if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
    const angle = 2 * Math.acos(Math.min(1, dq.w));
    const s = Math.sqrt(Math.max(1e-12, 1 - dq.w * dq.w));
    tmpW.set(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(angle / dt);
    const spinKickW = tmpW.clone().sub(this.lastW);
    this.lastP.copy(tmpP); this.lastQ.copy(tmpQ); this.lastV.copy(tmpV); this.lastW.copy(tmpW);
    // into the body's frame
    inv.copy(tmpQ).invert();
    const body = (v: THREE.Vector3): V3 => { v.applyQuaternion(inv); return [v.x, v.y, v.z]; };
    const input = { weight, kick: body(kickW), spin: body(tmpW.clone()), spinKick: body(spinKickW) };
    this.ragdoll.step(dt, input);
    this.swing();
    if (typeof window !== "undefined") (window as unknown as { __ragdoll?: unknown }).__ragdoll = { ...input, blend: this.ragdoll.weight };
  }

  /** Adds the springs' current swing to the joints. */
  private swing(): void {
    for (const name of RAGDOLL_JOINTS) {
      const o = this.ragdoll.offset(name);
      if (o.x === 0 && o.z === 0) continue;
      const j = this.joints[name];
      j.rotation.x += o.x;
      j.rotation.z += o.z;
      this.applied.set(name, o);
    }
  }
}

// ---------------------------------------------------------------------------
// End of ragdollRig.ts
// ---------------------------------------------------------------------------
