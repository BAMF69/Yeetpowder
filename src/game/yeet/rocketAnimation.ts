// ---------------------------------------------------------------------------
// rocketAnimation.ts
// Purpose : Sample the launcher reload from the simulation clock and play the cosmetic firing response.
//           Both views use the same normalized timing and named pivots on their own model instance.
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { WeaponAnimation } from "./gunModels";

const NODES = ["rocket_port_right", "rocket_port_left", "rocket_round", "rocket_bay",
  "rocket_port_grip", "rocket_round_grip", "rocket_rear"] as const;
const AMMO_MESH = "rocket_ammo_mesh";
const AMMO_GIRTH = 1.30;

export function shapeRocketRound(model: THREE.Object3D): THREE.Object3D | undefined {
  const mesh = model.getObjectByName(AMMO_MESH);
  mesh?.scale.set(1, AMMO_GIRTH, AMMO_GIRTH); // X is length in the rig source.
  return mesh;
}

const RELOAD = {
  panel: [0.07, 0.28, 0.70, 0.92], approach: [0.28, 0.45], seat: [0.45, 0.70],
  under: [0.01, 0.075, 0.935, 0.99], outside: [0.075, 0.145, 0.86, 0.935],
  lift: [0.145, 0.23, 0.79, 0.86], grab: [0.27, 0.39, 0.65, 0.74],
  present: [0, 0.22, 0.75, 1],
  panelAngle: THREE.MathUtils.degToRad(128),
} as const;
const FIRE = { flap: [0, 0.10, 0.27, 0.55], leftAngle: THREE.MathUtils.degToRad(142) } as const;
const RELOAD_SOUNDS = [[0.16, "rocket_port_open"], [0.52, "rocket_round_seat"], [0.92, "rocket_port_latch"]] as const;
const EXHAUST = [
  { count: 12, delay: 0, spacing: 0.012, life: 0.25, spread: 0.31, speed: 1.12, scale: 0.63, opacity: 0.95 },
  { count: 12, delay: 0.08, spacing: 0.026, life: 0.65, spread: 0.17, speed: 0.85, scale: 0.68, opacity: 0.62 },
] as const;

const smooth = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
const pulse = (t: number, range: readonly [number, number, number, number]) =>
  smooth(t, range[0], range[1]) * (1 - smooth(t, range[2], range[3]));

export function rocketReloadPresentation(progress: number): number {
  return pulse(progress, RELOAD.present);
}

let smokeMap: THREE.DataTexture | undefined;
export function smokeTexture(): THREE.DataTexture {
  if (smokeMap) return smokeMap;
  const size = 48;
  const pixels = new Uint8Array(size * size * 4);
  const lobes = [[0, 0, 0.78], [-0.22, 0.09, 0.59], [0.25, 0.18, 0.54], [0.1, -0.25, 0.55]];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let clear = 1;
    for (const [dx, dy, radius] of lobes) {
      const d = Math.hypot(2 * x / (size - 1) - 1 - dx, 2 * y / (size - 1) - 1 - dy);
      clear *= 1 - 0.65 * (1 - smooth(d, 0, radius));
    }
    const i = (y * size + x) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
    pixels[i + 3] = Math.round(255 * (1 - clear));
  }
  smokeMap = new THREE.DataTexture(pixels, size, size);
  smokeMap.magFilter = smokeMap.minFilter = THREE.LinearFilter;
  smokeMap.needsUpdate = true;
  return smokeMap;
}

export class RocketAnimation implements WeaponAnimation {
  static canBind(model: THREE.Object3D): boolean {
    return NODES.every(name => model.getObjectByName(name)) && Boolean(model.getObjectByName(AMMO_MESH));
  }

  private readonly right: THREE.Object3D;
  private readonly left: THREE.Object3D;
  private readonly round: THREE.Object3D;
  private readonly bay: THREE.Object3D;
  private readonly portGrip: THREE.Object3D;
  private readonly roundGrip: THREE.Object3D;
  private readonly rear: THREE.Object3D;
  private readonly seated: THREE.Vector3;
  private readonly bayDepth: number;
  private readonly hand = new THREE.Vector3();
  private readonly ammoHand = new THREE.Vector3();
  private readonly exhaust: THREE.Sprite[][] = [];
  private shotAge = Infinity;
  private heardReload = 0;

  constructor(private readonly model: THREE.Object3D) {
    [this.right, this.left, this.round, this.bay, this.portGrip, this.roundGrip, this.rear] =
      NODES.map(name => model.getObjectByName(name)!) as [THREE.Object3D, THREE.Object3D, THREE.Object3D,
        THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D];
    this.seated = this.round.position.clone();
    this.seated.z *= -1;
    this.bayDepth = this.bay.scale.z;
    this.left.add(this.portGrip);
    this.portGrip.position.z *= -1;
    shapeRocketRound(model);
    this.roundGrip.position.y *= AMMO_GIRTH;
    this.roundGrip.position.z *= -AMMO_GIRTH;
    this.update(0, 0);
  }

