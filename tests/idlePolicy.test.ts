// ---------------------------------------------------------------------------
// idlePolicy.test.ts
// Purpose : Remote seats that stop playing are warned, then removed (a bot takes over); playing resets the clock;
//           lobbies don't count; the host's own seat is never removed.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { Room } from "../src/net/room";
import { quickOptions } from "../src/net/roomOptions";
import { TUNING } from "../src/core/yeet/tuning";
import { IDLE, isActiveInput } from "../src/net/idlePolicy";
import { idleSecondsLeft } from "../src/game/net/idleBanner";
import type { NetInput } from "../src/net/protocol";

const STILL: NetInput = { moveX: 0, moveZ: 0, jump: false, firePressed: false, fireHeld: false, select: -1, reset: false,
  aiming: false, sprint: false, reload: false, slash: false, slashHeld: false, seq: 0, dYaw: 0, dPitch: 0 };
const run = (room: Room, seconds: number) => { for (let i = 0; i < Math.round(seconds / TUNING.step); i++) room.step(); };

function roomWithGuest() {
  const room = new Room("ABCD", quickOptions());
  const host = room.join(undefined, true);
  const guest = room.join();
  room.markRemote(guest);
  return { room, host, guest };
}

describe("idle remote players", () => {
  it("counts movement, looking and buttons as playing, and standing still as not", () => {
    expect(isActiveInput(STILL)).toBe(false);
    expect(isActiveInput({ ...STILL, moveZ: 1 })).toBe(true);
    expect(isActiveInput({ ...STILL, dYaw: 0.01 })).toBe(true);
    expect(isActiveInput({ ...STILL, fireHeld: true })).toBe(true);
    expect(isActiveInput({ ...STILL, moveX: 0.05 })).toBe(false); // stick drift
  });

  it("warns, then gives the seat to a bot and reports it once", () => {
    const { room, host, guest } = roomWithGuest();
    run(room, IDLE.warnAt + 1);
    expect(idleSecondsLeft(room.snapshot().afk, guest)).toBeGreaterThan(0);
    expect(idleSecondsLeft(room.snapshot().afk, host)).toBeNull();
    run(room, IDLE.kickAfter - IDLE.warnAt);
    expect(room.takeIdleKicks()).toEqual([guest]);
    expect(room.takeIdleKicks()).toEqual([]);
    expect(room.present[guest]).toBe(false);
    expect(room.present[host]).toBe(true); // the host's own seat is never removed
  });

  it("restarts the clock when the player plays", () => {
    const { room, guest } = roomWithGuest();
    let seq = 1;
    for (let t = 0; t < IDLE.kickAfter * 3; t += 20) {
      run(room, 20);
      room.push(guest, [{ ...STILL, seq: seq++, moveZ: 1 }]);
    }
    expect(room.takeIdleKicks()).toEqual([]);
    expect(room.present[guest]).toBe(true);
  });

  it("does not count while the room waits for its host to start", () => {
    const room = new Room("ABCD", { ...quickOptions(), visibility: "private", waitForHost: true });
    room.join(undefined, true);
    const guest = room.join();
    room.markRemote(guest);
    run(room, IDLE.kickAfter + 30);
    expect(room.takeIdleKicks()).toEqual([]);
  });
});
