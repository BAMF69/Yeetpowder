// Rex's tutorial takes: only some are loaded when the audio player is made, and that must not crash it
// (playtest 2026-12-17: "audio file vo/tutorial/pistol.pad.mp3 is not loaded" on opening the Tutorial).
import { describe, expect, it } from "vitest";
import { AudioPlayer, type EventsFile } from "../src/shell/audioPlayer";

const node = () => ({ connect: () => node(), gain: { value: 1, setValueAtTime() {} } });
const ctx = { createGain: node, destination: node(), currentTime: 0 } as unknown as AudioContext;
const buffer = { duration: 2 } as AudioBuffer;
const file = (lazy?: boolean) => ({ bus: "dialogue", files: ["a.mp3"], max_voices: 1, ...(lazy ? { lazy } : {}) });
const data = (events: EventsFile["events"]): EventsFile => ({ version: 1, buses: { master: {}, dialogue: { parent: "master" } }, events });

describe("AudioPlayer with lazily loaded files", () => {
  it("is made even when a lazy event's file is not loaded yet", () => {
    expect(() => new AudioPlayer(ctx, data({ take: file(true) }), {})).not.toThrow();
  });
  it("still fails loudly for an ordinary event whose file is missing", () => {
    expect(() => new AudioPlayer(ctx, data({ take: file() }), {})).toThrow(/not loaded/);
  });
  it("reads a loaded lazy file's length as usual", () => {
    const player = new AudioPlayer(ctx, data({ take: file(true) }), { "a.mp3": buffer });
    expect(player.director).toBeDefined();
  });
});
