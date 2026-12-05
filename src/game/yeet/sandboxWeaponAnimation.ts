// ---------------------------------------------------------------------------
// sandboxWeaponAnimation.ts
// Purpose : Play the remaining low-poly weapon rigs from the game's actual shot and reload state.
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { WeaponAnimation, WeaponAnimationState } from "./gunModels";
import { smokeTexture } from "./rocketAnimation";

const PARTS = {
  shotgun: ["barrel_hinge", "moving_grip"], sniper: ["magazine_pivot", "moving_grip"],
  reaper: ["magazine_pivot", "moving_grip"], sakura: ["cylinder_pivot", "moving_grip"],
  axe: ["canister_pivot", "axe_rocket_pivot", "moving_grip", "canister_grip", "axe_grenade_muzzle"],
  grenade: ["pin_pivot", "handle_pivot", "moving_grip"],
} as const;
export type SandboxWeapon = keyof typeof PARTS;

const smooth = THREE.MathUtils.smoothstep;
const pulse = (u: number, a: number, b: number, c: number, d: number) => smooth(u, a, b) * (1 - smooth(u, c, d));
const axisY = new THREE.Vector3(0, 1, 0);
// The hand follows the rocket axis with the palm facing the round from underneath.
const rocketGloveRotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0),
));
const canisterAxis = new THREE.Vector3(-0.662, 0.749, 0).normalize();
const SHELL_PICKUP = 0.43;
const SHELLS_ABOVE = 0.70;
const SHELLS_SEATED = 0.80;
const SHOTGUN_CUES = [[0.075, "shotgun_break_open"], [SHELLS_SEATED, "shotgun_shell_seat"],
  [0.92, "shotgun_break_close"]] as const;

export function shotgunReloadPalmDown(progress: number): number {
  return pulse(progress, 0.39, 0.48, 0.81, 0.93);
}

export function shotgunHipReach(progress: number): number {
  return pulse(progress, 0.21, 0.36, 0.405, 0.49);
}
const shellHull = new THREE.CylinderGeometry(0.023, 0.023, 0.112, 10).rotateZ(Math.PI / 2);
const shellCap = new THREE.CylinderGeometry(0.024, 0.024, 0.036, 10).rotateZ(Math.PI / 2);
const shellRed = new THREE.MeshStandardMaterial({ color: 0xb23b45, roughness: 0.62 });
const shellBrass = new THREE.MeshStandardMaterial({ color: 0xc69a54, roughness: 0.38, metalness: 0.28 });
const fireVentGeometry = new THREE.ConeGeometry(0.074, 1, 7).translate(0, 0.5, 0);
const FLAME_DIRECTIONS = [new THREE.Vector3(0.38, -0.76, 0.52).normalize(), new THREE.Vector3(0.18, -0.76, -0.62).normalize()];
const upperFlameGeometry = fireVentGeometry.clone();
const jetPositions = upperFlameGeometry.getAttribute("position");
const jetColors = new Float32Array(jetPositions.count * 4);
for (let i = 0; i < jetPositions.count; i++) {
  const tip = jetPositions.getY(i);
  jetColors.set([1, 1 - 0.35 * tip, 1, 1 - tip * 0.99], i * 4);
}
upperFlameGeometry.setAttribute("color", new THREE.BufferAttribute(jetColors, 4));

export class SandboxWeaponAnimation implements WeaponAnimation {
  static canBind(model: THREE.Object3D, id: SandboxWeapon): boolean {
    return PARTS[id].every(name => model.getObjectByName(name));
  }

  private readonly parts = new Map<string, THREE.Object3D>();
  private readonly rest = new Map<string, THREE.Vector3>();
  private readonly hand = new THREE.Vector3();
  private readonly nextHand = new THREE.Vector3();
  private readonly shellHand = new THREE.Vector3();
  private readonly shells: THREE.Group[] = [];
  private readonly vents: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly smoke: THREE.Sprite[] = [];
  private upperJet: THREE.Group | null = null;
  private state: WeaponAnimationState = {};
  private shotAge = Infinity;
  private alternateAge = Infinity;
  private grenadeCookAtThrow = 0;
  private heardReload = 0;

  constructor(private readonly model: THREE.Object3D, private readonly id: SandboxWeapon) {
    for (const name of PARTS[id]) {
      const part = model.getObjectByName(name)!;
      this.parts.set(name, part);
      this.rest.set(name, part.position.clone());
    }
    if (id === "shotgun") for (let i = 0; i < 4; i++) {
      const shell = new THREE.Group();
      shell.name = i < 2 ? `spent_shell_${i + 1}` : `fresh_shell_${i - 1}`;
      const cap = new THREE.Mesh(shellCap, shellBrass);
      cap.position.x = 0.064;
      shell.add(new THREE.Mesh(shellHull, shellRed), cap);
      this.shells.push(shell);
      model.add(shell);
    }
    this.update(0, 0);
  }

