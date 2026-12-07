import { describe, expect, it } from "vitest";
import { levelById } from "../src/core/yeet/levels";
import { YeetSim } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";
import { HighlightRecorder, KillcamRecorder } from "../src/net/highlight";
import { replayReaction, replaySoundNames } from "../src/game/yeet/replaySounds";

describe("Yeet of the match sounds", () => {
  it("keeps the shots before the knockout and after it, and maps them to sounds", () => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2), rec = new HighlightRecorder();
    for (let i = 0; i < 70; i++) {
      sim.players[1].vel = { x: i === 30 ? 6 : 1, y: 0, z: 0 };
      const ev = i === 20 || i === 40 ? [{ type: "fire" as const, weapon: "shotgun" as const, tracers: [], aimed: false, p: 0 }]
        : i === 32 ? [{ type: "pvpDown" as const, by: 0, target: 1 }] : [];
      rec.record(i / 10, sim.players, [true, true], ev);
    }
    const sounds = rec.clip()!.sounds!;
    expect(sounds.map((s) => s.type)).toEqual(["fire", "pvpDown", "fire"]);
    expect(replaySoundNames(sounds[0])).toEqual(["boom"]);
    expect(replaySoundNames(sounds[1])).toEqual(["ko", "crowd_cheer"]);
  });

  it("keeps headshot, bonk, and shield bash reactions on a killcam's event timeline", () => {
    const sim = new YeetSim(TUNING, levelById("duel"), 2);
    const recorder = new KillcamRecorder();
    const at = { x: 0, y: 0, z: 0 };
    recorder.record(1, sim.players, [true, true], [{ type: "pvpHit", headshot: true, by: 0, target: 1, damage: 5, at }], [1]);
    recorder.record(2, sim.players, [true, true], [
      { type: "shieldBash", charged: true, hits: 1, victims: [1], p: 0 },
      { type: "pvpDown", how: "bonk", by: 0, target: 1 },
    ], [1]);
    recorder.record(4, sim.players, [true, true], [], [1]);
    const sounds = recorder.take(1)?.sounds ?? [];
    expect(sounds.map((s) => s.time)).toEqual([1, 2, 2]);
    expect(sounds.map((s) => replayReaction(s)?.cue)).toEqual(["headshot", "bashed", "bonked"]);
    expect(sounds.map((s) => replayReaction(s)?.stamp)).toEqual(["HEADSHOT", "BASHED!", "BONK!"]);
  });
});
