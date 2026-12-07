import { describe, expect, it } from "vitest";
import { NO_INPUT } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";
import { Predictor } from "../src/net/predict";
import { Room } from "../src/net/room";
import { roomOptions } from "../src/net/roomOptions";
import { displayedSeats } from "../src/net/roomSeats";

describe("shared displays", () => {
  it("moves a seat between displays without losing its player or resetting its inputs", () => {
    const room = new Room("ABCD", { capacity: 4, botFill: false });
    const host = room.join(undefined, false, "both");
    const phone = room.join(undefined, false, "shared");
    room.begin(host);
    room.step();
    const p = room.sim.players[phone];
    p.hp = 41;
    room.sim.kos[phone] = 3;
    room.push(phone, [{ ...NO_INPUT, seq: 24, dYaw: 0, dPitch: 0 }]);
    room.step();
    expect(displayedSeats(room.present, room.displays)).toEqual([host, phone]);

    expect(room.setDisplay(phone, "device")).toBe(true);
    expect(displayedSeats(room.present, room.displays)).toEqual([host]);
    expect(room.setDisplay(phone, "both")).toBe(true);
    expect(room.snapshot(false)).toMatchObject({ acks: [0, 24, 0, 0], displays: ["both", "both", "device", "device"] });
    expect(room.sim.players[phone]).toBe(p);
    expect(p.hp).toBe(41);
    expect(room.sim.kos[phone]).toBe(3);

    const predictor = new Predictor(phone, room.options, 25);
    predictor.onSnapshot(room.snapshot(false));
    expect(predictor.local(NO_INPUT, 0, 0).msg.seq).toBe(26);
  });

  it("caps the shared output at four views while keeping the other seats playable", () => {
    const room = new Room("WXYZ", { capacity: 8, botFill: false });
    const slots = Array.from({ length: 5 }, () => room.join(undefined, false, "shared"));
    expect(slots).toEqual([0, 1, 2, 3, 4]);
    expect(displayedSeats(room.present, room.displays)).toEqual([0, 1, 2, 3]);
    expect(room.setDisplay(4, "both")).toBe(false);
    room.setDisplay(0, "device");
    expect(room.setDisplay(4, "both")).toBe(true);
    expect(displayedSeats(room.present, room.displays)).toEqual([1, 2, 3, 4]);
    room.leave(4);
    expect(room.displays[4]).toBe("device");
  });
});

describe("practice rooms", () => {
  it.each(["sandbox", "tutorial"] as const)("runs %s with more than one player and never applies a score limit", (practice) => {
    const options = roomOptions({ practice, capacity: 4, invincible: true });
    const room = new Room("TEST", options);
    const first = room.join(), second = room.join();
    room.step();
    expect(room.match.phase).toBe("playing");
    expect(room.sim.level.name).toBe(practice === "sandbox" ? "Sandbox" : "Tutorial");
    expect(room.sim.dummies.length).toBeGreaterThan(0);
    expect(room.sim.players[first].pos).not.toEqual(room.sim.players[second].pos);
    room.sim.kos[first] = 100;
    room.step();
    expect(room.match.phase).toBe("playing");
    expect(room.sim.level.invincible).toBe(true);
    expect(room.sim.level.infiniteHp).toBeUndefined();
  });

  it("can make Sandbox damageable while Tutorial keeps players invincible", () => {
    const damageable = new Room("ABCD", { practice: "sandbox" });
    const safe = new Room("EFGH", { practice: "tutorial", invincible: false });
    for (const room of [damageable, safe]) {
      room.join(); room.join();
      const sim = room.sim;
      for (const dummy of sim.dummies) dummy.down = Infinity;
      sim.players[0].pos = { x: 0, y: 0, z: 14 };
      sim.players[1].pos = { x: 0, y: 0, z: 10 };
      sim.players[0].yaw = 0;
      room.push(0, [{ ...NO_INPUT, seq: 1, firePressed: true, dYaw: 0, dPitch: 0 }]);
      room.step();
    }
    expect(damageable.sim.players[1].hp).toBeLessThan(TUNING.player.hp);
    expect(safe.sim.players[1].hp).toBe(TUNING.player.hp);
  });
});