  fire(): void {
    this.shotAge = 0;
    if (this.id === "grenade") this.grenadeCookAtThrow = this.state.grenadeCook ?? 0;
    if (this.id !== "axe" || this.vents.length) return;
    for (let i = 0; i < 4; i++) {
      const flame = new THREE.Mesh(fireVentGeometry, new THREE.MeshBasicMaterial({
        color: i % 2 ? 0xfc65b9 : 0xffa8df, transparent: true, depthWrite: false, toneMapped: false,
      }));
      flame.visible = false;
      flame.position.set(0.30 + i * 0.15, -0.091, i % 2 ? -0.085 : 0.085);
      flame.quaternion.setFromUnitVectors(axisY, FLAME_DIRECTIONS[i % 2]);
      this.vents.push(flame);
      this.model.add(flame);
    }
  }

  fireAlternate(): void {
    if (this.id !== "axe") return;
    this.alternateAge = 0;
    if (this.smoke.length) return;
    const jet = new THREE.Group();
    jet.name = "axe_upper_flame_jet";
    jet.visible = false;
    const sheath = new THREE.Mesh(upperFlameGeometry, new THREE.MeshBasicMaterial({
      color: 0xff309f, transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false, vertexColors: true,
    }));
    const core = new THREE.Mesh(upperFlameGeometry, new THREE.MeshBasicMaterial({
      color: 0xffc1ec, transparent: true, depthWrite: false, toneMapped: false, vertexColors: true,
    }));
    core.scale.set(0.50, 0.78, 0.50);
    core.position.y = 0.045;
    jet.add(sheath, core);
    this.part("axe_grenade_muzzle").add(jet);
    this.upperJet = jet;
    for (let i = 0; i < 12; i++) {
      const puff = new THREE.Sprite(new THREE.SpriteMaterial({
        map: smokeTexture(), color: 0xff7fc6, transparent: true, depthWrite: false, toneMapped: false,
      }));
      puff.visible = false;
      this.smoke.push(puff);
      this.model.add(puff);
    }
  }

  setState(state: WeaponAnimationState): void { this.state = state; }

  update(dt: number, reload: number, play?: (name: string) => void): void {
    switch (this.id) {
      case "shotgun": this.shotgun(reload, play); break;
      case "sniper":
      case "reaper": this.magazine(reload); break;
      case "sakura": this.cylinder(reload); break;
      case "axe": this.axe(reload); break;
      case "grenade": this.grenade(); break;
    }
    this.shotAge += dt;
    this.alternateAge += dt;
  }

  wantsSupportHand(reload: number): boolean {
    if (this.id === "grenade") return this.state.grenadeCook !== undefined && this.state.grenadeCook < 0.24;
    return reload > 0 || (this.state.alternateReload ?? 0) > 0;
  }

  guideSupportHand(reload: number, target: THREE.Vector3): void {
    const alternate = this.id === "axe" ? this.state.alternateReload ?? 0 : 0;
    if (this.id === "shotgun" && reload >= SHELLS_SEATED) {
      this.releaseShotgunHand(reload, target);
      return;
    }
    const reach = this.id === "grenade" ? pulse(this.cookTime(), 0, 0.05, 0.16, 0.24)
      : pulse(Math.max(reload, alternate), 0.025, 0.17, this.id === "shotgun" ? SHELLS_SEATED : 0.78, 0.97);
    if (reach > 0) {
      const grip = this.part(alternate > 0 ? "canister_grip" : "moving_grip");
      grip.getWorldPosition(this.hand);
      if (this.id === "shotgun") {
        const drop = pulse(reload, 0.21, 0.35, 0.82, 0.95);
        this.model.localToWorld(this.nextHand.set(0.01, -0.92, 0.46));
        this.hand.lerp(this.nextHand, drop);
        // The palm spans the bases of both fresh shells as they rise and seat together.
        const load = pulse(reload, 0.40, 0.49, SHELLS_SEATED, 0.92);
        this.hand.lerp(this.shotgunShellHold(), load);
      } else if (this.id === "axe" && alternate === 0) {
        const grab = pulse(reload, 0.13, 0.24, 0.77, 0.89);
        this.part("axe_rocket_pivot").localToWorld(this.nextHand.set(0.015, 0.025, 0.115));
        this.hand.lerp(this.nextHand, grab);
      }
      target.lerp(this.hand, reach);
    }
  }

