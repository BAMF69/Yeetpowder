// ---------------------------------------------------------------------------
// magazineAnimation.ts
// Purpose : Sample the pistol and Gatling reloads and animate their firing parts.
//           The clips use the same named pivots in every model tier.
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { WeaponAnimation } from "./gunModels";

export type MagazineWeapon = "pistol" | "copter";

const MOTION = {
  pistol: { out: [0.12, 0.35], back: [0.48, 0.75], travel: [0.11, -0.43, 0.04], roll: 0.087 },
  copter: { out: [0.13, 0.34], back: [0.47, 0.80], travel: [0.027, -0.375, 0.1], roll: 0.26 },
} as const;
const SLIDE_TRAVEL = 0.23;
const COPTER_SPEED = 30;
const COPTER_CADENCE = 0.14;
const smooth = THREE.MathUtils.smoothstep;

export function magazineReloadPresentation(progress: number): number {
  return smooth(progress, 0.035, 0.20) * (1 - smooth(progress, 0.72, 0.99));
}

export function pistolReloadPalmUp(progress: number): number {
  return smooth(progress, 0.03, 0.15);
}

export class MagazineAnimation implements WeaponAnimation {
  static canBind(model: THREE.Object3D, id: MagazineWeapon): boolean {
    return ["magazine_pivot", "magazine_grip", id === "pistol" ? "slide_pivot" : "barrel_pivot"]
      .every(name => model.getObjectByName(name));
  }

  private readonly magazine: THREE.Object3D;
  private readonly socket: THREE.Object3D;
  private readonly firingPart: THREE.Object3D;
  private readonly seated: THREE.Vector3;
  private readonly hand = new THREE.Vector3();
  private shotAge = Infinity;
  private spin = 0;
  private speed = 0;

  constructor(model: THREE.Object3D, private readonly id: MagazineWeapon) {
    this.magazine = model.getObjectByName("magazine_pivot")!;
    this.socket = model.getObjectByName("magazine_grip")!;
    this.firingPart = model.getObjectByName(id === "pistol" ? "slide_pivot" : "barrel_pivot")!;
    this.seated = this.magazine.position.clone();
  }

  fire(): void { this.shotAge = 0; }

  update(dt: number, reload: number, _play?: (name: string) => void, firing?: boolean): void {
    const motion = MOTION[this.id];
    const out = smooth(reload, motion.out[0], motion.out[1]);
    const back = smooth(reload, motion.back[0], motion.back[1]);
    const travel = out * (1 - back);
    this.magazine.position.set(this.seated.x + motion.travel[0] * travel,
      this.seated.y + motion.travel[1] * travel, this.seated.z + motion.travel[2] * travel);
    this.magazine.rotation.z = motion.roll * travel;
    this.magazine.visible = reload < motion.out[1] || reload >= motion.back[0];

    if (this.id === "pistol") {
      const shot = smooth(this.shotAge, 0, 0.022) * (1 - smooth(this.shotAge, 0.028, 0.13));
      const rack = smooth(reload, 0.76, 0.82) * (1 - smooth(reload, 0.84, 0.94));
      this.firingPart.position.x = SLIDE_TRAVEL * Math.max(shot, rack);
    } else {
      // Remote operatives infer a burst from consecutive shot events. The local view knows the trigger state.
      const active = firing || this.shotAge < COPTER_CADENCE;
      const goal = active && (reload === 0 || this.shotAge < 0.045) ? COPTER_SPEED : 0;
      this.speed = THREE.MathUtils.damp(this.speed, goal, goal ? 14 : 7, dt);
      this.spin = (this.spin + this.speed * dt) % (Math.PI * 2);
      this.firingPart.rotation.x = this.spin;
    }
    this.shotAge += dt;
  }

  wantsSupportHand(reload: number): boolean {
    return reload > 0 && (this.id !== "pistol" || reload < 0.89);
  }

  guideSupportHand(reload: number, target: THREE.Vector3): void {
    const release = this.id === "pistol" ? 0.89 : 0.98;
    const reach = smooth(reload, 0.01, 0.15) * (1 - smooth(reload, 0.75, release));
    if (reach > 0) target.lerp(this.socket.getWorldPosition(this.hand), reach);
  }

  reset(): void {
    this.shotAge = Infinity;
    this.speed = 0;
    this.update(0, 0, undefined, false);
  }
}
