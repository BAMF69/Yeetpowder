// Playtest 2026-12-08: bots dress apart from everyone, and phones on a split screen are not sent the end-of-match replay.
import { describe, expect, it } from "vitest";
import { baseOf, kitOf, OPERATOR_IDS, pickBotOperator } from "../src/net/profile";
import { Room } from "../src/net/room";
import { quickOptions } from "../src/net/roomOptions";
import { phoneJson } from "../src/net/tvCouch";
import type { Snapshot } from "../src/net/protocol";

describe("bot operators", () => {
  it("picks an operator nobody wears, in a kit or its own colours", () => {
    const taken = OPERATOR_IDS.slice(0, -1);
    expect(baseOf(pickBotOperator(taken, () => 0))).toBe(OPERATOR_IDS[OPERATOR_IDS.length - 1]);
    expect(kitOf(pickBotOperator([], () => 0))).toBeNull(); // the first choice is the model's own colours
    expect(kitOf(pickBotOperator([], () => 0.99))).toBe("pink");
  });

  it("repeats an operator only when every one is taken", () => {
    expect(OPERATOR_IDS).toContain(baseOf(pickBotOperator(OPERATOR_IDS, () => 0.5)));
  });

  it("gives a room's bots different operators, and moves a bot off one a human picks", () => {
    const room = new Room("BOTS", quickOptions());
    const slot = room.join({ name: "Human", operator: "navy" });
    const bases = () => room.profiles.filter((_, s) => room.present[s] || room.bots[s]).map((p) => baseOf(p.operator));
    expect(new Set(bases()).size).toBe(bases().length);
    const botBase = baseOf(room.profiles.find((_, s) => room.bots[s])!.operator);
    room.setProfile(slot, { name: "Human", operator: botBase });
    room.step();
    expect(baseOf(room.profiles[slot].operator)).toBe(botBase);
    expect(new Set(bases()).size).toBe(bases().length);
  });
});

describe("phone snapshots", () => {
  it("leave out the replay a controller never plays (it pushed the message past the WebRTC limit)", () => {
    const snap = { t: "snap", replay: { frames: "x".repeat(300_000) } } as unknown as Snapshot;
    const json = phoneJson(snap);
    expect(json.length).toBeLessThan(1000);
    expect(JSON.parse(json).replay).toBeUndefined();
    expect(JSON.parse(phoneJson({ t: "snap" } as unknown as Snapshot))).toEqual({ t: "snap" });
  });
});
