import { describe, expect, it } from "vitest";
import { NO_INPUT, YeetSim, type YeetInput } from "../src/core/yeet/sim";
import { QuickTutorial, tutorialLevel } from "../src/core/yeet/tutorial";
import { TUNING } from "../src/core/yeet/tuning";
import { sandboxLevel } from "../src/core/yeet/levels";

function run() {
  const sim = new YeetSim(TUNING, tutorialLevel());
  const guide = new QuickTutorial(sim);
  function tick(input: Partial<YeetInput> = {}) {
    const { onGround, pos, pitch } = sim.player;
    const before = { onGround, pitch, pos: { ...pos } };
    const events = sim.step({ ...NO_INPUT, ...input });
    guide.observe(events, before);
    return events;
  }
  function shootBoard(aiming = false) {
    const { center } = guide.board;
    const eye = sim.eye();
    const x = center.x - eye.x, y = center.y - eye.y, z = center.z - eye.z;
    sim.player.yaw = Math.atan2(-x, -z);
    sim.player.pitch = Math.atan2(y, Math.hypot(x, z));
    tick({ firePressed: true, aiming });
  }
  return { sim, guide, tick, shootBoard };
}

describe("Quick Tutorial", () => {
  it("requires a hip hit and an aimed hit on the practice boards, then a ledge landing and dummy hit", () => {
    const { sim, guide, tick, shootBoard } = run();
    expect(sim.player.owned).toEqual(["pistol", "shotgun"]);
    const intro = guide.board;
    sim.player.yaw += Math.PI;
    tick({ firePressed: true });
    expect(guide.step).toBe("intro");
    expect(guide.board).toBe(intro);
    guide.resetDrill();
    shootBoard();
    expect(guide.step).toBe("pistol");
    guide.resetDrill();
    shootBoard(true);
    expect(guide.step).toBe("pistol");
    guide.resetDrill();
    shootBoard();
    expect(guide.step).toBe("pistol-aim");
    guide.resetDrill();
    shootBoard();
    expect(guide.step).toBe("pistol-aim");
    guide.resetDrill();
    shootBoard(true);
    expect(guide.step).toBe("launch");
    guide.resetDrill();
    expect(sim.player.weapon).toBe("shotgun");
    tick({ firePressed: true });
    for (let i = 0; i < 420 && guide.step === "launch"; i++) tick();
    expect(guide.step).toBe("dummy");
    expect(sim.player.pos.y).toBe(5);
    guide.resetDrill();
    tick({ firePressed: true });
    for (let i = 0; i < 240 && guide.step === "dummy"; i++) tick();
    expect(guide.step).toBe("walls");
    expect(sim.player.pos.y).toBe(5);
    guide.resetDrill();
    shootBoard();
    expect(guide.step).toBe("feet");
    guide.resetDrill();
    shootBoard();
    expect(guide.step).toBe("recovery");
    guide.resetDrill();
    shootBoard();
    expect(guide.step).toBe("sakura-lunge");
  });

  it("keeps the Sandbox loadout and dummies", () => {
    expect(sandboxLevel().startWeapons).toEqual(TUNING.weaponOrder);
    expect(sandboxLevel().arena.dummySpawns).toHaveLength(5);
  });

  it("uses the resolved lunge, Ultraslash, big Reap, Yeetreap, rocket launch and grenade slash", () => {
    const { sim, guide, tick, shootBoard } = run();
    const wait = (steps: number, input: Partial<YeetInput> = {}) => {
      for (let i = 0; i < steps; i++) tick(input);
    };
    guide.startOptional("sakura-lunge");
    guide.resetDrill();
    tick({ slash: true });
    tick({ firePressed: true });
    expect(guide.step).toBe("sakura-ultra");
    guide.resetDrill();
    tick({ slash: true, slashHeld: true });
    wait(27, { slashHeld: true });
    expect(sim.player.stance).toBe(true);
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("sakura-ultra");
    tick();
    expect(guide.step).toBe("sakura-practice");

    guide.startOptional("sakura-finisher");
    guide.resetDrill();
    expect(sim.player.mag.sakura).toBe(1);
    tick({ firePressed: true });
    expect(guide.step).toBe("sakura-practice");
    guide.resetDrill();
    shootBoard();
    guide.resetDrill();
    sim.player.pitch = -1.25;
    tick({ firePressed: true });
    tick({ slash: true });
    expect(guide.step).toBe("reaper-hook");
    guide.resetDrill();
    tick({ slash: true, slashHeld: true });
    wait(28, { slashHeld: true });
    expect(sim.player.hook).toBe(0);
    const start = sim.dummies[0].pos.x;
    wait(24, { slashHeld: true, moveZ: 1 });
    expect(sim.dummies[0].pos.x).toBeGreaterThan(start);
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("reaper-practice");
    guide.resetDrill();
    shootBoard();
    guide.resetDrill();
    tick({ firePressed: true });
    wait(25);
    expect(guide.step).toBe("axe-grenade");
    guide.resetDrill();
    tick({ slashHeld: true, firePressed: true });
    expect(guide.step).toBe("axe-practice");
    guide.resetDrill();
    tick({ select: TUNING.weaponOrder.indexOf("shotgun") });
    wait(20);
    shootBoard();
    expect(guide.step).toBe("done");
  });

  it("skips whole stations and resets blade, ammo, projectiles and both Reaper shake distances", () => {
    const { sim, guide } = run();
    guide.startOptional("sakura-lunge");
    guide.skipStation();
    guide.resetDrill();
    expect(sim.player.owned).toEqual(["reaper", "shotgun"]);
    const distance = () => Math.abs(sim.dummies[0].pos.x - sim.player.pos.x);
    const shakeRange = TUNING.reaper.hook.range + TUNING.player.halfWidth + TUNING.touch.shake.reapReach;
    guide.startOptional("reaper-shake-hook");
    guide.resetDrill();
    expect(distance()).toBeLessThan(shakeRange);
    guide.startOptional("reaper-shake-far");
    guide.resetDrill();
    expect(distance()).toBeGreaterThan(shakeRange);
    guide.skipStation();
    guide.resetDrill();
    expect(sim.player.owned).toEqual(["axe", "shotgun"]);
    expect(sim.player.mag.axe).toBe(TUNING.weapons.axe.mag);
    expect(sim.projectiles).toHaveLength(0);
    guide.skipStation();
    expect(guide.step).toBe("done");
  });
});
