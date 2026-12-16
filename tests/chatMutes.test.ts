import { describe, expect, it } from "vitest";
import { ChatMutes } from "../src/net/chatMutes";

describe("ChatMutes", () => {
  it("mutes and unmutes by seat, and lists in seat order", () => {
    const m = new ChatMutes();
    m.mute(3, "Charlie"); m.mute(1, "Bravo");
    expect(m.has(3) && m.has(1) && !m.has(2)).toBe(true);
    expect(m.list()).toEqual([{ slot: 1, name: "Bravo" }, { slot: 3, name: "Charlie" }]);
    m.unmute(1);
    expect(m.has(1)).toBe(false);
    expect(m.list()).toEqual([{ slot: 3, name: "Charlie" }]);
  });

  it("forgets a mute when the seat empties, so the next player there is not muted", () => {
    const m = new ChatMutes();
    m.mute(1, "Bravo"); m.mute(2, "Charlie");
    m.forgetAbsent([true, false, true]);
    expect(m.list()).toEqual([{ slot: 2, name: "Charlie" }]);
    m.forgetAbsent([]);
    expect(m.list()).toEqual([]);
  });

  it("ignores impossible seats", () => {
    const m = new ChatMutes();
    for (const slot of [-1, 1.5, NaN]) m.mute(slot, "x");
    expect(m.list()).toEqual([]);
  });
});