  fire(): void {
    this.shotAge = 0;
    if (this.exhaust.length) return;
    for (const [index, layer] of EXHAUST.entries()) {
      const puffs = Array.from({ length: layer.count }, () => new THREE.Sprite(new THREE.SpriteMaterial({
        map: smokeTexture(), color: index === 0 ? 0xffa1d1 : 0xf669b8, depthWrite: false, toneMapped: false,
        transparent: true,
      })));
      for (const puff of puffs) puff.visible = false;
      this.rear.add(...puffs);
      this.exhaust.push(puffs);
    }
  }

  update(dt: number, reload: number, play?: (name: string) => void): void {
    if (reload === 0) this.heardReload = 0;
    else if (reload > this.heardReload) {
      for (const [phase, sound] of RELOAD_SOUNDS) if (this.heardReload < phase && reload >= phase) play?.(sound);
      this.heardReload = reload;
    }
    const flap = pulse(this.shotAge, FIRE.flap);
    const open = pulse(reload, RELOAD.panel);
    // Source +Z is the player's left. Loading only opens that port, while firing flaps both.
    this.right.rotation.x = RELOAD.panelAngle * flap;
    this.left.rotation.x = -Math.max(RELOAD.panelAngle * open, FIRE.leftAngle * flap);
    this.bay.visible = Math.max(open, flap) > 0.17;
    this.bay.scale.z = open > 0 ? -this.bayDepth : this.bayDepth;
    const approach = smooth(reload, ...RELOAD.approach);
    const seat = smooth(reload, ...RELOAD.seat);
    this.round.visible = reload >= RELOAD.approach[0] && reload < RELOAD.seat[1];
    this.round.position.set(
      this.seated.x + 0.27 * (1 - approach),
      this.seated.y + 0.13 * (1 - approach) + 0.018 * (1 - seat),
      this.seated.z + 0.72 - 0.41 * approach - 0.31 * seat,
    );
    this.round.rotation.set(0, -0.62 * (1 - approach) + 0.11 * (1 - seat), 0.48 * (1 - approach));

    for (const [layerIndex, puffs] of this.exhaust.entries()) {
      const layer = EXHAUST[layerIndex];
      for (const [i, puff] of puffs.entries()) {
        const phase = (this.shotAge - layer.delay - i * layer.spacing) / layer.life;
        puff.visible = phase > 0 && phase < 1;
        if (!puff.visible) continue;
        const travel = 1 - (1 - phase) ** 2;
        const size = 0.15 + phase * layer.scale;
        const spread = layer.spread * travel;
        puff.position.set(travel * (layer.speed + 0.09 * (i % 4)),
          spread * Math.sin(i * 2.4) + 0.20 * phase, spread * Math.cos(i * 2.4));
        puff.scale.set(size * 1.3, size * 0.73, 1);
        puff.material.opacity = Math.min(1, phase * 16) * (1 - phase) ** 1.3 * layer.opacity;
        puff.material.rotation = i * 0.84 + phase * 0.42;
      }
    }
    this.shotAge += dt;
  }

  /** Load from outside the left port while the firing hand stays on the rear grip. */
  guideSupportHand(reload: number, target: THREE.Vector3): void {
    const under = pulse(reload, RELOAD.under);
    if (under === 0) return;
    this.portGrip.getWorldPosition(this.hand);
    this.roundGrip.getWorldPosition(this.ammoHand);
    this.hand.lerp(this.ammoHand, pulse(reload, RELOAD.grab));
    this.model.worldToLocal(this.hand);
    this.model.worldToLocal(target);
    const outside = pulse(reload, RELOAD.outside);
    const lift = pulse(reload, RELOAD.lift);
    target.x = THREE.MathUtils.lerp(target.x, this.hand.x, outside);
    target.z = THREE.MathUtils.lerp(target.z, Math.max(this.hand.z + 0.055, 0.35), outside);
    const lowered = THREE.MathUtils.lerp(target.y, Math.min(target.y, -0.49), under);
    target.y = THREE.MathUtils.lerp(lowered, this.hand.y, lift);
    this.model.localToWorld(target);
  }

  reset(): void {
    this.shotAge = Infinity;
    this.update(0, 0);
  }

  dispose(): void {
    for (const puffs of this.exhaust) for (const puff of puffs) {
      puff.removeFromParent();
      puff.material.dispose();
    }
  }
}
