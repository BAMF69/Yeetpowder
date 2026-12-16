// ---------------------------------------------------------------------------
// botChat.test.ts
// Purpose : Bots that talk in the room chat (botChat.ts, Room.takeChat): every line passes the chat filter as is,
//           typos are one small slip, the banter is paced (one line per room gap, a cooldown per bot), and a real
//           bot room greets at the start, trash talks after knockouts and says gg at the end.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { BOT_CHAT, BotBanter, typo, type Talker } from "../src/core/yeet/botChat";
import { PERSONAS } from "../src/core/yeet/botPersonas";
import { CHAT, filterChat } from "../src/net/chatFilter";
import { Room } from "../src/net/room";
import { roomOptions } from "../src/net/roomOptions";
import type { ChatLine } from "../src/net/protocol";

const ALL = [...BOT_CHAT.greet, ...BOT_CHAT.ggWin, ...BOT_CHAT.ggLose, ...BOT_CHAT.taunt,
  ...PERSONAS.flatMap((p) => BOT_CHAT.personaTaunt[p])];

/** Edit distance, to check a typo is one slip. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

const bot = (slot: number, skill: Talker["skill"] = "medium"): Talker => ({ slot, skill, persona: PERSONAS[slot % 3] });

describe("bot chat lines", () => {
  it("passes the room's chat filter unchanged and fits the line limit", () => {
    for (const line of ALL) {
      expect(line.length).toBeLessThanOrEqual(CHAT.maxLength);
      expect(filterChat(line)).toMatchObject({ ok: true, text: line, hidden: false });
    }
  });
  it("makes a typo one small slip (a swap counts as two edits)", () => {
    let seed = 1;
    const roll = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (const line of ALL) for (let k = 0; k < 5; k++) {
      expect(distance(line, typo(line, roll))).toBeLessThanOrEqual(2);
    }
    expect(typo("L", roll)).toBe("L"); // too short to slip
  });
});

describe("BotBanter pacing", () => {
  it("spaces lines from different bots by the room gap, so eight bots never flood the feed", () => {
    const banter = new BotBanter(5);
    banter.matchEnd([0, 1, 2, 3, 4, 5, 6].map((s) => bot(s)), [0], 0);
    const times: number[] = [];
    for (let t = 0; t < 60; t += 0.05) if (banter.take(t).length) times.push(t);
    expect(times.length).toBeGreaterThan(1);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(BOT_CHAT.roomGap - 1e-9);
  });
  it("keeps one bot quiet for its cooldown after it talks", () => {
    const banter = new BotBanter(9);
    const said: number[] = [];
    for (let t = 0; t < 120; t += 0.5) { banter.knockout(bot(0), t); for (const _ of banter.take(t)) said.push(t); }
    expect(said.length).toBeGreaterThan(1);
    for (let i = 1; i < said.length; i++) expect(said[i] - said[i - 1]).toBeGreaterThanOrEqual(BOT_CHAT.botCooldown);
  });
  it("lets winners gloat and the rest say gg", () => {
    const banter = new BotBanter(3);
    banter.matchEnd([0, 1, 2, 3, 4, 5, 6].map((s) => bot(s, "hard")), [0], 0);
    const lines = Array.from({ length: 400 }, (_, i) => banter.take(i * 0.1)).flat();
    const plain = (t: string) => ALL.find((l) => l.toLowerCase() === t.toLowerCase() || distance(l.toLowerCase(), t.toLowerCase()) <= 2);
    for (const l of lines) {
      const list = l.slot === 0 ? BOT_CHAT.ggWin : BOT_CHAT.ggLose;
      expect(list.some((g) => distance(g.toLowerCase(), l.text.toLowerCase()) <= 2), `${l.slot}: ${l.text} (${plain(l.text)})`).toBe(true);
    }
  });
  it("never has two bots echo the same greeting", () => {
    const banter = new BotBanter(11);
    banter.matchStart([0, 1, 2, 3, 4, 5, 6].map((s) => bot(s, "hard")), 0);
    const said = Array.from({ length: 400 }, (_, i) => banter.take(i * 0.1)).flat().map((l) => l.text.toLowerCase());
    expect(said.length).toBeGreaterThan(1);
    expect(new Set(said).size).toBe(said.length);
  });
  it("drops a bot's pending line when its seat changes hands", () => {
    const banter = new BotBanter(4);
    for (let i = 0; i < 20; i++) banter.matchStart([bot(2)], 0);
    banter.forget(2);
    expect(Array.from({ length: 200 }, (_, i) => banter.take(i * 0.1)).flat()).toEqual([]);
  });
});

describe("bots talking in a room", () => {
  it("greets when play starts, trash talks after knockouts and says gg at the end, under bot names", () => {
    const room = new Room("TALK", roomOptions({ capacity: 8, botFill: true, scoreLimit: 3, level: "coliseum" }));
    const me = room.join({ name: "BAMF69", operator: "navy~pink" });
    const lines: { at: number; line: ChatLine; phase: string }[] = [];
    let finishedAt = -1;
    for (let i = 0; i < 120 * 60 * 6 && (finishedAt < 0 || i < finishedAt + 120 * 10); i++) {
      room.step();
      if (finishedAt < 0 && room.match.phase === "finished") finishedAt = i;
      for (const line of room.takeChat()) lines.push({ at: i, line, phase: room.match.phase });
    }
    expect(finishedAt).toBeGreaterThan(0);
    expect(lines.every(({ line }) => line.slot !== me && room.bots[line.slot] && line.name === room.profiles[line.slot].name)).toBe(true);
    const near = (list: readonly string[], text: string) => list.some((l) => distance(l.toLowerCase(), text.toLowerCase()) <= 2);
    const early = lines.filter((l) => l.at < 120 * 8);
    expect(early.some((l) => near(BOT_CHAT.greet, l.line.text))).toBe(true);
    const fight = lines.filter((l) => l.at >= 120 * 8 && l.phase === "playing");
    expect(fight.some((l) => near([...BOT_CHAT.taunt, ...PERSONAS.flatMap((p) => BOT_CHAT.personaTaunt[p])], l.line.text))).toBe(true);
    const end = lines.filter((l) => l.at > finishedAt);
    expect(end.some((l) => near([...BOT_CHAT.ggWin, ...BOT_CHAT.ggLose], l.line.text))).toBe(true);
  }, 60_000);
});
