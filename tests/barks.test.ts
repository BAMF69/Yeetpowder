import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import data from "../data/operator_barks.json";
import { BarkDirector, barkCues, Flail, type BarkBody } from "../src/core/barks";
import { barkEvents, voiceOf } from "../src/game/yeet/barkData";
import { OPERATORS, type OperatorId } from "../src/net/profile";

const standing: BarkBody = { dead: 0, onGround: true, velY: 0, getUp: 0, stun: 0, yeeted: false, tumbling: 0 };
const cues = (was: Partial<BarkBody>, is: Partial<BarkBody>) => barkCues({ ...standing, ...was }, { ...standing, ...is }, 12, 6);
const director = () => new BarkDirector(data.playback, () => 0);

describe("bark cues", () => {
  it("reads what happened between two frames", () => {
    expect(cues({}, { onGround: false, velY: 5.8 })).toEqual(["jump"]);
    expect(cues({}, { onGround: false, velY: 20, yeeted: true })).toEqual(["launched"]);
    expect(cues({ onGround: false, velY: -14 }, {})).toEqual(["landing"]);
    expect(cues({ onGround: false, velY: -5 }, {})).toEqual([]);
    expect(cues({}, { dead: 5, onGround: false, velY: 20, yeeted: true })).toEqual(["ko_out"]);
    expect(cues({ dead: 1 }, {})).toEqual(["spawn"]);
  });
});

describe("bark director", () => {
  it("plays one at a time, letting a more important one through", () => {
    const d = director();
    d.played(d.offer(0, "landing", true, 0, false)!, 0, 1);
    expect(d.offer(1, "jump", true, 0.5, false)).toBeNull();
    expect(d.offer(1, "launched", true, 0.5, false)).not.toBeNull();
  });

  it("holds a player back after a bark, except for their own knockout cry", () => {
    const d = director();
    d.played(d.offer(0, "launched", true, 0, false)!, 0, 1);
    expect(d.offer(0, "launched", true, 3, false)).toBeNull();
    expect(d.offer(0, "ko_out", true, 0.2, false)).not.toBeNull();
  });

  it("follows your own yelp with a grunt once the yelp has ended", () => {
    const d = director();
    d.played(d.offer(0, "launched", true, 0, false)!, 0, 0.7);
    expect(d.offer(0, "tumble", true, 0.5, false)).toBeNull();
    expect(d.offer(0, "tumble", true, 0.8, false)).not.toBeNull();
  });

  it("grunts at intervals only while you are being thrown about", () => {
    const flail = new Flail([0.5, 0.5]), flung = { ...standing, onGround: false, yeeted: true };
    expect(flail.grunt(0, flung, 0)).toBe(false);
    expect(flail.grunt(0, flung, 0.3)).toBe(false);
    expect(flail.grunt(0, flung, 0.6)).toBe(true);
    expect(flail.grunt(0, standing, 2)).toBe(false);
    expect(flail.grunt(0, { ...standing, tumbling: 1 }, 3)).toBe(false);
  });

  it("keeps other players to launches and knockouts", () => {
    expect(director().offer(2, "jump", false, 0, false)).toBeNull();
    expect(director().offer(2, "launched", false, 0, false)).not.toBeNull();
  });

  it("lets the announcer finish: the knockout line waits, a grunt is dropped", () => {
    const d = director();
    expect(d.offer(0, "landing", true, 0, true)).toBeNull();
    expect(d.offer(0, "ko", true, 0, true)).toBeNull();
    expect(d.due(1, true)).toBeNull();
    expect(d.due(1.5, false)?.kind).toBe("ko");
    d.offer(0, "ko", true, 10, true);
    expect(d.due(20, false)).toBeNull();
  });
});

describe("bark clips", () => {
  it("has every file a recorded voice asks for", () => {
    expect(voiceOf("navy")).toBe("tactical");
    for (const operator of Object.keys(OPERATORS) as OperatorId[]) expect(voiceOf(operator), operator).toBeDefined();
    expect(voiceOf("ninja~orange")).toBe(voiceOf("ninja"));
    const files = Object.values(barkEvents).flatMap((e) => e.files);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(existsSync(`public/assets/audio/${file}`), file).toBe(true);
  });
});
