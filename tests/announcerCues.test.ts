import { describe, expect, it } from "vitest";
import { yotmCue, YOTM, type CueContext, type CueMatch, leader, matchCues, pickVariant, type SharedContext, type SharedMatch, sharedCues, worstGaps }
  from "../src/core/announcerCues";

const m = (o: Partial<CueMatch> = {}): CueMatch => ({ phase: "playing", remaining: 300, lives: [5, 5], winners: [], ...o });
const c = (o: Partial<CueContext> = {}): CueContext =>
  ({ me: 0, mode: "kills", scoreLimit: 10, startLives: 5, minutes: 5, kosBefore: 0, kosNow: 0, ...o });

describe("matchCues", () => {
  it("says nothing on the first status", () => expect(matchCues(null, m(), c())).toEqual([]));
  it("introduces the mode, then starts the fight", () => expect(matchCues(m({ phase: "waiting" }), m(), c())).toEqual(["mode_kills", "fight"]));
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

describe("sharedCues (couch and TV: the whole room on one screen)", () => {
  const all = [true, true, true, true];
  const s = (o: Partial<SharedMatch> = {}): SharedMatch =>
    ({ phase: "playing", remaining: 300, lives: [5, 5, 5, 5], winners: [], kos: [0, 0, 0, 0], active: all, ...o });
  const sc = (o: Partial<SharedContext> = {}): SharedContext => ({ mode: "kills", scoreLimit: 10, startLives: 5, minutes: 5, ...o });

  it("says nothing on the first status", () => expect(sharedCues(null, s(), sc())).toEqual([]));
  it("introduces the mode and starts the fight, nothing else that step", () =>
    expect(sharedCues(s({ phase: "waiting" }), s({ kos: [1, 0, 0, 0] }), sc())).toEqual([`mode_${sc().mode}`, "fight"]));
  it("names the new sole leader by seat", () =>
    expect(sharedCues(s({ kos: [1, 1, 0, 0] }), s({ kos: [1, 2, 0, 0] }), sc())).toEqual(["lead_2"]));
  it("is quiet while the leader holds or the top is tied", () => {
    expect(sharedCues(s({ kos: [0, 2, 0, 0] }), s({ kos: [0, 3, 0, 0] }), sc())).toEqual([]);
    expect(sharedCues(s({ kos: [2, 1, 0, 0] }), s({ kos: [2, 2, 0, 0] }), sc())).toEqual([]);
  });
  it("calls a comeback when the new leader was once far behind", () => {
    const gaps = worstGaps(worstGaps([], [3, 0, 0, 0], all), [4, 0, 0, 3], all); // seat 4 was 3 behind at one point
    expect(gaps[3]).toBe(3);
    expect(sharedCues(s({ kos: [4, 0, 0, 3] }), s({ kos: [4, 0, 0, 5] }), sc({ worstGap: gaps }))).toEqual(["comeback"]);
    expect(sharedCues(s({ kos: [4, 0, 0, 3] }), s({ kos: [4, 0, 0, 5] }), sc({ worstGap: [0, 0, 0, 1] }))).toEqual(["lead_4"]);
  });
  it("disses the room when a bot takes the lead, and calls the human who takes it back", () => {
    const bots = [false, false, true, true];
    expect(sharedCues(s({ kos: [1, 1, 1, 0] }), s({ kos: [1, 1, 2, 0] }), sc({ bots }))).toEqual(["bot_lead"]);
    expect(sharedCues(s({ kos: [2, 0, 2, 0] }), s({ kos: [3, 0, 2, 0] }), sc({ bots }))).toEqual(["lead_1"]);
    expect(sharedCues(s({ kos: [4, 0, 0, 1] }), s({ kos: [4, 0, 0, 5] }), sc({ bots, worstGap: [0, 0, 0, 4] }))).toEqual(["bot_lead"]);
  });
  it("calls match point once, for the first seat to reach it", () => {
    expect(sharedCues(s({ kos: [8, 8, 0, 0] }), s({ kos: [9, 8, 0, 0] }), sc())).toEqual(["lead_1", "match_point"]);
    expect(sharedCues(s({ kos: [9, 8, 0, 0] }), s({ kos: [9, 9, 0, 0] }), sc())).toEqual([]);
  });
  it("calls each seat's last life by number", () =>
    expect(sharedCues(s({ lives: [2, 5, 2, 5] }), s({ lives: [1, 5, 1, 5] }), sc({ mode: "lives" })))
      .toEqual(["last_life_1", "last_life_3"]));
  it("counts down a timed match", () => {
    expect(sharedCues(s({ remaining: 60.2 }), s({ remaining: 59.9 }), sc({ mode: "timed" }))).toEqual(["one_minute"]);
    expect(sharedCues(s({ remaining: 10.1 }), s({ remaining: 9.9 }), sc({ mode: "timed" }))).toEqual(["ten_seconds"]);
  });
  it("greets a phone that joins mid-match and notes one that leaves", () => {
    expect(sharedCues(s({ active: [true, true, false, false] }), s({ active: [true, true, true, false] }), sc())).toEqual(["player_joined"]);
    expect(sharedCues(s({ active: [true, true, true, false] }), s({ active: [true, true, false, false] }), sc())).toEqual(["player_left"]);
  });
  it("leaves the result to the replay", () =>
    expect(sharedCues(s(), s({ phase: "finished", winners: [2] }), sc())).toEqual([]));
  it("ignores seats that are not playing when finding the leader", () =>
    expect(leader([5, 2, 0, 0], [false, true, true, true])).toBe(1));
});

describe("yotmCue (Rex over the Yeet of the Match)", () => {
  it("names the shark, a blast, a bot, a big height or distance, else a fallback", () => {
    expect(yotmCue({ how: "shark", speed: 50, height: 30 })).toBe("yotm_shark");
    expect(yotmCue({ how: "truck", speed: 5, height: 0 })).toBe("yotm_blast");
    expect(yotmCue({ how: "pistol", speed: 5, height: 0, byBot: true })).toBe("yotm_bot");
    expect(yotmCue({ how: "shotgun", speed: 5, height: YOTM.high_m })).toBe("yotm_high");
    expect(yotmCue({ how: "shotgun", speed: YOTM.far_speed, height: 2 })).toBe("yotm_far");
    expect(yotmCue({ speed: 3, height: 1 })).toBe("yotm_any");
  });
});
