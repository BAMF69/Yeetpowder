// The animated title card: the letters must end exactly on the card, stay on screen, and every sound must exist.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLS, FPS, ROWS, simulate } from "../src/shell/titleIntro/ragdoll";
import { introWanted } from "../src/shell/titleIntro/onTitle";
import { cueSheet, NAME, stingCues, WELCOME } from "../src/shell/titleIntro/sound";
import { CARD, PHYS, STING, T } from "../src/shell/titleIntro/timeline";

const atlas = JSON.parse(readFileSync("public/assets/ui/intro/atlas.json", "utf8")) as Record<string, { x: number; y: number; w: number; h: number }>;
const homes = Array.from({ length: 10 }, (_, i) => atlas["letter" + i]!);
const run = simulate(homes);

describe("title intro", () => {
  it("lasts 5 seconds", () => {
    expect(T.end).toBe(5);
    expect(run.frames).toHaveLength(T.end * FPS + 1);
  });

  it("ends with every letter in its place on the title art", () => {
    const last = run.frames.at(-1)!;
    homes.forEach((home, i) => {
      expect(last[i]![0]).toBeCloseTo(home.x, 2);
      expect(last[i]![1]).toBeCloseTo(home.y, 2);
      expect(last[i]![COLS * ROWS * 2 - 2]).toBeCloseTo(home.x + home.w, 2);
      expect(last[i]![COLS * ROWS * 2 - 1]).toBeCloseTo(home.y + home.h, 2);
    });
  });

  it("keeps the flying letters on the card", () => {
    let left = Infinity, right = -Infinity, low = -Infinity;
    for (const frame of run.frames.slice(Math.ceil(T.boom * FPS) + 1)) {
      for (const letter of frame) {
        for (let k = 0; k < letter.length; k += 2) {
          left = Math.min(left, letter[k]!);
          right = Math.max(right, letter[k]!);
          low = Math.max(low, letter[k + 1]!);
        }
      }
    }
    expect(left).toBeGreaterThan(0);
    expect(right).toBeLessThan(CARD.w);
    expect(low).toBeLessThan(PHYS.floor + 25);
  });

  it("flops, then gets up: one takeoff and one landing per letter, before the barrel", () => {
    expect(run.impacts.filter((h) => h.kind === "thud").length).toBeGreaterThan(5);
    for (const kind of ["takeoff", "land"] as const) {
      expect(run.impacts.filter((h) => h.kind === kind).map((h) => h.letter).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
    expect(Math.max(...run.impacts.map((h) => h.t))).toBeLessThan(T.barrel);
  });

  it("plays the same way every time", () => {
    expect(simulate(homes).impacts).toEqual(run.impacts);
  });

  it("only asks for sound files the game ships", () => {
    const cues = cueSheet(run.impacts);
    for (const cue of cues) expect(existsSync("public/assets/audio/" + cue.file), cue.file).toBe(true);
    expect(cues.every((c) => c.at >= 0 && c.at < T.end)).toBe(true);
  });

  it("leaves Rex's welcome room to be heard", () => {
    const cues = cueSheet(run.impacts);
    expect(cues.filter((c) => c.file === WELCOME.file)).toHaveLength(1);
    const under = cues.filter((c) => c.at > WELCOME.at && c.at < T.shot);
    expect(under.every((c) => c.gain <= 0.4)).toBe(true);
    expect(under.length).toBeLessThanOrEqual(1);
    expect(cues.length).toBeLessThanOrEqual(10);
  });

  it("stays off the title screen in scripted runs and for reduced motion", () => {
    expect(introWanted(null, false, false)).toBe(true);
    expect(introWanted("menus", false, false)).toBe(false);
    expect(introWanted(null, true, false)).toBe(false);
    expect(introWanted(null, false, true)).toBe(false);
  });
});

describe("title sting", () => {
  it("is 1.5 s: barrel, gunshot, then the whole name before the end", () => {
    const cues = stingCues();
    const voice = cues.find((c) => c.file === WELCOME.file)!;
    expect(STING.end).toBe(1.5);
    expect(STING.barrel).toBeLessThan(STING.shot);
    expect(voice.at).toBeGreaterThan(STING.shot);
    expect(voice.at + NAME.length).toBeLessThanOrEqual(STING.end);
    for (const cue of cues) expect(existsSync("public/assets/audio/" + cue.file), cue.file).toBe(true);
  });
});
