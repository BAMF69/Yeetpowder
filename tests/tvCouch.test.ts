// TV couch rules (ADR 0010): seats, view order, the cast link's options and the owner's START.
import { describe, expect, it } from "vitest";
import { couchViews, splitFov } from "../src/core/yeet/couch";
import { TUNING } from "../src/core/yeet/tuning";
import { Room, collapseQueue } from "../src/net/room";
import { NO_INPUT } from "../src/core/yeet/sim";
import type { NetInput } from "../src/net/protocol";
import { joinBase, decodeTvOptions, encodeTvOptions, padLink, seatName, tvHasSeat, tvOptions, tvViewSlots, TV_MAX_LAG } from "../src/net/tvCouch";

const steps = (room: Room, n: number) => { for (let i = 0; i < n; i++) room.step(); };

describe("TV couch seats and views", () => {
  it("gives one full-screen view to the first phone, then 2 stacked, then a 2x2 grid", () => {
    expect(couchViews(0)).toEqual([]);
    expect(couchViews(1)).toEqual([{ x: 0, y: 0, w: 1, h: 1 }]);
    expect(couchViews(2).map((v) => v.h)).toEqual([0.5, 0.5]);
    expect(couchViews(4).map((v) => v.w)).toEqual([0.5, 0.5, 0.5, 0.5]);
  });
  it("draws humans in slot order, at most four, and frees a view when a phone leaves", () => {
    expect(tvViewSlots([true, false, true, false, true, true, true, false])).toEqual([0, 2, 4, 5]);
    expect(tvViewSlots([false, true, false, false])).toEqual([1]);
    expect(tvHasSeat([true, true, true, false])).toBe(true);
    expect(tvHasSeat([true, true, true, true, false])).toBe(false);
    const room = new Room("TV", tvOptions({ botCount: 7 }));
    const a = room.join(), b = room.join(), c = room.join();
    expect(tvViewSlots(room.present)).toEqual([a, b, c]);
    room.leave(b);
    expect(tvViewSlots(room.present)).toEqual([a, c]);
    expect(room.join()).toBe(b); // the next phone takes the freed seat (and its place in the views)
  });
  it("keeps TV rooms private with four human seats, or eight combatants with bots", () => {
    expect(tvOptions()).toMatchObject({ capacity: 8, botCount: 0, botFill: false, visibility: "private", level: "coliseum" });
    expect(tvOptions({ botFill: true, visibility: "public" })).toMatchObject({ capacity: 8, botCount: 7, botFill: true, visibility: "private" });
    expect(tvOptions({ botCount: 3, botSkill: "hard" })).toMatchObject({ botCount: 3, botFill: true, botSkill: "hard" });
  });
  it("narrows a very wide split view instead of fish-eyeing it, and leaves 16:9 alone", () => {
    expect(splitFov(75, 16 / 9)).toBeCloseTo(75);
    const wide = splitFov(75, 1920 / 540);
    expect(wide).toBeLessThan(45);
    const hfov = 2 * Math.atan(Math.tan(wide * Math.PI / 360) * 1920 / 540) * 180 / Math.PI;
    expect(hfov).toBeCloseTo(110);
  });
  it("names each view for its phone", () => {
    expect(seatName(0, 1)).toBe("FULL SCREEN");
    expect([seatName(0, 2), seatName(1, 2)]).toEqual(["TOP", "BOTTOM"]);
    expect([0, 1, 2, 3].map((v) => seatName(v, 4))).toEqual(["TOP LEFT", "TOP RIGHT", "BOTTOM LEFT", "BOTTOM RIGHT"]);
    expect(seatName(-1, 3)).toBe("");
  });
});

describe("TV couch bot count", () => {
  it("keeps exactly that many bots in the top seats however many phones join or leave", () => {
    const room = new Room("TV", tvOptions({ botCount: 3, botSkill: "hard" }));
    const bots = () => room.bots.flatMap((b, s) => b ? [s] : []);
    expect(bots()).toEqual([5, 6, 7]);
    expect(room.bots[7]).toBe("hard");
    const a = room.join(), b = room.join();
    expect([a, b]).toEqual([0, 1]);
    expect(bots()).toEqual([5, 6, 7]);
    expect(room.active.filter(Boolean)).toHaveLength(5); // two phones and three bots
    room.leave(a);
    expect(bots()).toEqual([5, 6, 7]);
    expect(room.active.filter(Boolean)).toHaveLength(4);
  });
  it("starts by itself with bots, and waits for the captain without", () => {
    const withBots = new Room("TV", tvOptions({ botCount: 2 }));
    withBots.join(); withBots.step();
    expect(withBots.match.phase).toBe("playing");
    const none = new Room("TV", tvOptions({ botCount: 0 }));
    none.join(); none.join(); for (let i = 0; i < 5; i++) none.step();
    expect(none.match.phase).toBe("waiting");
  });
});

describe("TV couch links", () => {
  it("round-trips room options through a cast link and survives junk", () => {
    const o = tvOptions({ level: "island-party", botFill: true, mode: "timed", minutes: 3 });
    const enc = encodeTvOptions(o);
    expect(enc).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeTvOptions(enc)).toEqual(o);
    expect(decodeTvOptions("%%%not-base64")).toEqual(tvOptions());
    expect(decodeTvOptions(btoa(JSON.stringify({ capacity: 99, visibility: "public", botCount: 99 })))).toMatchObject({ capacity: 8, visibility: "private", botCount: 7 });
    expect(decodeTvOptions(null)).toEqual(tvOptions());
  });
  it("builds the phone join link (and keeps the same-browser test channel)", () => {
    expect(padLink("https://x.test/", "ABCD")).toBe("https://x.test/?pad=ABCD");
    expect(padLink("https://x.test/", "ABCD", true)).toBe("https://x.test/?pad=ABCD&local-link");
  });
});

