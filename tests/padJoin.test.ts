import { describe, expect, it } from "vitest";
import { PadJoinWatch, type PadLike } from "../src/core/yeet/padJoin";

const pad = (...down: number[]): PadLike => ({
  connected: true,
  buttons: Array.from({ length: 17 }, (_, b) => ({ pressed: down.includes(b), value: down.includes(b) ? 1 : 0 })),
});

describe("PadJoinWatch: press A to join", () => {
  it("claims the first pad used as player 1's and never joins it", () => {
    const w = new PadJoinWatch();
    expect(w.step([pad(0)], false)).toBeNull();
    expect(w.primary).toBe(0);
    expect(w.step([pad()], false)).toBeNull();
    expect(w.step([pad(9)], false)).toBeNull(); // player 1's START is the pause menu
  });

  it("a second pad joins with A, on the press only", () => {
    const w = new PadJoinWatch();
    w.step([pad(0), pad()], false);
    expect(w.step([pad(), pad(0)], false)).toBe(1);
    expect(w.step([pad(), pad(0)], false)).toBeNull(); // held, not pressed again
    expect(w.step([pad(), pad()], false)).toBeNull();
    expect(w.step([pad(), pad(9)], false)).toBeNull(); // START pauses, it does not join
  });

  it("other buttons on a second pad do not join", () => {
    const w = new PadJoinWatch();
    w.step([pad(0), pad()], false);
    expect(w.step([pad(), pad(4)], false)).toBeNull();
  });

  it("with player 1 on keyboard and mouse, any pad joins", () => {
    const w = new PadJoinWatch();
    expect(w.step([pad(0)], true)).toBe(0);
    expect(w.primary).toBeNull();
  });

  it("a disconnected player 1 pad frees the claim", () => {
    const w = new PadJoinWatch();
    w.step([pad(0)], false);
    w.step([null], false);
    expect(w.primary).toBeNull();
  });
});
