import { describe, expect, it } from "vitest";
import { rayArena } from "../src/core/yeet/arena";
import { levelById } from "../src/core/yeet/levels";
import { craneSwivel } from "../src/core/yeet/scenery";
import { NO_INPUT, YeetSim } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";
import { vec } from "../src/core/yeet/vec";

describe.each(["industrial", "industrial-party"])("%s machinery", (id) => {
  const setup = () => {
    const sim = new YeetSim(TUNING, levelById(id), 2);
    sim.dummies.length = 0;
    return sim;
  };
  const step = (sim: YeetSim, seconds: number, input = NO_INPUT) => {
    const events = [];
    for (let t = 0; t < seconds; t += TUNING.step) events.push(...sim.step(input));
    return events;
  };
  const shoot = (sim: YeetSim, index: number, damage: number) => {
    const b = sim.arena.boxes[index];
    const from = vec((b.min.x + b.max.x) / 2, b.max.y + 0.4, (b.min.z + b.max.z) / 2);
    const down = vec(0, -1, 0);
    sim.yard.hitRay(from, down, rayArena(sim.arena, from, down, 100), damage, 0);
  };

  it("latches a held Slash once, snapshots lifted cargo and crushes on release and re-hold", () => {
    const sim = setup();
    const crane = sim.yard.props.find((p) => p.kind === "crane")!;
    const b = sim.arena.boxes[crane.indices[0]];
    sim.player.pos = vec(b.min.x - 0.65, 0, (b.min.z + b.max.z) / 2);
    const hold = { ...NO_INPUT, slash: true, slashHeld: true };
    step(sim, 5.8, hold);
    const craneState = sim.yard.state.crane;
    expect(craneState.phase).toBe("hold");
    const cargoIndex = sim.yard.boxIndex(craneState.cargo)!;
    const load = sim.arena.boxes[cargoIndex];
    expect(load.min.y).toBeCloseTo(4);

    const replica = setup();
    replica.importState(sim.exportState());
    expect(replica.arena.boxes[cargoIndex]).toEqual(load);
    expect(replica.yard.state.crane).toEqual(craneState);
    replica.players[1].pos = vec((load.min.x + load.max.x) / 2, 0, (load.min.z + load.max.z) / 2);
    replica.step(NO_INPUT);
    const drops = step(replica, 1.4, hold);
    expect(replica.yard.state.crane.phase).toBe("idle");
    expect(replica.players[1].dead).toBeGreaterThan(0);
    expect(drops.some((e) => e.type === "yardImpact")).toBe(true);
  });

  it("cycles through crane cargo, exploding a live truck once when it lands", () => {
    const sim = setup();
    const crane = sim.yard.props.find((p) => p.kind === "crane")!;
    const activate = () => shoot(sim, crane.indices[0], 100);
    let sawTruck = false;
    const cargo = sim.yard.props.filter((p) => p.kind === "cargo");
    for (const _ of cargo) {
      activate();
      step(sim, 5.2);
      const load = sim.yard.boxIndex(sim.yard.state.crane.cargo)!;
      activate();
      const events = step(sim, 0.7);
      const truck = sim.explosives.findIndex((ex) => ex.box === load);
      if (truck < 0) continue;
      sawTruck = true;
      expect(events.filter((e) => e.type === "explode" && e.index === truck)).toHaveLength(1);
      expect(sim.explosives[truck].wreckT).toBeGreaterThan(0);
    }
    expect(sawTruck).toBe(true);
  });

  it("drops a truck that exploded while suspended without a second explosion", () => {
    const sim = setup();
    const crane = sim.yard.props.find((p) => p.kind === "crane")!;
    shoot(sim, crane.indices[0], 100);
    step(sim, 5.2);
    const boxIndex = sim.yard.boxIndex(sim.yard.state.crane.cargo)!;
    const truck = sim.explosives.findIndex((ex) => ex.box === boxIndex);
    expect(truck).toBeGreaterThanOrEqual(0);
    sim.detonateProp(truck);
    step(sim, TUNING.explosive.respawn + 1);
    expect(sim.explosives[truck].wreckT).toBeGreaterThan(0);
    shoot(sim, crane.indices[0], 100);
    expect(step(sim, 0.7).some((e) => e.type === "explode" && e.index === truck)).toBe(false);
  });

  it("lets the player Boomstick onto the suspended truck", () => {
    const sim = setup();
    const crane = sim.yard.props.find((p) => p.kind === "crane")!;
    shoot(sim, crane.indices[0], 100);
    step(sim, 5.2);
    const load = sim.arena.boxes[sim.yard.boxIndex(sim.yard.state.crane.cargo)!];
    const centerZ = (load.min.z + load.max.z) / 2;
    sim.player.pos = vec((load.min.x + load.max.x) / 2, 0, load.min.z - 1.4);
    sim.player.weapon = "shotgun";
    sim.player.yaw = Math.PI;
    sim.player.pitch = -1.55;
    sim.step({ ...NO_INPUT, firePressed: true });
    let landed = false;
    for (let i = 0; i < 330; i++) {
      sim.player.yaw = Math.PI;
      const steer = centerZ - sim.player.pos.z - sim.player.vel.z * 0.65;
      sim.step({ ...NO_INPUT, moveZ: Math.max(-1, Math.min(1, steer)) });
      if (sim.player.onGround && Math.abs(sim.player.pos.y - load.max.y) < 0.05) {
        landed = true;
        break;
      }
    }
    expect(landed).toBe(true);
  });

  it("keeps each forklift circling with moving colliders and lets a second hit stop it", () => {
    for (const initial of setup().yard.props.filter((p) => p.kind === "forklift")) {
      const sim = setup();
      const index = initial.indices[0];
      const start = structuredClone(sim.arena.boxes[index]);
      shoot(sim, index, 70);
      step(sim, 0.6);
      expect(sim.arena.boxes[index]).not.toEqual(start);
      step(sim, 1.5);
      expect(sim.yard.state.props[initial.slot].active, JSON.stringify(initial.home)).toBe(true);
      shoot(sim, index, 70);
      expect(sim.yard.state.props[initial.slot].active).toBe(false);
    }
  });

  it("launches a pressure tank, hits a body, and bounces without exploding", () => {
    const sim = setup();
    const tank = sim.yard.props.find((p) => p.kind === "pressureTank")!;
    const b = sim.arena.boxes[tank.indices[0]];
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    sim.players[1].pos = vec(x + 1.3, 0, z);
    shoot(sim, tank.indices[0], 1);
    const events = step(sim, 0.3);
    expect(events.some((e) => e.type === "yardImpact")).toBe(true);
    expect(sim.players[1].hp).toBeLessThan(TUNING.player.hp);
    expect(sim.yard.state.props[tank.slot].speed.x).toBeLessThan(0);
    expect(events.some((e) => e.type === "explode")).toBe(false);
  });
});

