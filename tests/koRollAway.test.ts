// A knocked out body rolls away until something solid stops it (sim.rollAway; BAMF69, 2026-12-23).
import { describe, expect, it } from "vitest";
import { box } from "../src/core/yeet/arena";
import { levelById, sandboxLevel, type Level } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";

const level = (extra = [] as ReturnType<typeof box>[], more: Partial<Level> = {}): Level => ({ ...sandboxLevel(), spawn: { x: 0, y: 0, z: 0 }, spawns: [{ x: 0, y: 0, z: 0 }], spawnYaws: [0],
  arena: { boxes: [box(-90, -1, -90, 90, 0, 90, "floor"), ...extra], dummySpawns: [] }, ...more });
/** Knocked out at the origin, facing -z, thrown at `vz`. */
function down(l: Level, vz = 0, yaw = 0) {
  const sim = new YeetSim(TUNING, l, 1), [p] = sim.players;
  Object.assign(p, { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: vz }, yaw, dead: TUNING.player.respawnAuto, onGround: true, hp: 0 });
  return { sim, p, run: (s: number) => { for (let t = 0; t < s; t += TUNING.step) sim.step([NO_INPUT]); } };
}

describe("a knocked out body", () => {
  it("rolls backwards over open ground", () => {
    const { p, run } = down(level());
    run(4);
    expect(p.pos.z).toBeGreaterThan(12);
    expect(Math.abs(p.pos.x)).toBeLessThan(0.01);
    expect(p.koRoll?.dir).toBe(-1);
  });
  it("rolls forwards when it was thrown forwards (hit from behind)", () => {
    const { p, run } = down(level(), -8);
    run(4);
    expect(p.pos.z).toBeLessThan(-12);
  });
  it("stops at a wall and stays there, even one met at an angle", () => {
    for (const yaw of [0, 0.5]) {
      const { p, run } = down(level([box(-30, 0, 5, 30, 4, 6, "wall")]), 0, yaw);
      run(4);
      const at = { ...p.pos };
      expect(p.koRoll?.stopped).toBe(true);
      expect(at.z).toBeGreaterThan(3.8); // bounced clear, so a spinning head misses the wall
      expect(at.z).toBeLessThan(4.15);
      run(5);
      expect(Math.hypot(p.pos.x - at.x, p.pos.z - at.z)).toBeLessThan(0.05);
    }
  });
  it("is not steered by looking around", () => {
    const { sim, p, run } = down(level());
    run(0.2); sim.look(1.5, 0, 0); run(3);
    expect(Math.abs(p.pos.x)).toBeLessThan(0.01);
  });
  it("stays put where you are revived in place (the Tutorial), and forgets the roll on a respawn", () => {
    const still = down(level([], { reviveInPlace: true }));
    still.run(3);
    expect(still.p.pos.z).toBe(0);
    const { p, run } = down(level());
    run(TUNING.player.respawnAuto + 0.1);
    expect(p.dead).toBe(0);
    expect(p.koRoll).toBeUndefined();
  });
  it("never leaves the map or respawns early on any arena", () => {
    for (const id of ["industrial", "industrial-party", "junkyard", "junkyard-party", "island", "island-party", "coliseum"]) {
      const l = levelById(id);
      for (const [i, at] of (l.spawns ?? [l.spawn]).entries()) for (const yaw of [0.3, 2.4, 4.5]) {
        const { p, run } = down({ ...l, dummies: false } as Level, 0, yaw);
        p.pos = { ...at };
        run(20);
        expect(p.dead, `${id} spawn ${i} yaw ${yaw}`).toBeGreaterThan(0);
        expect(p.pos.y, `${id} spawn ${i} yaw ${yaw}`).toBeGreaterThan(-10);
      }
    }
  });
});