describe("TV couch join address", () => {
  it("keeps a real address as it is (GitHub Pages, a LAN IP), without the query", () => {
    expect(joinBase("https://bamf69.github.io/yeetpowder/?tv&o=abc", ["192.168.1.20"])).toEqual({ base: "https://bamf69.github.io/yeetpowder/", warning: "" });
    expect(joinBase("https://192.168.1.20:5180/?tv", [])).toEqual({ base: "https://192.168.1.20:5180/", warning: "" });
  });
  it("swaps localhost for the computer's network address, keeping port and path", () => {
    expect(joinBase("https://localhost:5180/?tv", ["192.168.1.20", "10.0.0.5"]).base).toBe("https://192.168.1.20:5180/");
    expect(joinBase("http://127.0.0.1:4173/game/?tv", ["10.0.0.5"]).base).toBe("http://10.0.0.5:4173/game/");
  });
  it("warns when localhost is all it has", () => {
    const r = joinBase("http://localhost:4173/?tv", []);
    expect(r.base).toBe("http://localhost:4173/");
    expect(r.warning).toMatch(/localhost/);
  });
});

describe("TV couch start", () => {
  it("lets two phones warm up, then the owner (first seat) starts the match", () => {
    const room = new Room("TV", tvOptions());
    const owner = room.join(), second = room.join();
    steps(room, 10);
    expect(room.match.phase).toBe("waiting"); // two of four seats: no auto start without bots
    room.begin(second); steps(room, 1);
    expect(room.match.phase).toBe("waiting"); // only the owner may start
    room.begin(owner); steps(room, 1);
    expect(room.match.phase).toBe("playing");
  });
  it("refuses to start a bot-less room with one player, and a rematch needs START again", () => {
    const room = new Room("TV", tvOptions({ mode: "kills", scoreLimit: 1 }));
    const owner = room.join();
    room.begin(owner); steps(room, 5);
    expect(room.match.phase).toBe("waiting");
    room.join(); room.begin(owner); steps(room, 1);
    expect(room.match.phase).toBe("playing");
    room.sim.kos[owner] = 1; steps(room, 1);
    expect(room.match.phase).toBe("finished");
    room.restart(owner); steps(room, Math.round(1 / TUNING.step));
    expect(room.match.phase).toBe("waiting");
  });
  it("reports each seat's held aim for the TV's zoom", () => {
    const room = new Room("TV", tvOptions());
    const s = room.join(); room.join();
    room.push(s, [{ ...room.heldInput(s), seq: 1, dYaw: 0.2, dPitch: 0, aiming: true, jump: true }]);
    steps(room, 1);
    expect(room.heldInput(s).aiming).toBe(true);
    expect(room.heldInput(s).jump).toBe(false); // one-shot presses are not "held"
  });
});

describe("TV couch input backlog", () => {
  const input = (seq: number, extra: Partial<NetInput> = {}): NetInput => ({ ...NO_INPUT, seq, dYaw: 0.01, dPitch: -0.02, ...extra });
  it("folds the oldest inputs into one, keeping look, taps and the newest held state", () => {
    const q = Array.from({ length: 20 }, (_, i) => input(i + 1, i === 2 ? { jump: true } : i === 5 ? { select: 3 } : i === 7 ? { fireHeld: true, aiming: true } : {}));
    const out = collapseQueue(q, 12);
    expect(out).toHaveLength(12);
    expect(out[0].seq).toBe(9);
    expect(out[0].dYaw).toBeCloseTo(0.09);
    expect(out[0].dPitch).toBeCloseTo(-0.18);
    expect(out[0].jump).toBe(true);
    expect(out[0].select).toBe(3);
    expect(out[0].fireHeld).toBe(false); // held state is the newest folded input's (seq 9), not an older one's
    expect(out.slice(1).map((i) => i.seq)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(collapseQueue(q.slice(0, 5), 12)).toHaveLength(5);
  });
  it("keeps a TV seat at most 0.1 s behind, while an online room stays exact", () => {
    const tv = new Room("TV", tvOptions()); tv.maxLag = TV_MAX_LAG;
    const s = tv.join(); tv.join();
    tv.push(s, Array.from({ length: 100 }, (_, i) => input(i + 1)));
    tv.step();
    expect(tv.acks[s]).toBe(100 - TV_MAX_LAG + 1); // the backlog folded: one step reached input 89
    const online = new Room("ON", tvOptions());
    const o = online.join(); online.join();
    online.push(o, Array.from({ length: 100 }, (_, i) => input(i + 1)));
    online.step();
    expect(online.acks[o]).toBe(1);
  });
});

describe("TV couch QR scan", () => {
  it("reads the TV code from a join link or a bare code, and nothing else", async () => {
    const { tvCodeFrom } = await import("../src/shell/qrScan");
    expect(tvCodeFrom("https://bamf69.github.io/yeetpowder/?pad=KPTM")).toBe("KPTM");
    expect(tvCodeFrom("https://192.168.1.20:5180/?pad=abcd&local-link")).toBe("ABCD");
    expect(tvCodeFrom(" wxyz ")).toBe("WXYZ");
    expect(tvCodeFrom("https://example.com/?room=ABCD")).toBe("");
    expect(tvCodeFrom("hello world")).toBe("");
    expect(tvCodeFrom("https://x.test/?pad=AB")).toBe("");
  });
});
