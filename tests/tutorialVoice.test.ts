import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tutorialTake, voiceDevice } from "../src/core/yeet/tutorialVoice";
import listed from "../data/tutorial_voice.json";

const has = (id: string) => listed.includes(id);

describe("Rex tutorial takes", () => {
  it("matches the spoken buttons to the device in hand", () => {
    expect(voiceDevice(false, "keyboard", "auto")).toBe("kbm");
    expect(voiceDevice(true, "touch", "auto")).toBe("touch");
    expect(voiceDevice(true, "pad_playstation", "auto")).toBe("playstation");
    expect(voiceDevice(false, "pad_generic", "auto")).toBe("pad");
    expect(voiceDevice(false, "pad_generic", "xbox")).toBe("xbox");
    expect(tutorialTake("heal", "kbm", has)).toBe("heal.kbm");
    expect(tutorialTake("heal", "touch", has)).toBe("heal.touch");
    expect(tutorialTake("heal", "xbox", has)).toBe("heal.pad");
    expect(tutorialTake("heal", "playstation", has)).toBe("heal.ps");
    expect(tutorialTake("dummy", "playstation", has)).toBe("dummy.pad"); // names no letter
    expect(tutorialTake("heal", "pad", has)).toBe("heal"); // unknown pad: no letters
    expect(tutorialTake("dummy", "pad", has)).toBe("dummy.pad");
    expect(tutorialTake("walls", "kbm", has)).toBe("walls"); // one take for everyone
    expect(tutorialTake("reaper-cartwheel", "kbm", has, true)).toBe("reaper-cartwheel");
  });

  it("has a recording for every line in the script and every listed id", () => {
    const script = Object.keys(JSON.parse(readFileSync("assets_src/voice/tutorial/rex-lines.json", "utf8")));
    for (const id of listed) expect(existsSync(`public/assets/audio/vo/tutorial/${id}.mp3`), id).toBe(true);
    expect([...listed].sort()).toEqual(script.sort());
  });
});
