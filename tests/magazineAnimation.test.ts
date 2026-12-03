import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { MagazineAnimation, type MagazineWeapon } from "../src/game/yeet/magazineAnimation";

function rig(id: MagazineWeapon) {
  const model = new THREE.Group();
  const magazine = new THREE.Group();
  const hand = new THREE.Group();
  const firingPart = new THREE.Group();
  magazine.name = "magazine_pivot";
  hand.name = "magazine_grip";
  firingPart.name = id === "pistol" ? "slide_pivot" : "barrel_pivot";
  magazine.add(hand);
  model.add(magazine, firingPart);
  return { animation: new MagazineAnimation(model, id), magazine, firingPart };
}

describe("pistol and Gatling animation", () => {
  it("cycles the slide on a shot and parks the magazine when a reload is interrupted", () => {
    const { animation, magazine, firingPart } = rig("pistol");
    animation.fire();
    animation.update(0.022, 0);
    animation.update(0, 0);
    expect(firingPart.position.x).toBeGreaterThan(0.20);
    animation.update(0.2, 0.40);
    expect(magazine.visible).toBe(false);
    animation.update(0, 0.61);
    expect(magazine.visible).toBe(true);
    expect(magazine.position.y).toBeLessThan(0);
    animation.reset();
    expect(magazine.position.y).toBe(0);
    expect(firingPart.position.x).toBe(0);
  });

  it("spins up on burst events and coasts down while the Gatling reloads", () => {
    const { animation, magazine, firingPart } = rig("copter");
    animation.fire();
    animation.update(0.04, 0);
    const angle = firingPart.rotation.x;
    animation.update(0.04, 0.25);
    expect(firingPart.rotation.x).toBeGreaterThan(angle);
    expect(magazine.position.y).toBeLessThan(0);
    animation.reset();
    expect(magazine.position.y).toBe(0);
    const stopped = firingPart.rotation.x;
    animation.update(0.05, 0, undefined, false);
    expect(firingPart.rotation.x).toBe(stopped);
  });
});