describe.each(["junkyard", "junkyard-party"])("%s crane", (id) => {
  it("aims at each standalone load, lifts it, then drops it onto a player", () => {
    const sim = new YeetSim(TUNING, levelById(id), 2);
    sim.dummies.length = 0;
    const rig = sim.yard.props.find((p) => p.kind === "crane")!;
    const [track] = rig.original;
    const source = vec((track.min.x + track.max.x) / 2, track.max.y + 3, (track.min.z + track.max.z) / 2);
    const down = vec(0, -1, 0);
    const trigger = () => sim.yard.hitRay(source, down, rayArena(sim.arena, source, down, 20), 100, 0);
    const loads = new Set<string>();
    for (let i = 0; i < 2; i++) {
      trigger();
      expect(sim.yard.state.crane.phase).toBe("align");
      for (let t = 0; t < 2; t += TUNING.step) sim.step(NO_INPUT);
      expect(sim.yard.state.crane.phase).toBe("align");
      const pickupStart = sim.time - 2;
      while (sim.yard.state.crane.phase !== "hold" && sim.time - pickupStart < 6) sim.step(NO_INPUT);
      expect(sim.time - pickupStart).toBeCloseTo(5, 1);
      const { cargo, phase } = sim.yard.state.crane;
      expect(phase).toBe("hold");
      const load = sim.level.scenery![cargo], crane = sim.level.scenery![rig.slot];
      loads.add(load.art);
      const pivot = craneSwivel(crane), angle = sim.yard.state.props[rig.slot].angle + crane.quarter * Math.PI / 2;
      const reach = Math.hypot(load.pos.x - pivot.x, load.pos.z - pivot.z);
      expect(pivot.x - reach * Math.cos(angle)).toBeCloseTo(load.pos.x);
      expect(pivot.z + reach * Math.sin(angle)).toBeCloseTo(load.pos.z);
      const collider = sim.arena.boxes[sim.yard.boxIndex(cargo)!];
      expect(collider.min.y).toBeCloseTo(4);
      sim.players[1].dead = 0;
      sim.players[1].hp = TUNING.player.hp;
      sim.players[1].pos = { ...load.pos };
      trigger();
      for (let t = 0; t < 0.7; t += TUNING.step) sim.step(NO_INPUT);
      expect(collider.min.y).toBeCloseTo(0);
      expect(sim.players[1].dead).toBeGreaterThan(0);
    }
    expect(loads).toEqual(new Set(["wreckedCar", "container"]));
  });
});
