// pvpDown names how the knockout happened (the lobby kill feed and the YEETREAP stamp, playtest 2026-11-29).
import { describe, expect, it } from "vitest";
import { levelById } from "../src/core/yeet/levels";
import { YeetSim, type YeetEvent } from "../src/core/yeet/sim";
import { Room } from "../src/net/room";
import { TUNING } from "../src/core/yeet/tuning";

const PLAYER_CODE = 1000;
type Internals = { cur: number; hitTarget: (...a: unknown[]) => void; yeetreap: (ev: YeetEvent[]) => void };

describe("knockout events", () => {
  it("carry the shooter's weapon", () => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2);
    const s = sim as unknown as Internals; s.cur = 0; sim.players[0].weapon = "shotgun";
    const ev: YeetEvent[] = [];
    s.hitTarget(PLAYER_CODE + 1, { x: 1, y: 0, z: 0 }, 1e6, 5, sim.players[1].pos, ev);
    expect(ev.find((e) => e.type === "pvpDown")).toMatchObject({ by: 0, target: 1, how: "shotgun", weapon: "shotgun" });
  });
  it("attributes a projectile KO to the firing weapon after a swap", () => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2);
    const victim = sim.players[1];
    victim.hp = 1;
    sim.players[0].weapon = "shotgun";
    sim.projectiles.push({ kind: "grenade", weapon: "axe", owner: 0,
      age: TUNING.projectile.grenade.fuse, pos: { ...victim.pos, y: victim.pos.y + 0.6 }, vel: { x: 0, y: 0, z: 0 } });
    const event = sim.step([]).find((event) => event.type === "pvpDown");
    expect(event).toMatchObject({ by: 0, target: 1, how: "blast", weapon: "axe" });
  });
  it("records only credited KOs during configured matches", () => {
    const room = new Room("STAT", { level: "duel", capacity: 4, botFill: false });
    room.join();
    room.join();
    const records: YeetEvent[] = [];
    room.onWeaponKo = (event) => records.push(event);
    const event: YeetEvent = { type: "pvpDown", by: 0, target: 1, weapon: "rocket" };
    room.sim.step = () => [event, { ...event, target: 0 }, { type: "pvpDown", by: 0, target: 1 }];
    room.step();
    expect(records).toEqual([]);
    room.join();
    room.join();
    room.step();
    expect(records).toEqual([event]);
  });
  it("name the YEETREAP", () => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2);
    const s = sim as unknown as Internals; s.cur = 0;
    sim.players[0].weapon = "reaper"; sim.players[0].hook = PLAYER_CODE + 1; sim.players[1].hp = 1;
    const ev: YeetEvent[] = [];
    s.yeetreap(ev);
    expect(ev.find((e) => e.type === "pvpDown")).toMatchObject({ how: "yeetreap", weapon: "reaper" });
  });
});
