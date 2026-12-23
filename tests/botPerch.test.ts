// ---------------------------------------------------------------------------
// botPerch.test.ts
// Purpose : The Sniper King camps once it holds the Spin Doctor (BAMF69, 2026-12-17: "they should either hide in
//           corners or boomstick launch themselves up to a vantage point"): perches are found, the launch
//           prediction agrees with the sim onto a catwalk, and a sniper gets up a perch and stays put.
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { BotBrain } from "../src/core/yeet/bot";
import { shotLanding } from "../src/core/yeet/botFooting";
import { perches } from "../src/core/yeet/botPerch";
import { levelById } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim } from "../src/core/yeet/sim";
import { INPUT_WEAPONS, TUNING } from "../src/core/yeet/tuning";

/** A sniper bot alone on a level (bot rooms have no dummies), holding the Spin Doctor and the Boomstick. */
function sniperAlone(id: string) {
  const sim = new YeetSim(TUNING, levelById(id), 2);
  sim.dummies.length = 0;
  const me = sim.players[0];
  for (const w of ["sniper", "shotgun"] as const) {
    if (!me.owned.includes(w)) me.owned.push(w);
    me.mag[w] = TUNING.weapons[w].mag;
  }
  sim.players[1].hp = 0;
  sim.players[1].dead = 1e9; // nobody to fight: it should go and camp
  for (const p of sim.pickups) { p.taken = true; p.respawn = 1e9; }
  return { sim, me, brain: new BotBrain(TUNING, 0, "hard", 7, "sniper") };
}

describe("sniper perches", () => {
  it("finds raised tops to stand on, on every outdoor map", () => {
    for (const id of ["industrial", "industrial-party", "junkyard", "junkyard-party", "coliseum", "compound", "island-party"]) {
      const sim = new YeetSim(TUNING, levelById(id), 1);
      expect(perches(sim).length, id).toBeGreaterThan(0);
      for (const p of perches(sim)) expect(p.pos.y, id).toBeGreaterThanOrEqual(2.5);
    }
  });

  it("predicts a steep Boomstick launch onto the catwalk as the sim flies it", () => {
    const sim = new YeetSim(TUNING, levelById("industrial"), 1);
    sim.dummies.length = 0;
    const perch = perches(sim)[0];
    const pl = sim.players[0];
    if (!pl.owned.includes("shotgun")) pl.owned.push("shotgun");
    for (let i = 0; i < 60; i++) sim.step({ ...NO_INPUT, select: INPUT_WEAPONS.indexOf("shotgun") });
    pl.pos = { x: perch.pos.x + Math.sin(0.7) * 6, y: 0, z: perch.pos.z + Math.cos(0.7) * 6 };
    pl.vel = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 30; i++) sim.step(NO_INPUT);
    pl.yaw = Math.atan2(perch.pos.x - pl.pos.x, perch.pos.z - pl.pos.z);
    pl.pitch = -1.3;
    const pred = shotLanding(sim, pl.pos, pl.vel, pl.yaw, pl.pitch, "shotgun", false, pl.onGround);
    sim.step({ ...NO_INPUT, firePressed: true });
    for (let i = 0; i < 400; i++) sim.step(NO_INPUT);
    expect(pl.pos.y).toBeCloseTo(perch.pos.y, 0); // up on the catwalk
    expect(pred).not.toBeNull();
    expect(pred!.y).toBeCloseTo(pl.pos.y, 1);
    expect(Math.hypot(pred!.x - pl.pos.x, pred!.z - pl.pos.z)).toBeLessThan(1.5);
  });

  it("launches up a perch and holds still there", () => {
    for (const id of ["industrial", "coliseum"]) {
      const { sim, me, brain } = sniperAlone(id);
      let arrived = -1, drift = 0, from = { ...me.pos };
      for (let i = 0; i < 120 * 25; i++) {
        const o = brain.think(sim);
        sim.look(o.dYaw, o.dPitch, 0);
        sim.step([o.input, NO_INPUT]);
        if (arrived < 0 && brain.debug.state === "camp" && me.onGround && me.pos.y > 2) { arrived = i / 120; from = { ...me.pos }; }
        if (arrived >= 0) drift = Math.max(drift, Math.hypot(me.pos.x - from.x, me.pos.z - from.z));
      }
      expect(arrived, id).toBeGreaterThan(0);
      expect(arrived, id).toBeLessThan(12);
      expect(me.pos.y, id).toBeGreaterThan(2);
      expect(drift, id).toBeLessThan(2.5);
    }
  });
});
