import { describe, expect, it } from "vitest";
import { sandboxLevel } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim, type YeetInput } from "../src/core/yeet/sim";
import { QuickTutorial, tutorialLevel, TUTORIAL_PAD } from "../src/core/yeet/tutorial";
import { TUTORIAL_BOARDS, TUTORIAL_DUMMY, TUTORIAL_HEALTH_PICKUP } from "../src/core/yeet/tutorialLayout";
import { TUNING, type WeaponId } from "../src/core/yeet/tuning";
import type { Vec3 } from "../src/core/yeet/vec";

function run() {
  const sim = new YeetSim(TUNING, tutorialLevel());
  const guide = new QuickTutorial(sim);
  function tick(input: Partial<YeetInput> = {}) {
    const { onGround, pos, pitch } = sim.player;
    const before = { onGround, pitch, pos: { ...pos } };
    const events = sim.step({ ...NO_INPUT, ...input });
    const resolved = { pos: { ...sim.player.pos }, weapon: sim.player.weapon };
    const scripted = guide.observe(events, before) ?? [];
    expect(sim.player.pos).toEqual(resolved.pos);
    expect(sim.player.weapon).toBe(resolved.weapon);
    return [...events, ...scripted];
  }
  function wait(steps: number, input: Partial<YeetInput> = {}) {
    for (let i = 0; i < steps; i++) tick(input);
  }
  function place(pos: Vec3, yaw = 0, pitch = 0) {
    Object.assign(sim.player, { pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, spin: 0, yaw, pitch, onGround: true, stun: 0 });
  }
  function equip(weapon: WeaponId) {
    tick({ select: TUNING.weaponOrder.indexOf(weapon) });
    wait(180);
    expect(sim.player.weapon).toBe(weapon);
  }
  function aimAt(target: Vec3) {
    const eye = sim.eye();
    const x = target.x - eye.x, y = target.y - eye.y, z = target.z - eye.z;
    sim.player.yaw = Math.atan2(-x, -z);
    sim.player.pitch = Math.atan2(y, Math.hypot(x, z));
  }
  function shootBoard(aiming = false) {
    aimAt(guide.board.center);
    tick({ firePressed: true, aiming });
  }
  function approachBoard(y = 0) {
    const { center, yaw } = guide.board;
    place({ x: center.x + Math.sin(yaw) * 3, y, z: center.z + Math.cos(yaw) * 3 });
  }
  return { sim, guide, tick, wait, place, equip, aimAt, shootBoard, approachBoard };
}

