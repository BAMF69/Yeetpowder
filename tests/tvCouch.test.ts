// TV couch rules (ADR 0010): seats, view order, the cast link's options and the owner's START.
import { describe, expect, it } from "vitest";
import { couchViews, splitFov } from "../src/core/yeet/couch";
import { TUNING } from "../src/core/yeet/tuning";
import { Room } from "../src/net/room";
import { joinBase, decodeTvOptions, encodeTvOptions, padLink, seatName, tvHasSeat, tvOptions, tvViewSlots, TV_SEATS } from "../src/net/tvCouch";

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
    const room = new Room("TV", tvOptions({ botFill: true }));
    const a = room.join(), b = room.join(), c = room.join();
    expect(tvViewSlots(room.present)).toEqual([a, b, c]);
    room.leave(b);
    expect(tvViewSlots(room.present)).toEqual([a, c]);
    expect(room.join()).toBe(b); // the next phone takes the freed seat (and its place in the views)
  });
  it("keeps TV rooms private with four human seats, or eight combatants with bots", () => {
    expect(tvOptions()).toMatchObject({ capacity: TV_SEATS, botFill: false, visibility: "private", level: "coliseum" });
    expect(tvOptions({ botFill: true, visibility: "public" })).toMatchObject({ capacity: 8, botFill: true, visibility: "private" });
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

describe("TV couch links", () => {
  it("round-trips room options through a cast link and survives junk", () => {
    const o = tvOptions({ level: "island-party", botFill: true, mode: "timed", minutes: 3 });
    const enc = encodeTvOptions(o);
    expect(enc).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeTvOptions(enc)).toEqual(o);
    expect(decodeTvOptions("%%%not-base64")).toEqual(tvOptions());
    expect(decodeTvOptions(btoa(JSON.stringify({ capacity: 99, visibility: "public" })))).toMatchObject({ capacity: TV_SEATS, visibility: "private" });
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
