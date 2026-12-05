import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { RocketAnimation } from "../src/game/yeet/rocketAnimation";

function rig() {
  const model = new THREE.Group();
  const joint = (name: string, parent: THREE.Object3D = model) => {
    const node = new THREE.Group();
    node.name = `rocket_${name}`;
    parent.add(node);
    return node;
  };
  const right = joint("port_right");
  const left = joint("port_left");
  const ammo = joint("round");
  const ammoMesh = joint("ammo_mesh", ammo);
  const bay = joint("bay");
  const panelGrip = joint("port_grip", right);
  const ammoGrip = joint("round_grip", ammo);
  panelGrip.position.y = -0.2;
  ammoGrip.position.y = -0.06;
  const rear = joint("rear");
  return { model, right, left, ammo, ammoMesh, bay, panelGrip, ammoGrip, rear, animation: new RocketAnimation(model) };
}

describe("Rocket Animation", () => {
  it("opens just the left side, guides the support hand around that port, and resets", () => {
    const { animation, model, right, left, ammo, bay, panelGrip, ammoGrip } = rig();
    expect(RocketAnimation.canBind(model)).toBe(true);
    animation.update(0, 0.23);
    expect(right.rotation.x).toBeCloseTo(0);
    expect(left.rotation.x).toBeLessThan(-1);
    expect(ammo.visible).toBe(false);
    const target = new THREE.Vector3(1, 0, 0);
    animation.guideSupportHand(0.23, target);
    const panelContact = panelGrip.getWorldPosition(new THREE.Vector3());
    expect(target.x).toBeCloseTo(panelContact.x);
    expect(target.y).toBeCloseTo(panelContact.y);
    expect(target.z).toBeGreaterThanOrEqual(0.35);

    animation.update(0, 0.52);
    expect(bay.visible).toBe(true);
    expect(ammo.visible).toBe(true);
    expect(ammo.position.z).toBeGreaterThan(0);
    animation.guideSupportHand(0.52, target);
    const ammoContact = ammoGrip.getWorldPosition(new THREE.Vector3());
    expect(target.x).toBeCloseTo(ammoContact.x);
    expect(target.y).toBeCloseTo(ammoContact.y);
    expect(target.z).toBeGreaterThan(ammoContact.z);

    animation.reset();
    expect(right.rotation.x).toBe(0);
    expect(left.rotation.x).toBeCloseTo(0);
    expect(ammo.visible).toBe(false);
    expect(bay.visible).toBe(false);
  });

  it("flares both sides and keeps the drifting exhaust after the initial blast", () => {
    const { animation, right, left, rear } = rig();
    animation.fire();
    animation.update(0.12, 0);
    animation.update(0.42, 0);
    expect(right.rotation.x).toBeGreaterThan(1);
    expect(left.rotation.x).toBeLessThan(-1);
    expect(rear.children[0]?.visible).toBe(true);

    animation.update(0, 0);
    expect(rear.children[0]?.visible).toBe(false);
    expect(rear.children.slice(12).some(node => node.visible)).toBe(true);
    animation.reset();
    expect(rear.children.some(node => node.visible)).toBe(false);
    animation.dispose();
    expect(rear.children).toHaveLength(0);
  });

  it("widens the round and plays each reload sound once at its animation beat", () => {
    const { animation, ammoMesh } = rig();
    expect(ammoMesh.scale.toArray()).toEqual([1, 1.3, 1.3]);
    const sounds: string[] = [];
    const play = (sound: string) => { sounds.push(sound); };
    for (const progress of [0.15, 0.17, 0.51, 0.53, 0.49, 0.54, 0.93]) animation.update(0, progress, play);
    expect(sounds).toEqual(["rocket_port_open", "rocket_round_seat", "rocket_port_latch"]);
    animation.reset();
    animation.update(0, 0.17, play);
    expect(sounds.at(-1)).toBe("rocket_port_open");
  });
});