  private shotgunShellHold(): THREE.Vector3 {
    this.shells[2].localToWorld(this.shellHand.set(0.11, 0.118, 0.068));
    this.shells[3].localToWorld(this.nextHand.set(0.11, 0.118, 0.068));
    return this.shellHand.lerp(this.nextHand, 0.5);
  }

  private releaseShotgunHand(reload: number, target: THREE.Vector3): void {
    const hand = this.model.worldToLocal(this.shotgunShellHold());
    // Clear the top of the breech, cross to its left, then drop below the barrel before returning to the grip.
    const out = smooth(reload, 0.845, 0.897);
    const down = smooth(reload, 0.897, 0.958);
    hand.y = THREE.MathUtils.lerp(THREE.MathUtils.lerp(hand.y, 0.52, smooth(reload, SHELLS_SEATED, 0.845)), -0.30, down);
    hand.z = THREE.MathUtils.lerp(hand.z, 0.55, out);
    hand.x = THREE.MathUtils.lerp(hand.x, -0.36, out);
    this.model.worldToLocal(target);
    const inward = smooth(reload, 0.958, 0.985);
    target.x = THREE.MathUtils.lerp(hand.x, target.x, inward);
    target.z = THREE.MathUtils.lerp(hand.z, target.z, inward);
    target.y = THREE.MathUtils.lerp(hand.y, target.y, smooth(reload, 0.985, 1));
    this.model.localToWorld(target);
  }

  supportHandRotation(reload: number, out: THREE.Quaternion): number {
    if (this.id !== "axe" || (this.state.alternateReload ?? 0) > 0) return 0;
    const grab = pulse(reload, 0.13, 0.24, 0.77, 0.89);
    if (grab > 0) this.part("axe_rocket_pivot").getWorldQuaternion(out).multiply(rocketGloveRotation);
    return grab;
  }

  reset(): void {
    this.state = {};
    this.shotAge = this.alternateAge = Infinity;
    this.grenadeCookAtThrow = 0;
    this.update(0, 0);
  }

  dispose(): void {
    for (const fx of [...this.vents, ...this.smoke]) {
      fx.material.dispose();
      fx.removeFromParent();
    }
    if (this.upperJet) {
      for (const jet of this.upperJet.children) (jet as THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>).material.dispose();
      this.upperJet.removeFromParent();
    }
  }

  private part(name: string): THREE.Object3D { return this.parts.get(name)!; }

  private shift(name: string, x: number, y: number, z: number): THREE.Object3D {
    const node = this.part(name), rest = this.rest.get(name)!;
    node.position.set(rest.x + x, rest.y + y, rest.z + z);
    return node;
  }

  private shotgun(u: number, play?: (name: string) => void): void {
    const hinge = this.part("barrel_hinge");
    hinge.rotation.z = 0.63 * pulse(u, 0.06, 0.23, 0.80, 0.96);
    if (u === 0) this.heardReload = 0;
    else if (u > this.heardReload) {
      for (const [phase, sound] of SHOTGUN_CUES) if (this.heardReload < phase && u >= phase) play?.(sound);
      this.heardReload = u;
    }
    for (const [i, shell] of this.shells.entries()) {
      const slot = i % 2, fresh = i >= 2;
      const start = fresh ? SHELL_PICKUP : 0.22 + slot * 0.035;
      const end = fresh ? SHELLS_SEATED : start + 0.30;
      shell.visible = u >= start && u < end;
      const chamberZ = slot ? 0.045 : -0.045;
      if (fresh) {
        const lift = smooth(u, SHELL_PICKUP, 0.64);
        const over = smooth(u, 0.64, SHELLS_ABOVE);
        const seat = Math.pow(THREE.MathUtils.clamp((u - SHELLS_ABOVE) / (SHELLS_SEATED - SHELLS_ABOVE), 0, 1), 1.7);
        const spread = slot ? 0.039 : -0.039;
        shell.position.set(
          THREE.MathUtils.lerp(0.075 + 0.14 * lift, 0.022, seat),
          THREE.MathUtils.lerp(-0.67 + 1.09 * lift, 0.078, seat),
          chamberZ + (0.60 - 0.51 * over + spread) * (1 - seat),
        );
        shell.rotation.set(0, 0, hinge.rotation.z + (0.12 + 0.37 * lift) * (1 - seat));
      } else {
        const travel = THREE.MathUtils.clamp((u - start) / (end - start), 0, 1);
        shell.position.set(0.022 + 0.27 * travel, 0.078 + travel * (1.95 - 1.25 * travel), chamberZ - (1.10 + slot * 0.16) * travel);
        shell.rotation.set(1.4 * travel, -2.5 * travel, hinge.rotation.z - 1.5 * travel);
      }
    }
  }

