import { describe, expect, it } from "vitest";
import { box } from "../src/core/yeet/arena";
import { levelById } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim } from "../src/core/yeet/sim";
import { cycleWeapon, TUNING, type WeaponId } from "../src/core/yeet/tuning";

function lane(weapon: WeaponId) {
  const sim = new YeetSim(TUNING, levelById("duel"), 2);
  sim.players[0].pos = { x: -7.5, y: 0, z: 9 };
  sim.players[0].yaw = 0;
  sim.players[0].weapon = weapon;
  sim.players[1].pos = { x: -6.35, y: 0, z: 6 };
  return sim;
}

describe("shield bash", () => {
  it.each([{ aiming: true, firePressed: true }, { slash: true }])("lunges and hits off-center with %j", (binding) => {
    const sim = lane("shield");
    const ev = sim.step([{ ...NO_INPUT, ...binding }, NO_INPUT]);
    expect(ev.find((e) => e.type === "shieldBash")).toMatchObject({ hits: 1, charged: false });
    expect(sim.players[0].vel.z).toBeLessThanOrEqual(-TUNING.sprint.speed);
    expect(sim.players[0].mag.pistol).toBe(TUNING.weapons.pistol.mag);
    expect(sim.players[1].hp).toBe(TUNING.player.hp - TUNING.shield.bash.damage);
    expect(sim.players[1].bashDown ?? 0).toBe(0);
  });

  it("knocks a victim down at sprint speed, then lets them recover", () => {
    const sim = lane("shield");
    sim.players[0].vel.z = -TUNING.sprint.speed;
    const ev = sim.step([{ ...NO_INPUT, aiming: true, firePressed: true }, NO_INPUT]);
    expect(ev.find((e) => e.type === "shieldBash")).toMatchObject({ charged: true, victims: [1] });
    expect(sim.players[1].bashDown).toBeGreaterThan(0);
    expect(sim.players[1].tumbling).toBeGreaterThan(0);
    const later = Array.from({ length: Math.ceil(2 / TUNING.step) }, () => sim.step([NO_INPUT, NO_INPUT])).flat();
    expect(later.some((e) => e.type === "recover" && e.p === 1)).toBe(true);
    expect(sim.players[1].bashDown).toBe(0);
  });

  it("respects cover and still lunges on a miss", () => {
    const sim = lane("shield");
    sim.arena.boxes.push(box(-9, 0, 7, -5, 3, 7.2));
    const ev = sim.step([{ ...NO_INPUT, slash: true }, NO_INPUT]);
    expect(ev.find((e) => e.type === "shieldBash")).toMatchObject({ hits: 0 });
    expect(sim.players[1].hp).toBe(TUNING.player.hp);
    expect(sim.players[0].vel.z).toBeLessThan(0);
  });
});

describe("Boomstick", () => {
  it("fires one centered slug beyond the wider pellet pattern", () => {
    const level = levelById("duel");
    level.arena.boxes = [box(-100, -1, -100, 100, 0, 100)];
    const sim = new YeetSim(TUNING, level, 2);
    const [shooter, target] = sim.players;
    shooter.weapon = "shotgun"; shooter.pos = { x: 0, y: 0, z: 0 }; shooter.yaw = 0;
    target.pos = { x: 0, y: 0, z: -40 };
    const events = sim.step([{ ...NO_INPUT, firePressed: true }, NO_INPUT]);
    const shot = events.find((event) => event.type === "fire");
    expect(target.hp).toBe(TUNING.player.hp - TUNING.boomstickSlug.damage);
    expect(shot?.tracers[0].to.x).toBeCloseTo(0);
    expect(shot?.tracers.filter((trace) => trace.hit)).toHaveLength(1);
    expect(shot?.tracers.slice(1).some((trace) => Math.abs(trace.to.x) > 4)).toBe(true);
  });
});

it("cycles acquired weapons by slot number in both directions", () => {
  const owned: WeaponId[] = ["shield", "shotgun", "pistol", "rocket"];
  expect(cycleWeapon(TUNING.weaponOrder, owned, "pistol", 1)).toBe(TUNING.weaponOrder.indexOf("shotgun"));
  expect(cycleWeapon(TUNING.weaponOrder, owned, "pistol", -1)).toBe(TUNING.weaponOrder.indexOf("shield"));
  expect(cycleWeapon(TUNING.weaponOrder, owned, "rocket", 1)).toBe(TUNING.weaponOrder.indexOf("shield"));
});
