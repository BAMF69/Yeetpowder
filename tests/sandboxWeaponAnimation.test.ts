import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SandboxWeaponAnimation } from "../src/game/yeet/sandboxWeaponAnimation";

function rig(...names: string[]): THREE.Group {
  const root = new THREE.Group();
  for (const name of names) {
    const node = new THREE.Group();
    node.name = name;
    root.add(node);
  }
  return root;
}

describe("sandbox weapon animation", () => {
  it("ejects the Boomstick shells high and right, then seats the replacement pair together", () => {
    const model = rig("barrel_hinge", "moving_grip");
    const animation = new SandboxWeaponAnimation(model, "shotgun");
    const sounds: string[] = [];
    const play = (cue: string) => { sounds.push(cue); };
    animation.update(0, 0.07, play);
    expect(sounds).toEqual([]);
    animation.update(0, 0.08, play);
    expect(model.getObjectByName("barrel_hinge")!.rotation.z).toBeGreaterThan(0);
    expect(sounds).toEqual(["shotgun_break_open"]);
    animation.update(0, 0.38, play);
    const spent = model.getObjectByName("spent_shell_1")!;
    expect(spent.visible).toBe(true);
    expect(spent.position.y).toBeGreaterThan(0.6);
    expect(spent.position.z).toBeLessThan(-0.5);
    const shells = [model.getObjectByName("fresh_shell_1")!, model.getObjectByName("fresh_shell_2")!];
    animation.update(0, 0.49, play);
    expect(shells.every((shell) => shell.visible && shell.position.y < 0)).toBe(true);
    animation.update(0, 0.70, play);
    expect(shells.every((shell) => shell.visible && shell.position.y > 0.4)).toBe(true);
    animation.update(0, 0.85, play);
    const hand = new THREE.Vector3(-0.44, 0, 0);
    animation.guideSupportHand(0.85, hand);
    expect(hand.y).toBeGreaterThan(0.45);
    animation.update(0, 0.93, play);
    animation.guideSupportHand(0.93, hand);
    expect(hand.z).toBeGreaterThan(0.5);
    expect(sounds).toEqual(["shotgun_break_open", "shotgun_shell_seat", "shotgun_break_close"]);
  });

  it("removes the pin and lever while held, keeps them off through release, and restores the new grenade", () => {
    const model = rig("pin_pivot", "handle_pivot", "moving_grip");
    const animation = new SandboxWeaponAnimation(model, "grenade");
    const pin = model.getObjectByName("pin_pivot")!, handle = model.getObjectByName("handle_pivot")!;
    animation.setState({ grenadeCook: 0.20 });
    animation.update(0, 0);
    expect(pin.position.length()).toBeGreaterThan(0);
    expect(handle.rotation.z).toBeGreaterThan(0);
    animation.setState({ grenadeCook: 0.34 });
    animation.update(0, 0);
    expect([pin.visible, handle.visible]).toEqual([false, false]);
    animation.fire();
    animation.setState({});
    animation.update(0, 0);
    expect([pin.visible, handle.visible]).toEqual([false, false]);
    animation.reset();
    expect([pin.visible, handle.visible]).toEqual([true, true]);
  });

  it("fires the grenade slash jet from the top port and lets it die out", () => {
    const model = rig("canister_pivot", "axe_rocket_pivot", "moving_grip", "canister_grip", "axe_grenade_muzzle");
    const port = model.getObjectByName("axe_grenade_muzzle")!;
    const animation = new SandboxWeaponAnimation(model, "axe");
    animation.fireAlternate();
    animation.update(0.04, 0);
    animation.update(0, 0);
    const jet = port.getObjectByName("axe_upper_flame_jet")!;
    expect(jet.visible).toBe(true);
    expect(jet.scale.y).toBeGreaterThan(0.9);
    animation.update(0.3, 0);
    animation.update(0, 0);
    expect(jet.visible).toBe(false);
  });
});