describe("Quick Tutorial", () => {
  it("uses fixed signs, unlocks the Boomstick and waits for a manual launch and dummy shot", () => {
    const { sim, guide, tick, wait, place, equip, aimAt, shootBoard, approachBoard } = run();
    expect(sim.player.owned).toEqual(["pistol"]);
    const intro = guide.board;
    sim.player.yaw += Math.PI;
    tick({ firePressed: true });
    expect(guide.step).toBe("intro");
    expect(guide.board).toBe(intro);
    wait(55);
    approachBoard();
    shootBoard();
    expect(guide.board).toBe(TUTORIAL_BOARDS.pistol);
    wait(55);
    approachBoard();
    shootBoard(true);
    expect(guide.step).toBe("pistol");
    wait(55);
    approachBoard();
    shootBoard();
    expect(guide.board).toBe(TUTORIAL_BOARDS["pistol-aim"]);
    wait(55);
    approachBoard();
    shootBoard(true);
    expect(guide.step).toBe("launch");
    expect(sim.player.owned).toEqual(["pistol", "shotgun"]);
    expect(sim.player.weapon).toBe("pistol");
    expect(guide.shootBoard).toBe(false);
    equip("shotgun");
    place(TUTORIAL_PAD, -Math.PI / 2, -Math.PI * 0.42);
    tick({ firePressed: true });
    for (let i = 0; i < 420 && guide.step === "launch"; i++) tick();
    expect(guide.step).toBe("dummy");
    expect(sim.player.pos.y).toBe(5);
    place({ x: -12.8, y: 5, z: TUTORIAL_DUMMY.z });
    aimAt({ ...TUTORIAL_DUMMY, y: TUTORIAL_DUMMY.y + 0.9 });
    tick({ firePressed: true });
    for (let i = 0; i < 240 && guide.step === "dummy"; i++) tick();
    expect(guide.step).toBe("walls");
    expect(guide.ledgeCleared).toBe(true);
    for (const next of ["feet", "recovery", "recovery-demo"]) {
      wait(180);
      const pos = { ...sim.player.pos };
      guide.resetDrill();
      expect(sim.player.pos).toEqual(pos);
      expect(sim.player.weapon).toBe("shotgun");
      approachBoard(5);
      shootBoard(true);
      expect(guide.step).toBe(next);
    }
    place({ x: -14, y: 5, z: -15.5 });
    expect(guide.takeRecoveryDemo()).toBe(true);
    sim.startTumble([], "hit");
    wait(550);
    expect(guide.step).toBe("sakura-lunge");
    expect(sim.player.owned).toEqual(["pistol", "shotgun", "sakura"]);
  });

  it("teaches lunge, combo, last-round finisher, chained dash and Ultraslash in order", () => {
    const { sim, guide, tick, wait, place, equip } = run();
    guide.startStep("sakura-lunge");
    expect(sim.player.weapon).toBe("pistol");
    equip("sakura");
    place({ x: 11, y: 0, z: 10 });
    tick({ slash: true });
    tick({ firePressed: true });
    expect(guide.step).toBe("sakura-combo");
    wait(90);
    tick({ slash: true });
    tick({ firePressed: true });
    expect(guide.step).toBe("sakura-combo");
    const pos = { ...sim.player.pos };
    guide.resetDrill();
    expect(sim.player.pos).toEqual(pos);
    expect(sim.player.weapon).toBe("sakura");
    tick({ slash: true });
    tick({ firePressed: true });
    expect(guide.step).toBe("sakura-combo");
    wait(16);
    tick({ slash: true });
    tick({ firePressed: true });
    expect(guide.step).toBe("sakura-finisher");
    wait(120);
    expect(sim.player.mag.sakura).toBe(1);
    place({ x: 7.2, y: 0, z: 14 }, -Math.PI / 2);
    tick({ firePressed: true });
    expect(guide.step).toBe("sakura-dash");
    wait(330);
    place({ x: -9, y: 0, z: 13 }, -Math.PI / 2);
    tick({ slash: true, slashHeld: true });
    wait(27, { slashHeld: true });
    expect(sim.player.stance).toBe(true);
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("sakura-dash");
    wait(60, { slashHeld: true });
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("sakura-ultra");
    tick();
    expect(guide.step).toBe("reaper-flip");
    expect(sim.player.weapon).toBe("sakura");
  });

  it("uses resolved Reap, Yeetreap, rocket jump and grenade slash without changing selection", () => {
    const { sim, guide, tick, wait, place, equip } = run();
    guide.startStep("reaper-flip");
    equip("reaper");
    place({ x: -13, y: 0, z: 11 }, 0, -1.25);
    tick({ firePressed: true });
    tick({ slash: true });
    expect(guide.step).toBe("reaper-hook");
    wait(250);
    place({ x: -15.1, y: 0, z: 14 }, -Math.PI / 2);
    tick({ slash: true, slashHeld: true });
    wait(28, { slashHeld: true });
    expect(sim.player.hook).toBe(0);
    const start = sim.dummies[0].pos.x;
    wait(24, { slashHeld: true, moveZ: 1 });
    expect(sim.dummies[0].pos.x).toBeGreaterThan(start);
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("reaper-cartwheel");
    wait(150);
    place({ x: -14, y: 0, z: 11 });
    wait(30, { moveX: 1 });
    tick({ moveX: 1, firePressed: true });
    expect(guide.step).toBe("axe-rocket");
    expect(sim.player.weapon).toBe("reaper");
    equip("axe");
    place({ x: 10.1, y: 0, z: -13 });
    tick({ firePressed: true });
    wait(25);
    expect(guide.step).toBe("axe-grenade");
    wait(220);
    place({ x: 11, y: 0, z: -13 });
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("health-pickup");
    const grenadeAt = sim.time;
    expect(sim.explosives[0].kind).toBe("truck");
    place(TUTORIAL_HEALTH_PICKUP);
    expect(tick()).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "healthPack" }), expect.objectContaining({ type: "explode", kind: "truck" }),
    ]));
    expect(guide.step).toBe("heal");
    expect(sim.player.hp).toBe(15);
    expect(sim.player.healthUses).toBe(TUNING.supplies.healthUses);
    wait(120);
    tick({ heal: true });
    wait(370);
    expect(sim.player.hp).toBe(TUNING.player.hp);
    expect(guide.step).toBe("completion-delay");
    while (sim.time < grenadeAt + 9.9) tick();
    expect(guide.step).toBe("completion-delay");
    wait(25);
    expect(guide.step).toBe("done");
  });

  it("adds free-practice pickups and dummies in place and keeps weapons on collection and revive", () => {
    const { sim, guide, tick, place, equip } = run();
    guide.startStep("launch");
    equip("shotgun");
    place({ x: 3, y: 0, z: 12 }, 1);
    guide.startStep("done");
    expect(guide.continuePracticing()).toBe(true);
    expect(guide.continuePracticing()).toBe(false);
    expect(guide.step).toBe("free-practice");
    expect(guide.shootBoard).toBe(false);
    expect(sim.player.pos).toEqual({ x: 3, y: 0, z: 12 });
    expect(sim.player.weapon).toBe("shotgun");
    expect(sim.dummies.length).toBeGreaterThan(1);
    expect(sim.pickups.map((p) => p.weapon).sort())
      .toEqual(TUNING.weaponOrder.filter((weapon) => !sim.player.owned.includes(weapon)).sort());
    const pickup = sim.pickups[0];
    place(pickup.pos);
    tick();
    expect(sim.player.owned).toContain(pickup.weapon);
    expect(sim.player.weapon).toBe(pickup.weapon);
    const pos = { ...sim.player.pos };
    sim.respawnPlayer(true);
    expect(sim.player.pos).toEqual(pos);
    expect(sim.player.owned).toContain(pickup.weapon);
    expect(sim.player.weapon).toBe(pickup.weapon);
    expect(sandboxLevel().startWeapons).toEqual(TUNING.weaponOrder);
    expect(sandboxLevel().arena.dummySpawns).toHaveLength(5);
  });

  it("retries the health pickup in place after a self-knockout by explosion", () => {
    const { sim, guide, tick, place } = run();
    guide.startStep("axe-grenade");
    guide.skipStation();
    place({ x: -9.7, y: 0, z: -10.5 });
    sim.player.hp = 1;
    expect(sim.detonateProp(0)).toContainEqual({ type: "selfDown", target: 0, cause: "explosion" });
    sim.respawnPlayer(true);
    guide.resetDrill();
    expect(guide.step).toBe("health-pickup");
    expect(sim.explosives[0].wreckT).toBe(0);
    expect(sim.pickups).toHaveLength(1);
    expect(sim.player.pos).toEqual({ x: -9.7, y: 0, z: -10.5 });
    place(TUTORIAL_HEALTH_PICKUP);
    tick();
    guide.resetDrill();
    expect(guide.step).toBe("heal");
    expect(sim.player.hp).toBe(15);
    expect(sim.player.healthUses).toBeGreaterThan(0);
  });

  it("allows manual tutorial respawn right away and stays down past the normal timeout", () => {
    const { sim, tick, wait, place } = run();
    function bonk() {
      place({ x: 19.5, y: 0, z: 10 });
      sim.player.hp = 1;
      sim.player.vel.x = 40;
      wait(4);
      expect(sim.player.dead).toBeGreaterThan(0);
    }
    bonk();
    expect(tick({ spawn: true })).toContainEqual(expect.objectContaining({ type: "playerRespawn" }));
    bonk();
    wait(Math.ceil(TUNING.player.respawnAuto / TUNING.step) + 120);
    expect(sim.player.dead).toBeGreaterThan(0);
    expect(sim.player.hp).toBe(0);
    const pos = { ...sim.player.pos };
    expect(tick({ spawn: true })).toContainEqual(expect.objectContaining({ type: "playerRespawn" }));
    expect(sim.player.pos).toEqual(pos);
    expect(sim.player.hp).toBe(TUNING.player.hp);
  });

  it("waits three seconds after healing even if the grenade drill was skipped", () => {
    const { sim, guide, tick, wait, place } = run();
    guide.startStep("axe-grenade");
    guide.skipStation();
    place(TUTORIAL_HEALTH_PICKUP);
    tick();
    wait(120);
    tick({ heal: true });
    while (guide.step === "heal" && sim.player.healing > 0) tick();
    expect(guide.step).toBe("completion-delay");
    const healedAt = sim.time;
    while (sim.time < healedAt + 3 - 2 * TUNING.step) tick();
    expect(guide.step).toBe("completion-delay");
    wait(4);
    expect(guide.step).toBe("done");
  });
});
