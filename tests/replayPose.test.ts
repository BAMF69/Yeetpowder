import { describe, expect, it } from "vitest";
import { captureReplayFrame, KillcamRecorder, replayFrame, replayGripState } from "../src/net/highlight";
import { duelLevel } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim } from "../src/core/yeet/sim";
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

  it("records a Reaper's Kick flip so the kill cam can turn the figure (2026-12-17: no flips in the kill cam)", () => {
    const sim = new YeetSim(TUNING, duelLevel(), 2);
    const a = sim.players[0];
    if (!a.owned.includes("reaper")) a.owned.push("reaper");
    a.weapon = "reaper"; a.mag.reaper = TUNING.weapons.reaper.mag;
    const before = captureReplayFrame(sim.time, sim.players, [true, true]);
    expect(before.actors[0]?.flip).toBeUndefined();
    const fired = sim.step([{ ...NO_INPUT, firePressed: true }, NO_INPUT]);
    const flip = fired.find((e) => e.type === "flip");
    expect(flip).toBeTruthy();
    const after = captureReplayFrame(sim.time, sim.players, [true, true]);
    expect(after.actors[0]?.flip).toMatchObject({ kind: flip!.type === "flip" ? flip!.kind : "", at: sim.time });
    // between two frames, a flip that began before the playback time shows from the later frame on time
    const mid = replayFrame({ slot: 0, speed: 0, peak: 0, frames: [before, after] }, sim.time);
    expect(mid.actors[0]?.flip?.at).toBe(sim.time);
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

  it("records the Sakura ultra and dash grip states", () => {
    const base = { weapon: "sakura", ultraLeft: 0, stance: false, stanceDashed: false, onGround: true };
    expect(replayGripState({ ...base, ultraLeft: 1 })).toBe("ultra");
    expect(replayGripState({ ...base, stance: true, stanceDashed: true, onGround: false })).toBe("dash");
    expect(replayGripState(base)).toBeUndefined();
    expect(replayGripState({ ...base, weapon: "pistol", ultraLeft: 1 })).toBeUndefined();
  });
});
