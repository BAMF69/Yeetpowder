import { describe, expect, it } from "vitest";
import { sandboxLevel } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim, type YeetInput } from "../src/core/yeet/sim";
import { QuickTutorial, tutorialLevel, TUTORIAL_PAD } from "../src/core/yeet/tutorial";
import { TUTORIAL_BOARDS, TUTORIAL_DUMMY, TUTORIAL_HEALTH_PICKUP } from "../src/core/yeet/tutorialLayout";
import { INPUT_WEAPONS, TUNING, type WeaponId } from "../src/core/yeet/tuning";
import type { Vec3 } from "../src/core/yeet/vec";

function run() {
  const sim = new YeetSim(TUNING, tutorialLevel());
  const guide = new QuickTutorial(sim);
  function tick(input: Partial<YeetInput> = {}) {
    const { onGround, pos, pitch } = sim.player;
    const before = { onGround, pitch, pos: { ...pos } };
    const events = sim.step({ ...NO_INPUT, ...input });
    for (const event of events) if (event.type === "pickup") guide.discover(event.weapon);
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
    tick({ select: INPUT_WEAPONS.indexOf(weapon) });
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
  function heal() {
    guide.startStep("health-pickup");
    place(TUTORIAL_HEALTH_PICKUP);
    tick();
    wait(120);
    tick({ heal: true });
    while (guide.step === "heal" && sim.player.healing > 0) tick();
    expect(guide.step).toBe("completion-delay");
  }
  function collect(weapon: WeaponId) {
    const pickup = sim.pickups.find((p) => p.weapon === weapon)!;
    place(pickup.pos);
    expect(tick()).toContainEqual(expect.objectContaining({ type: "pickup", weapon }));
    expect(sim.player.weapon).toBe(weapon);
  }
  return { sim, guide, tick, wait, place, equip, aimAt, shootBoard, approachBoard, heal, collect };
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
    expect(guide.step).toBe("health-pickup");
    expect(sim.player.owned).toEqual(["pistol", "shotgun"]);
  });

  it("teaches lunge, combo, last-round finisher, chained dash and Ultraslash in order", () => {
    const { sim, guide, tick, wait, place, heal, collect } = run();
    heal();
    wait(367);
    collect("sakura");
    expect(guide.startStation("sakura")).toBe(true);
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
    expect(sim.player.weapon).toBe("sakura");
    place({ x: 7.2, y: 0, z: 14 }, -Math.PI / 2);
    const finisher = tick({ firePressed: true });
    expect(finisher).toContainEqual(expect.objectContaining({ type: "finisher" }));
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
    expect(guide.step).toBe("free-practice");
    expect(sim.player.weapon).toBe("sakura");
  });

  it("uses resolved Reap, Yeetreap, rocket jump and grenade slash without changing selection", () => {
    const { sim, guide, tick, wait, place, heal, collect } = run();
    heal();
    wait(367);
    collect("reaper");
    expect(guide.startStation("reaper")).toBe(true);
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
    expect(guide.step).toBe("free-practice");
    expect(sim.player.weapon).toBe("reaper");
    collect("axe");
    expect(guide.startStation("axe")).toBe(true);
    place({ x: 10.1, y: 0, z: -13 });
    tick({ firePressed: true });
    wait(25);
    expect(guide.step).toBe("axe-grenade");
    wait(220);
    place({ x: 11, y: 0, z: -13 });
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("free-practice");
  });

  it("opens practice three seconds after healing, with opt-in lessons and repeat access", () => {
    const { sim, guide, wait, place, equip, heal, collect } = run();
    guide.startStep("launch");
    equip("shotgun");
    heal();
    place({ x: 3, y: 0, z: 12 }, 1);
    wait(359);
    expect(guide.step).toBe("completion-delay");
    expect(sim.pickups.map(p => p.weapon)).toEqual(["health"]);
    expect(guide.startStation("sakura")).toBe(false);
    wait(2);
    expect(guide.step).toBe("free-practice");
    expect(guide.shootBoard).toBe(false);
    expect(sim.player.pos).toEqual({ x: 3, y: 0, z: 12 });
    expect(sim.player.weapon).toBe("shotgun");
    expect(sim.dummies.length).toBeGreaterThan(1);
    expect(sim.pickups.filter((p) => p.weapon !== "health").map((p) => p.weapon).sort())
      .toEqual(TUNING.weaponOrder.filter((weapon) => !sim.player.owned.includes(weapon)).sort());
    collect("sakura");
    expect(guide.step).toBe("free-practice");
    expect(guide.lessonOffer).toBe("sakura");
    expect(guide.discover("sakura")).toBeNull();
    expect(guide.startStation("reaper")).toBe(false);
    const pos = { ...sim.player.pos };
    sim.respawnPlayer(true);
    expect(sim.player.pos).toEqual(pos);
    expect(sim.player.owned).toContain("sakura");
    expect(sim.player.weapon).toBe("sakura");
    wait(1201);
    expect(guide.lessonOffer).toBe("sakura"); // offered for as long as it is in hand
    sim.player.weapon = "pistol";
    expect(guide.lessonOffer).toBeNull();
    expect(guide.availableLessons).toEqual(["sakura"]);
    expect(guide.startStation("sakura")).toBe(true);
    expect(guide.lessonOffer).toBeNull(); // already in that lesson
    guide.skipStation();
    expect(guide.step).toBe("free-practice");
    sim.player.weapon = "sakura";
    expect(guide.lessonOffer).toBe("sakura"); // offered again, however long ago it was picked up
    expect(guide.startStation("sakura")).toBe(true);
    expect(sandboxLevel().startWeapons).toEqual(TUNING.weaponOrder);
    expect(sandboxLevel().arena.dummySpawns).toHaveLength(5);
  });

  it("counts any footing up on the ledge, including the lip and an aimed launch", () => {
    const { sim, guide, wait, place } = run();
    guide.startStep("launch");
    place({ x: -7.75, y: 5, z: -16 }); // centre just past the east face; the body still rests on the ledge
    wait(30);
    expect(sim.player.pos.y).toBe(5);
    expect(sim.player.onGround).toBe(true);
    expect(guide.step).toBe("dummy");
  });

  it("points at the nearest gunblade not found yet until all three are found", () => {
    const { sim, guide, wait, place, heal, collect } = run();
    expect(guide.nextGunblade()).toBeNull();
    guide.startStep("launch");
    heal();
    wait(361);
    place({ x: 11, y: 0, z: 10 });
    expect(guide.nextGunblade()?.station).toBe("sakura");
    collect("sakura");
    expect(guide.nextGunblade()?.station).not.toBe("sakura");
    place({ x: -10, y: 0, z: 14 });
    expect(guide.nextGunblade()?.station).toBe("reaper");
    collect("reaper");
    collect("axe");
    expect(guide.nextGunblade()).toBeNull();
    expect(sim.pickups.length).toBeGreaterThan(1);
  });

  it("retries the health pickup in place after a self-knockout by explosion", () => {
    const { sim, guide, tick, place } = run();
    guide.startStep("health-pickup");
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

  it("restocks the health pack in open practice", () => {
    const { sim, guide, tick, wait, place } = run();
    guide.startStep("health-pickup");
    place(TUTORIAL_HEALTH_PICKUP);
    expect(tick()).toContainEqual(expect.objectContaining({ type: "healthPack" }));
    expect(guide.step).toBe("heal");
    expect(sim.player.hp).toBe(15);
    wait(120);
    tick({ heal: true });
    while (guide.step === "heal" && sim.player.healing > 0) tick();
    expect(guide.step).toBe("completion-delay");
    const health = sim.pickups.find(p => p.weapon === "health")!;
    expect(health.taken).toBe(true);
    place({ x: 0, y: 0, z: 0 });
    wait(Math.ceil((health.respawn ?? 0) / TUNING.step) + 1);
    expect(health.taken).toBe(false);
    sim.player.healthUses = 0;
    place(TUTORIAL_HEALTH_PICKUP);
    expect(tick()).toContainEqual(expect.objectContaining({ type: "healthPack" }));
    expect(health.respawn).toBe(10);
  });
});
