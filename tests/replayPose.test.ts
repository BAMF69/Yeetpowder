import { describe, expect, it } from "vitest";
import { captureReplayFrame, KillcamRecorder } from "../src/net/highlight";
import { duelLevel } from "../src/core/yeet/levels";
import { YeetSim } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";

// Playtest 2026-12-06: kill cams and Yeet of the match sometimes showed the old grips, because replay frames kept
// no aim or move state and every figure was posed hip-ready.
describe("replay frames keep the pose state that picks a grip", () => {
  it("records held aim, the shield guard and move state", () => {
    const sim = new YeetSim(TUNING, duelLevel(), 2);
    const [a, b] = sim.players;
    a.stance = true; a.lastSlashAt = 1.25; a.healing = 2;
    b.weapon = "shield"; b.shielding = true; b.tumbling = 0.5;
    const frame = captureReplayFrame(3, sim.players, [true, true], [{ aiming: true }, { aiming: false }]);
    expect(frame.actors[0]).toMatchObject({ aiming: true, stance: true, slashAt: 1.25, healing: true, tumbling: false });
    expect(frame.actors[1]).toMatchObject({ aiming: true, tumbling: true }); // a raised shield is the aimed grip
  });

  it("without held input only the shield counts as aiming", () => {
    const sim = new YeetSim(TUNING, duelLevel(), 2);
    expect(captureReplayFrame(0, sim.players, [true, true]).actors[0]?.aiming).toBe(false);
  });

  it("kill cam clips carry the held aim into their frames", () => {
    const sim = new YeetSim(TUNING, duelLevel(), 2);
    const rec = new KillcamRecorder();
    rec.record(1, sim.players, [true, true], [], [0, 1], [{ aiming: true }, undefined]);
    rec.record(1.1, sim.players, [true, true], [{ type: "pvpDown", target: 1, by: 0, time: 1.1 } as never], [0, 1], [{ aiming: true }, undefined]);
    for (let t = 1.2; t < 4; t += 0.1) rec.record(t, sim.players, [true, true], [], [0, 1], [{ aiming: true }, undefined]);
    const clip = rec.take(1);
    expect(clip).toBeTruthy();
    expect(clip!.frames.some((f) => f.actors[0]?.aiming)).toBe(true);
  });
});
