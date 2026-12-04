// Anti-cheat evidence logging (src/net/cheatWatch.ts, docs/SECURITY_AUDIT.md plan steps 2 and 5).
import { describe, expect, it } from "vitest";
import { CheatWatch, WATCH, type WatchRow, type WatchedRoom } from "../src/net/cheatWatch";
import { testRoom } from "../src/core/yeet/arena";
import type { TaggedEvent, YeetSim } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";
import { Room } from "../src/net/room";

const fakeRoom = (bots: (string | null)[] = [null, null]): WatchedRoom => ({
  code: "TEST", options: { level: "sandbox", mode: "kills" }, present: bots.map((b) => !b),
  profiles: bots.map((_, i) => ({ name: `P${i + 1}` })), bots,
});
const player = (x: number, z: number, yaw = 0) => ({ pos: { x, y: 0, z }, yaw, pitch: 0 });
const fakeSim = (players: ReturnType<typeof player>[]) => ({ players, arena: testRoom() }) as unknown as YeetSim;
const pistol = TUNING.weapons.pistol;
const fire = (p: number): TaggedEvent => ({ type: "fire", weapon: "pistol", tracers: [], aimed: true, p });
const hit = (by: number, target: number, damage = pistol.damage): TaggedEvent => ({ type: "pvpHit", by, target, damage, at: { x: 0, y: 0, z: 0 }, p: by });

function run(watch: CheatWatch, sim: YeetSim, steps: { looks: number[]; events?: TaggedEvent[] }[]) {
  for (const s of steps) watch.afterStep(sim, s.events ?? [], s.looks, [true, true], true);
}

describe("CheatWatch", () => {
  it("counts accuracy, headshots and snap hits (flick, dead stop, hit)", () => {
    const rows: WatchRow[] = [];
    const w = new CheatWatch(fakeRoom(), (r) => rows.push(r));
    const sim = fakeSim([player(10, 10), player(14, 10)]);
    for (let i = 0; i < WATCH.snapHitsFlag; i++) {
      run(w, sim, [{ looks: [0.45, 0] }, { looks: [0, 0] }, { looks: [0, 0], events: [fire(0), hit(0, 1)] }]);
    }
    run(w, sim, [{ looks: [0, 0], events: [fire(0)] }]); // a miss
    w.summary();
    const me = rows.find((r) => r.slot === 0)!;
    expect(me.kind).toBe("match");
    expect(me.shots.pistol).toBe(WATCH.snapHitsFlag + 1);
    expect(me.hits.pistol).toBe(WATCH.snapHitsFlag);
    expect(me.headRatio).toBe(1);
    expect(me.snapHits).toBe(WATCH.snapHitsFlag);
    expect(me.flags).toContain("snap-hits");
  });

  it("does not count a smooth turn as a snap", () => {
    const rows: WatchRow[] = [];
    const w = new CheatWatch(fakeRoom(), (r) => rows.push(r));
    const sim = fakeSim([player(10, 10), player(14, 10)]);
    for (let i = 0; i < 10; i++) run(w, sim, [{ looks: [0.45, 0] }, { looks: [0.2, 0] }, { looks: [0.1, 0], events: [fire(0), hit(0, 1, 1)] }]);
    w.summary();
    expect(rows[0].snapHits).toBe(0); expect(rows[0].headRatio).toBe(0);
  });

  it("notices aim held on an enemy behind a wall", () => {
    const rows: WatchRow[] = [];
    const w = new CheatWatch(fakeRoom(), (r) => rows.push(r));
    // the pillar (x,z in -2..2) stands between them; player 0 looks straight down -z at player 1
    const sim = fakeSim([player(0, 6, 0), player(0, -6, 0)]);
    for (let i = 0; i < WATCH.hiddenEvery * WATCH.hiddenMinSamples; i++) run(w, sim, [{ looks: [0, 0] }]);
    w.summary();
    const me = rows.find((r) => r.slot === 0)!;
    expect(me.hiddenSamples).toBe(WATCH.hiddenMinSamples);
    expect(me.hiddenShare).toBe(1);
    expect(me.flags).toContain("hidden-aim");
    expect(rows.find((r) => r.slot === 1)!.hiddenShare).toBe(0); // also hidden, but facing away
  });

  it("never flags bots and writes them as the baseline", () => {
    const rows: WatchRow[] = [];
    const w = new CheatWatch(fakeRoom([null, "hard"]), (r) => rows.push(r));
    const sim = fakeSim([player(10, 10), player(14, 10)]);
    for (let i = 0; i < 10; i++) run(w, sim, [{ looks: [0, 0.45] }, { looks: [0, 0] }, { looks: [0, 0], events: [fire(1), hit(1, 0)] }]);
    w.summary();
    const bot = rows.find((r) => r.slot === 1)!;
    expect(bot.who).toBe("bot"); expect(bot.snapHits).toBe(10); expect(bot.flags).toEqual([]); expect(bot.inputRate).toBeNull();
  });
});

describe("CheatWatch in a room", () => {
  const twoHumans = () => {
    const room = new Room("ABCD", { capacity: 2, botFill: false });
    const rows: WatchRow[] = [];
    room.watch = new CheatWatch(room, (r) => rows.push(r));
    room.watch.idOf = (s) => `id${s}`;
    const a = room.join(), b = room.join();
    for (let i = 0; i < 5; i++) room.step(); // into "playing"
    return { room, rows, a, b };
  };
  const input = (seq: number, dYaw = 0) => ({ seq, dYaw, dPitch: 0, moveX: 0, moveZ: 0, select: -1 }) as never;

  it("flags look deltas above the cap (only a modified client sends them)", () => {
    const { room, rows, a } = twoHumans();
    expect(room.match.phase).toBe("playing");
    room.push(a, [input(1, 2)]);
    room.leave(a);
    const left = rows.find((r) => r.slot === a)!;
    expect(left.kind).toBe("left"); expect(left.id).toBe("id0"); expect(left.flags).toContain("look-over-cap");
  });

  it("flags a client sending inputs faster than the step rate", () => {
    const { room, rows, a, b } = twoHumans();
    let seqA = 0, seqB = 0;
    const steps = Math.round(WATCH.window / TUNING.step);
    for (let i = 0; i < steps; i++) {
      room.push(a, [input(++seqA), input(++seqA)]); // twice the honest rate
      room.push(b, [input(++seqB)]);
      room.step();
    }
    const windowRows = rows.filter((r) => r.kind === "window");
    expect(windowRows.map((r) => r.slot)).toEqual([a]);
    expect(windowRows[0].flags).toContain("input-rate");
    expect(windowRows[0].inputRate).toBeGreaterThan(1.5);
  });
});
