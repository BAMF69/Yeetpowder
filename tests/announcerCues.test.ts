import { describe, expect, it } from "vitest";
import { type CueContext, type CueMatch, matchCues, pickVariant } from "../src/core/announcerCues";

const m = (o: Partial<CueMatch> = {}): CueMatch => ({ phase: "playing", remaining: 300, lives: [5, 5], winners: [], ...o });
const c = (o: Partial<CueContext> = {}): CueContext =>
  ({ me: 0, mode: "kills", scoreLimit: 10, startLives: 5, minutes: 5, kosBefore: 0, kosNow: 0, ...o });

describe("matchCues", () => {
  it("says nothing on the first status", () => expect(matchCues(null, m(), c())).toEqual([]));
  it("starts the fight", () => expect(matchCues(m({ phase: "waiting" }), m(), c())).toEqual(["fight"]));
  it("counts down a timed match once", () => {
    const t = c({ mode: "timed" });
    expect(matchCues(m({ remaining: 60.1 }), m({ remaining: 59.9 }), t)).toEqual(["one_minute"]);
    expect(matchCues(m({ remaining: 59.9 }), m({ remaining: 59.8 }), t)).toEqual([]);
    expect(matchCues(m({ remaining: 10.05 }), m({ remaining: 9.99 }), t)).toEqual(["ten_seconds"]);
  });
  it("skips one minute left in a one-minute match", () =>
    expect(matchCues(m({ remaining: 60.1 }), m({ remaining: 59.9 }), c({ mode: "timed", minutes: 1 }))).toEqual([]));
  it("calls my last life", () =>
    expect(matchCues(m({ lives: [2, 5] }), m({ lives: [1, 5] }), c({ mode: "lives" }))).toEqual(["last_life"]));
  it("calls match point once", () => {
    expect(matchCues(m(), m(), c({ kosBefore: 8, kosNow: 9 }))).toEqual(["match_point"]);
    expect(matchCues(m(), m(), c({ kosBefore: 9, kosNow: 9 }))).toEqual([]);
  });
  it("ends a timed match with time, then the result", () =>
    expect(matchCues(m({ remaining: 0.01 }), m({ phase: "finished", remaining: 0, winners: [1] }), c({ mode: "timed" })))
      .toEqual(["time", "you_lose"]));
  it("calls a win, a flawless win and a draw", () => {
    expect(matchCues(m(), m({ phase: "finished", winners: [0] }), c())).toEqual(["you_win"]);
    expect(matchCues(m(), m({ phase: "finished", winners: [0] }), c({ mode: "lives" }))).toEqual(["you_win", "flawless"]);
    expect(matchCues(m(), m({ phase: "finished", winners: [0, 1] }), c())).toEqual(["draw"]);
  });
});

describe("pickVariant", () => {
  const has = (set: string[]) => (id: string) => set.includes(id);
  it("finds variants", () => {
    expect(pickVariant("fight", has(["fight_a", "fight_b"]), 0)).toBe("fight_a");
    expect(pickVariant("fight", has(["fight_a", "fight_b"]), 0.99)).toBe("fight_b");
    expect(pickVariant("time", has(["time"]), 0.5)).toBe("time");
    expect(pickVariant("nope", has([]), 0.5)).toBeNull();
  });
});
