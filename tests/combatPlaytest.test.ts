import { describe, expect, it } from "vitest";
import { box } from "../src/core/yeet/arena";
import { levelById } from "../src/core/yeet/levels";
import { GET_UPS } from "../src/core/yeet/operatorMoves";
import { NO_INPUT, YeetSim } from "../src/core/yeet/sim";
import { cycleWeapon, TUNING, weaponInputSlot, type WeaponId } from "../src/core/yeet/tuning";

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

  it("hits slightly behind after overshooting and sweeps once per target through the lunge", () => {
    const sim = lane("shield");
    const [player, target] = sim.players;
    target.pos = { x: -6, y: 0, z: 9.8 };
    const start = sim.step([{ ...NO_INPUT, slash: true }, NO_INPUT]);
    expect(start.find((e) => e.type === "shieldBash")).toMatchObject({ hits: 1 });
    expect(target.hp).toBe(TUNING.player.hp - TUNING.shield.bash.damage);

    const chase = lane("shield");
    chase.players[1].pos = { x: -6.1, y: 0, z: 3.5 };
    expect(chase.step([{ ...NO_INPUT, slash: true }, NO_INPUT]).find((e) => e.type === "shieldBash")).toMatchObject({ hits: 0 });
    const events = Array.from({ length: Math.ceil(TUNING.shield.bash.lungeTime / TUNING.step) }, () => chase.step([NO_INPUT, NO_INPUT])).flat();
    expect(events.filter((e) => e.type === "shieldBash")).toEqual([expect.objectContaining({ hits: 1, followup: true })]);
    expect(chase.players[0].pos.z).toBeLessThan(player.pos.z - 3);
    expect(chase.players[1].hp).toBe(TUNING.player.hp - TUNING.shield.bash.damage);
  });
});

it("doubles forward steering only during the flight into a Yeet Slam", () => {
  const steer = (slamAir: boolean, moveX: number, moveZ: number) => {
    const sim = lane("shield");
    const p = sim.player;
    p.onGround = false;
    p.pos.y = 3;
    p.slamAir = slamAir;
    sim.step([{ ...NO_INPUT, moveX, moveZ }, NO_INPUT]);
    return p.vel;
  };
  expect(steer(true, 0, 1).z).toBeCloseTo(2 * steer(false, 0, 1).z);
  expect(steer(true, 0, -1).z).toBeCloseTo(steer(false, 0, -1).z);
  expect(steer(true, 1, 1).x).toBeCloseTo(steer(false, 1, 1).x);
});

describe("Boomstick", () => {
  it("fires one centered slug beyond the wider pellet pattern", () => {
    const level = levelById("duel");
    level.arena.boxes = [box(-100, -1, -100, 100, 0, 100)];
    const sim = new YeetSim(TUNING, level, 2);
    const [shooter, target] = sim.players;
    shooter.weapon = "shotgun"; shooter.pos = { x: 0, y: 0, z: 0 }; shooter.yaw = 0;
    target.pos = { x: 0, y: 0, z: -60 };
    const events = sim.step([{ ...NO_INPUT, firePressed: true }, NO_INPUT]);
    const shot = events.find((event) => event.type === "fire");
    expect(target.hp).toBe(TUNING.player.hp - TUNING.boomstickSlug.damage);
    expect(shot?.tracers[0].to.x).toBeCloseTo(0);
    expect(shot?.tracers.filter((trace) => trace.hit)).toHaveLength(1);
    expect(shot?.tracers.slice(1).some((trace) => Math.abs(trace.to.x) > 4)).toBe(true);
  });
});

it("cycles acquired weapons by slot number in both directions", () => {
  expect(TUNING.weaponOrder.slice(7, 9)).toEqual(["axe", "grenade"]);
  const sim = lane("pistol");
  sim.player.owned.push("axe", "grenade");
  sim.step({ ...NO_INPUT, select: weaponInputSlot(7) });
  expect(sim.player.weapon).toBe("axe");
  sim.step({ ...NO_INPUT, select: weaponInputSlot(8) });
  expect(sim.player.weapon).toBe("grenade");
  const owned: WeaponId[] = ["shield", "shotgun", "pistol", "rocket"];
  expect(cycleWeapon(TUNING.weaponOrder, owned, "pistol", 1)).toBe(TUNING.weaponOrder.indexOf("shotgun"));
  expect(cycleWeapon(TUNING.weaponOrder, owned, "pistol", -1)).toBe(TUNING.weaponOrder.indexOf("shield"));
  expect(cycleWeapon(TUNING.weaponOrder, owned, "rocket", 1)).toBe(TUNING.weaponOrder.indexOf("shield"));
});

