// Industrial bots use the yard, not only the warehouse (tablet playtest 2026-11-28). Measured after the first 20 s (when
// the spawns, half of them in the yard, no longer decide it), on the reworked layout from main (PR #11): eight-bot
// Party 7% -> 24% of bot time in the yard (x > 0) with TUNING.bot.gatlingRange (bots stopped trekking indoors for the
// Gatling). The duel layout must not get worse. Four matches swing from 41% to 71% by seed alone, so it takes sixteen:
// over seeds 5-36 the share is 43-51% with or without the doorway's doors (measured 2026-12-07).
import { describe, expect, it } from "vitest";
import { BotBrain } from "../src/core/yeet/bot";
import { YeetSim } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";
import { levelById } from "../src/core/yeet/levels";

function yardShare(id: string, bots: number, seeds: number[], seconds: number, skip = 20): number {
  let outside = 0, total = 0;
  for (const seed of seeds) {
    const lv = levelById(id); lv.seed = seed;
    const sim = new YeetSim(TUNING, lv, bots);
    const brains = Array.from({ length: bots }, (_, i) => new BotBrain(TUNING, i, "medium", seed * 10 + i));
    for (let s = 0; s < seconds / TUNING.step; s++) {
      sim.step(brains.map((b, i) => { const o = b.think(sim); sim.look(o.dYaw, o.dPitch, i); return o.input; }));
      if (s * TUNING.step > skip && s % 60 === 0) for (const p of sim.players) if (p.dead === 0) { total++; if (p.pos.x > 0) outside++; }
    }
  }
  return outside / total;
}

describe("Industrial bots come outside", () => {
  it("an eight-bot Party match spends a real share of its time in the yard", () => {
    expect(yardShare("industrial-party", 8, [1, 2, 3, 4], 60)).toBeGreaterThan(0.15);
  }, 60000);
  it("the duel layout's yard stays in use", () => {
    expect(yardShare("industrial", 2, Array.from({ length: 16 }, (_, i) => i + 1), 60)).toBeGreaterThan(0.38);
  }, 60000);
});
