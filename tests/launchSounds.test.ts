import { describe, expect, it } from "vitest";
import { launchEvent, launchEvents } from "../src/game/yeet/launchSounds";

describe("launch sounds", () => {
  const all = () => true;
  it("splits small and large by speed", () => {
    expect(launchEvent(13, all)).toBe("yeet_small");
    expect(launchEvent(20.9, all)).toBe("yeet_small");
    expect(launchEvent(21, all)).toBe("yeet_large");
    expect(launchEvent(32, all)).toBe("yeet_large");
  });
  it("falls back to the whistle without the private takes", () => {
    expect(launchEvent(30, () => false)).toBe("whistle");
    expect(launchEvents({})).toEqual({});
  });
  it("makes one event per size, holding every take for the player to pick from", () => {
    const events = launchEvents({ small: ["a", "b"], large: ["c", "d"] });
    expect(events.yeet_small.files).toEqual(["a", "b"]);
    expect(events.yeet_large.files).toEqual(["c", "d"]);
  });
});
