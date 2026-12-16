import { describe, expect, it } from "vitest";
import { Room } from "../src/net/room";
import { quickOptions, roomOptions } from "../src/net/roomOptions";
import { CHAT, incomingChat } from "../src/net/chatFilter";

/** A private two-seat room with named humans. */
function duo() {
  const room = new Room("CHAT", roomOptions({ capacity: 2, botFill: false }));
  const a = room.join({ name: "Alpha", operator: "navy" });
  const b = room.join({ name: "Bravo", operator: "navy" });
  return { room, a, b };
}

describe("Room.say", () => {
  it("sends a seated player's line, with their name, filtered", () => {
    const { room, a } = duo();
    expect(room.say(a, "this is shit", 0)).toEqual({ line: { t: "chat", slot: a, name: "Alpha", text: "this is s***" } });
  });

  it("tells the sender when personal information was removed, and still sends the rest", () => {
    const { room, a } = duo();
    const said = room.say(a, "call me at 555-123-4567 ok", 0);
    expect(said.line?.text).toBe(`call me at ${CHAT.mark} ok`);
    expect(said.note).toMatch(/removed/i);
  });

  it("sends nothing, and says why, for a line that is only personal information", () => {
    const { room, a } = duo();
    const said = room.say(a, "5551234567", 0);
    expect(said.line).toBeNull();
    expect(said.note).toMatch(/personal information/i);
  });

  it("ignores empty lines, empty seats, spectators (slot -1) and out-of-range slots", () => {
    const { room, a } = duo();
    expect(room.say(a, "   ", 0).line).toBeNull();
    expect(room.say(-1, "hello", 0).line).toBeNull();
    expect(room.say(7, "hello", 0).line).toBeNull();
    room.leave(a);
    expect(room.say(a, "hello", 0).line).toBeNull();
  });

  it("never lets a bot talk", () => {
    const room = new Room("BOTS", quickOptions());
    const human = room.join();
    const bot = room.bots.findIndex((b) => b);
    expect(bot).toBeGreaterThanOrEqual(0);
    expect(room.say(bot, "hello", 0).line).toBeNull();
    expect(room.say(human, "hello", 0).line?.text).toBe("hello");
  });

  it("slows a flood, drops a repeat, and gives a seat that left a fresh start", () => {
    const { room, a, b } = duo();
    for (let i = 0; i < CHAT.burst; i++) expect(room.say(a, `line ${i}`, i).line).not.toBeNull();
    expect(room.say(a, "one more", 5)).toEqual({ line: null, note: "Slow down." });
    expect(room.say(b, "my turn", 5).line).not.toBeNull(); // another seat is not slowed
    expect(room.say(b, "my turn", 6).line).toBeNull(); // the same line again at once
    room.leave(a);
    const again = room.join({ name: "Alpha2", operator: "navy" });
    expect(room.say(again, "fresh", 7).line?.name).toBe("Alpha2");
  });

  it("copes with anything a hostile client sends as the text", () => {
    const { room, a } = duo();
    for (const raw of [undefined, null, 42, {}, [], "\u0000‮", "x".repeat(1_000_000)]) expect(() => room.say(a, raw, 0)).not.toThrow();
  });
});

describe("incomingChat (checked again on arrival)", () => {
  it("accepts a clean line and cleans a name", () => {
    expect(incomingChat({ t: "chat", slot: 1, name: "  Bravo​ ", text: "gg" })).toEqual({ slot: 1, name: "Bravo", text: "gg" });
  });
  it("filters a line an unfiltered host let through", () => {
    expect(incomingChat({ slot: 0, name: "Mod", text: "text me 555 123 4567" })?.text).toBe(`text me ${CHAT.mark}`);
    expect(incomingChat({ slot: 0, name: "Mod", text: "you fucker" })?.text).toBe("you f*****");
  });
  it("drops what is malformed or empty", () => {
    for (const m of [null, 3, "x", { slot: "1", text: "hi" }, { slot: -1, text: "hi" }, { slot: 99, text: "hi" }, { slot: 1.5, text: "hi" },
      { slot: 0, text: 5 }, { slot: 0, text: "" }, { slot: 0, text: "555-123-4567" }]) expect(incomingChat(m)).toBeNull();
  });
  it("falls back to a seat name when the name is empty", () => {
    expect(incomingChat({ slot: 2, name: "", text: "hi" })?.name).toBe("Player 3");
  });
});
