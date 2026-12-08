// The Industrial Yard's doorway doors (duel and Party layouts): breakables that never explode (hazards.ts, sim.ts smashDoors).
import { describe, expect, it } from "vitest";
import { rayArena } from "../src/core/yeet/arena";
import { walkable } from "../src/core/yeet/botNav";
import { industrialLevel } from "../src/core/yeet/levelsOutdoor";
import { industrialPartyLevel } from "../src/core/yeet/levelsParty";
import { NO_INPUT, YeetSim, type YeetEvent, type YeetInput } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";

const make = () => {
  const sim = new YeetSim(structuredClone(TUNING), { ...industrialLevel(), arena: { ...industrialLevel().arena, dummySpawns: [] } });
  const doors = () => sim.explosives.filter((e) => e.kind === "door");
  return { sim, doors };
};
const place = (sim: YeetSim, x: number, z: number, yaw: number) => {
  const p = sim.player;
  p.pos = { x, y: 0, z }; p.vel = { x: 0, y: 0, z: 0 }; p.yaw = yaw; p.pitch = 0; p.onGround = true;
};
const run = (sim: YeetSim, seconds: number, input: Partial<YeetInput> = {}) => {
  const events: YeetEvent[] = [];
  for (let i = 0; i < Math.round(seconds / TUNING.step); i++) events.push(...sim.step({ ...NO_INPUT, ...input }));
  return events;
};
const WEST = Math.PI / 2; // facing -x, so a recoil launch goes east, through the doorway

describe("doorway doors", () => {
  it("the Party layout closes all three doorways with two leaves each", () => {
    const sim = new YeetSim(structuredClone(TUNING), industrialPartyLevel());
    expect(sim.explosives.filter((e) => e.kind === "door")).toHaveLength(6);
    for (const z of [-24, -20, -2, 2, 20, 24]) {
      expect(rayArena(sim.arena, { x: -4, y: 1.5, z }, { x: 1, y: 0, z: 0 }, 8)).toBeLessThan(4);
      expect(rayArena(walkable(sim.arena), { x: -4, y: 1.5, z }, { x: 1, y: 0, z: 0 }, 8)).toBe(8);
    }
  });

  it("stand closed: two leaves that block the line from hall to yard", () => {
    const { sim, doors } = make();
    expect(doors()).toHaveLength(2);
    expect(rayArena(sim.arena, { x: -4, y: 1.5, z: -2 }, { x: 1, y: 0, z: 0 }, 8)).toBeLessThan(4);
    expect(rayArena(walkable(sim.arena), { x: -4, y: 1.5, z: -2 }, { x: 1, y: 0, z: 0 }, 8)).toBe(8); // bots walk through
  });

  it("break open when a recoil launch throws you into one, and only that leaf", () => {
    const { sim, doors } = make();
    place(sim, -5, -2, WEST);
    sim.player.weapon = "shotgun";
    const events = [...run(sim, TUNING.step, { firePressed: true, fireHeld: true }), ...run(sim, 1.5)];
    expect(events.filter((e) => e.type === "explode" && e.kind === "door")).toHaveLength(1);
    expect(events.some((e) => e.type === "bonk")).toBe(false);
    expect(sim.player.pos.x).toBeGreaterThan(1); // through and out the other side
    expect(sim.player.hp).toBe(TUNING.player.hp); // it never explodes
    expect(doors().filter((d) => d.wreckT > 0)).toHaveLength(1);
  });

  it("give way to someone who only leans on one, and stay broken", () => {
    const { sim, doors } = make();
    place(sim, -0.6, -2, -Math.PI / 2); // facing +x, already against it
    run(sim, 2, { moveZ: 1 });
    expect(sim.player.pos.x).toBeGreaterThan(0.5);
    run(sim, TUNING.explosive.respawn * 3);
    expect(doors().filter((d) => d.wreckT > 0)).toHaveLength(1); // still open, long after a drum would be back
    expect(make().doors().every((d) => d.wreckT === 0)).toBe(true); // a new match has them whole
  });

  it("can be shot down", () => {
    const { sim, doors } = make();
    place(sim, -6, 2, -Math.PI / 2);
    sim.player.weapon = "shotgun";
    run(sim, TUNING.step, { firePressed: true, fireHeld: true });
    expect(doors().filter((d) => d.wreckT > 0)).toHaveLength(1);
  });
});
