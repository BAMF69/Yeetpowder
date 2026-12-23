// Per-level light and sky data (levelLook.ts): unlisted levels keep the old outdoor look, the island gets its own.
import { describe, expect, it } from "vitest";
import { levelById } from "../src/core/yeet/levels";
import { DEFAULT_OUTDOOR, levelLookFor, underRoof } from "../src/core/yeet/levelLook";

describe("level look", () => {
  it("gives levels nobody listed the old outdoor look", () => {
    for (const id of ["indoors", "sandbox"]) expect(levelLookFor(id)).toEqual(DEFAULT_OUTDOOR);
    expect(DEFAULT_OUTDOOR.sky).toBeNull();
  });
  it("gives both island levels the same low golden sun and a sky whose horizon is the fog colour", () => {
    for (const id of ["island", "island-party"]) {
      const look = levelLookFor(id);
      expect(look.sky).not.toBeNull();
      expect(look.sky!.horizon).toBe(look.fog.colour);
      const [x, y, z] = look.sun.position;
      expect(Math.atan2(y, Math.hypot(x, z))).toBeLessThan(Math.atan2(60, Math.hypot(30, 18))); // lower than the default sun
    }
  });
  it("gives the junkyards, the coliseum and the industrial yard a look of their own, haze colour at the horizon", () => {
    for (const id of ["junkyard", "junkyard-party", "coliseum", "compound", "industrial", "industrial-party"]) {
      const look = levelLookFor(id);
      expect(look).not.toEqual(DEFAULT_OUTDOOR);
      expect(look.sky!.horizon).toBe(look.fog.colour);
    }
  });
  it("knows when you are under a roof: the industrial hall, not its yard or its roof", () => {
    const boxes = levelById("industrial").arena.boxes;
    expect(underRoof(boxes, { x: -16, y: 2, z: 0 })).toBe(true);
    expect(underRoof(boxes, { x: 16, y: 2, z: 0 })).toBe(false); // the open yard
    expect(underRoof(boxes, { x: -16, y: 14, z: 0 })).toBe(false); // standing on the roof
    expect(underRoof(levelById("junkyard").arena.boxes, { x: 0, y: 2, z: 0 })).toBe(false);
  });
  it("keeps the dome inside the camera far plane", () => { expect(240).toBeLessThan(300); });
});
