// Rocket Launcher rockets chase players who are high in the air (TUNING.projectile.rocket.homing).
import { describe, expect, it } from "vitest";
import { room } from "../src/core/yeet/arena";
import { vec } from "../src/core/yeet/vec";
import type { Level } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim, type Projectile } from "../src/core/yeet/sim";
import { TUNING, type WeaponId } from "../src/core/yeet/tuning";

function fire(height: number, weapon: WeaponId = "rocket", side = 6, airborne = true): Projectile {
  const level: Level = {
    id: "sandbox", name: "Test", arena: { boxes: room(60), dummySpawns: [] }, spawn: vec(0, 0, 25), spawnYaw: 0,
    spawns: [vec(0, 0, 25), vec(0, 0, -25)], spawnYaws: [0, Math.PI],
    startWeapons: ["pistol"], pickups: [], dummiesFight: false, dummyRespawn: 3, seed: 1,
  };
  const sim = new YeetSim(structuredClone(TUNING), level, 2);
  for (let i = 0; i < 20; i++) sim.step([NO_INPUT, NO_INPUT]);
  const rocket: Projectile = { kind: "rocket", pos: vec(0, 6, 20), vel: vec(0, 0, -TUNING.projectile.rocket.speed), owner: 0, weapon, age: 1 };
  sim.projectiles.push(rocket);
  for (let i = 0; i < 20; i++) {
    Object.assign(sim.players[1], { pos: vec(side, height, -15), vel: vec(0, 0, 0), onGround: !airborne });
    sim.step([NO_INPUT, NO_INPUT]);
  }
  return rocket;
}

describe("homing rockets", () => {
  it("turns toward a player high in the air", () => {
    const r = fire(9);
    expect(r.target).toBe(1);
    expect(r.vel.x).toBeGreaterThan(3);
  });
  it("keeps its speed while turning", () => {
    const { vel } = fire(9);
    expect(Math.hypot(vel.x, vel.y, vel.z)).toBeCloseTo(TUNING.projectile.rocket.speed, 3);
  });
  it("flies straight past a player on the ground or only hopping", () => {
    expect(fire(0, "rocket", 6, false).vel.x).toBe(0);
    expect(fire(1.5).vel.x).toBe(0);
  });
  it("ignores a player outside its cone", () => {
    expect(fire(9, "rocket", 45).target).toBeUndefined();
  });
  it("leaves the Kaboomerax's rocket unguided", () => {
    expect(fire(9, "axe").vel.x).toBe(0);
  });
});
