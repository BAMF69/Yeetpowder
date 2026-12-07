import { afterEach, describe, expect, it, vi } from "vitest";
import { FpsInput } from "../src/game/fpsInput";

function setup() {
  const win = new EventTarget();
  const canvas = new EventTarget() as HTMLElement;
  const doc = Object.assign(new EventTarget(), {
    pointerLockElement: canvas as HTMLElement | null,
    hasFocus: () => true,
    exitPointerLock: () => { doc.pointerLockElement = null; },
  });
  let now = 0;
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("performance", { now: () => now });
  const input = new FpsInput(canvas);
  return { win, doc, input, canvas, at: (time: number) => { now = time; },
    move: (x: number, y: number) => win.dispatchEvent(Object.assign(new Event("mousemove"), { movementX: x, movementY: y })) };
}

afterEach(() => vi.unstubAllGlobals());

describe("pointer-lock mouse look", () => {
  it("keeps a guarded click when both mouse buttons come up before the next frame", () => {
    const { input, win } = setup();
    for (const [type, button, buttons] of [["mousedown", 2, 2], ["mousedown", 0, 3], ["mouseup", 0, 2], ["mouseup", 2, 0]] as const) {
      win.dispatchEvent(Object.assign(new Event(type), { button, buttons }));
    }
    expect(input.take()).toMatchObject({ firePressed: true, aimHeld: false, aimedFirePressed: true });
    expect(input.take().aimedFirePressed).toBe(false);
  });
  it("preserves ordinary movement and drops the delta accumulated during a stalled frame", () => {
    const { input, move, at } = setup();
    move(5, -2);
    at(16);
    expect(input.take()).toMatchObject({ dx: 5, dy: -2 });
    move(100, 80);
    move(100, 80);
    at(216);
    expect(input.take()).toMatchObject({ dx: 0, dy: 0 });
    move(4, 3);
    at(232);
    expect(input.take()).toMatchObject({ dx: 4, dy: 3 });
  });

  it("bounds a burst and drops pending movement on blur or relock", () => {
    const { input, win, doc, canvas, move, at } = setup();
    move(600, 800);
    at(16);
    const frame = input.take();
    expect(Math.hypot(frame.dx, frame.dy)).toBeCloseTo(160);
    move(20, 10);
    win.dispatchEvent(new Event("blur"));
    expect(input.take()).toMatchObject({ dx: 0, dy: 0 });
    move(10, -10);
    doc.pointerLockElement = null;
    doc.dispatchEvent(new Event("pointerlockchange"));
    doc.pointerLockElement = canvas;
    doc.dispatchEvent(new Event("pointerlockchange"));
    expect(input.take()).toMatchObject({ dx: 0, dy: 0 });
  });
});