  private magazine(u: number): void {
    const travel = pulse(u, 0.12, 0.35, 0.47, 0.76);
    const mag = this.shift("magazine_pivot", 0.043 * travel, (this.id === "reaper" ? -0.41 : -0.36) * travel, 0.064 * travel);
    mag.rotation.z = 0.13 * travel;
    mag.visible = u < 0.36 || u >= 0.47;
  }

  private cylinder(u: number): void {
    const open = pulse(u, 0.08, 0.24, 0.74, 0.91);
    const cylinder = this.shift("cylinder_pivot", 0, -0.075 * open, 0.235 * open);
    cylinder.rotation.set(Math.PI * 4 * smooth(u, 0.24, 0.74), -0.28 * open, 0);
  }

  private axe(u: number): void {
    const n = this.state.alternateReload ?? 0;
    const approach = smooth(u, 0.17, 0.43), insert = smooth(u, 0.42, 0.79);
    const rocket = this.shift("axe_rocket_pivot", -0.60 + 0.13 * approach + 0.60 * insert, -0.27 * (1 - approach), 0.185 * (1 - approach));
    rocket.visible = u >= 0.17 && u < 0.79;
    rocket.rotation.z = -0.24 * (1 - approach);

    const out = smooth(n, 0.07, 0.29), away = smooth(n, 0.29, 0.44);
    const incoming = 1 - smooth(n, 0.48, 0.72), tighten = 1 - smooth(n, 0.72, 0.95);
    const leaving = n < 0.45;
    const lift = leaving ? 0.096 * out + 0.56 * away : 0.096 * tighten + 0.56 * incoming;
    const can = this.shift("canister_pivot", canisterAxis.x * lift + (leaving ? -0.32 * away : 0.21 * incoming),
      canisterAxis.y * lift, leaving ? -0.06 * away : 0.24 * incoming);
    can.quaternion.setFromAxisAngle(canisterAxis, Math.PI * 2 * (leaving ? out : -tighten));
    can.visible = n <= 0.44 || n >= 0.48;

    for (const [i, flame] of this.vents.entries()) {
      const power = pulse(this.shotAge - i * 0.008, 0, 0.032, 0.07, 0.25);
      flame.visible = power > 0;
      flame.scale.set(0.72, power * (0.62 + (i % 3) * 0.09), 0.72);
      flame.material.opacity = power;
    }
    if (this.upperJet) {
      const power = pulse(this.alternateAge, -0.015, 0.026, 0.055, 0.23);
      const width = 0.72 + power * 0.40;
      this.upperJet.visible = power > 0;
      this.upperJet.scale.set(width, power * 1.05, width);
    }
    for (const [i, puff] of this.smoke.entries()) {
      const phase = (this.alternateAge - i * 0.012) / 0.36;
      puff.visible = phase > 0 && phase < 1;
      if (!puff.visible) continue;
      const bearing = [-0.24, 2.64, 1.98][i % 3];
      const travel = (1 - (1 - phase) ** 2) * 0.64;
      puff.position.set(-0.06 + Math.cos(bearing) * travel, 0.135 + Math.sin(bearing) * travel, i % 2 ? 0.08 : -0.06);
      puff.scale.set(0.16 + phase * 0.43, 0.10 + phase * 0.30, 1);
      puff.material.opacity = smooth(phase, 0, 0.12) * (1 - phase) * 0.85;
      puff.material.rotation = bearing;
    }
  }

  private cookTime(): number { return this.state.grenadeCook ?? this.grenadeCookAtThrow + this.shotAge; }

  private grenade(): void {
    const holding = this.state.grenadeCook !== undefined;
    const time = this.cookTime();
    const pull = smooth(time, 0, 0.12);
    const toss = smooth(time, 0.10, 0.24);
    const flying = this.shotAge < 0.38;
    const primed = holding || flying;
    const pin = this.shift("pin_pivot", primed ? -0.19 * pull - 0.25 * toss : 0,
      primed ? 0.27 * pull + 0.24 * toss : 0, primed ? 0.43 * pull + 0.13 * toss : 0);
    pin.rotation.z = primed ? 0.38 * pull + 1.94 * toss : 0;
    pin.visible = !primed || time < 0.24;
    const flick = primed ? smooth(time, 0.12, 0.24) : 0;
    const lever = this.shift("handle_pivot", 0.28 * flick, 0.08 * flick, 0.10 * flick);
    lever.rotation.z = 2.0 * flick;
    lever.visible = !primed || time < 0.29;
  }
}
