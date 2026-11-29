// pvpDown names how the knockout happened (the lobby kill feed and the YEETREAP stamp, playtest 2026-11-29).
import { describe, expect, it } from "vitest";
import { levelById } from "../src/core/yeet/levels";
import { YeetSim, type YeetEvent } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";

const PLAYER_CODE = 1000;
type Internals = { cur: number; hitTarget: (...a: unknown[]) => void; yeetreap: (ev: YeetEvent[]) => void };

describe("knockout events", () => {
  it("carry the shooter's weapon", () => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2);
    const s = sim as unknown as Internals; s.cur = 0; sim.players[0].weapon = "shotgun";
    const ev: YeetEvent[] = [];
    s.hitTarget(PLAYER_CODE + 1, { x: 1, y: 0, z: 0 }, 1e6, 5, sim.players[1].pos, ev);
    expect(ev.find((e) => e.type === "pvpDown")).toMatchObject({ by: 0, target: 1, how: "shotgun" });
  });
  it("name the YEETREAP", () => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2);
    const s = sim as unknown as Internals; s.cur = 0;
    sim.players[0].weapon = "reaper"; sim.players[0].hook = PLAYER_CODE + 1; sim.players[1].hp = 1;
    const ev: YeetEvent[] = [];
    s.yeetreap(ev);
    expect(ev.find((e) => e.type === "pvpDown")).toMatchObject({ how: "yeetreap" });
  });
});