describe("shield bash yeet and front bonks", () => {
  it("throws a bashed player far and up", () => {
    const sim = lane("shield");
    sim.step([{ ...NO_INPUT, slash: true }, NO_INPUT]);
    const v = sim.players[1].vel;
    expect(Math.hypot(v.x, v.z)).toBeGreaterThan(TUNING.shield.bash.knockback * 0.9);
    expect(v.y).toBeGreaterThan(TUNING.shield.bash.lift * 0.5);
  });

  const hitWall = (weapon: WeaponId, yaw: number) => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2);
    const p = sim.players[0];
    if (!p.owned.includes(weapon)) p.owned.push(weapon);
    p.weapon = weapon; p.pos = { x: -7.5, y: 0, z: 9 }; p.yaw = yaw; p.vel = { x: 0, y: 0, z: -60 };
    const ev: { type: string }[] = [];
    for (let i = 0; i < 400 && !ev.some((e) => e.type === "bonk"); i++) ev.push(...sim.step([NO_INPUT, NO_INPUT]));
    return { bonked: ev.some((e) => e.type === "bonk"), hp: p.hp };
  };

  it("no bonk damage when the shield faces the wall, damage when it hits backwards", () => {
    const front = hitWall("shield", 0);
    expect(front.bonked).toBe(true);
    expect(front.hp).toBe(TUNING.player.hp);
    const back = hitWall("shield", Math.PI);
    expect(back.bonked).toBe(true);
    expect(back.hp).toBeLessThan(TUNING.player.hp);
  });
});

describe("shield bash lunge into walls", () => {
  it("never costs bonk hp, from any angle or corner, on three maps", () => {
    let bonks = 0;
    for (const id of ["island", "duel", "industrial"]) for (let k = 0; k < 300; k++) {
      const sim = new YeetSim(TUNING, levelById(id), 2);
      const p = sim.players[0];
      p.weapon = "shield";
      p.pos = { x: ((k * 7919) % 1000 / 1000 - .5) * 30, y: 0, z: ((k * 104729) % 1000 / 1000 - .5) * 30 };
      p.yaw = (k * 31337) % 1000 / 1000 * Math.PI * 2;
      for (let i = 0; i < 30; i++) {
        const ev = sim.step([{ ...NO_INPUT, slash: i === 0, sprint: k % 2 === 0, moveZ: 1 }, NO_INPUT]);
        if (ev.some((e) => e.type === "bonk" && e.p === 0)) bonks++;
      }
      if (p.weapon === "shield") expect(p.hp, `${id} #${k}`).toBe(TUNING.player.hp); // a pickup mid-slide swaps the shield away
    }
    expect(bonks).toBeGreaterThan(200);
  });
});

describe("shield bash knockdown", () => {
  it("puts the victim on their back, then plays a get-up from the back", () => {
    const sim = lane("shield");
    sim.players[0].vel.z = -TUNING.sprint.speed;
    sim.step([{ ...NO_INPUT, aiming: true, firePressed: true }, NO_INPUT]);
    const v = sim.players[1];
    expect(v.sniperBackFall).toBe(true);
    expect(v.tumbleRoll).not.toBe(0); // a roll of 0 drew them standing upright for the whole knockdown
    for (let i = 0; i < 600 && v.getUp === 0; i++) sim.step([NO_INPUT, NO_INPUT]);
    expect(GET_UPS[v.getUpId]?.from).toBe("back");
  });
});

describe("reviving in place", () => {
  it("gets up from where you fell instead of standing straight up", () => {
    const sim = new YeetSim(TUNING, { ...levelById("sandbox"), reviveInPlace: true }, 1);
    const p = sim.players[0];
    p.dead = 1; p.hp = 0;
    sim.respawnPlayer(true);
    expect(p.getUp).toBeGreaterThan(0);
    expect(GET_UPS[p.getUpId]).toBeDefined();
    for (let i = 0; i < 600 && p.getUp > 0; i++) sim.step([NO_INPUT]);
    expect(p.getUp).toBe(0);
  });
  it("still stands you straight up at a normal respawn point", () => {
    const sim = new YeetSim(TUNING, levelById("sandbox"), 1);
    sim.players[0].dead = 1;
    sim.respawnPlayer(true);
    expect(sim.players[0].getUp).toBe(0);
  });
});
