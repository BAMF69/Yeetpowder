// Set dressing (dressing.ts): drawn only, so nothing else would notice a lamp hanging in mid-air or too many lights.
import { describe, expect, it } from "vitest";
import { dressingFor, MAX_REAL_LIGHTS } from "../src/core/yeet/dressing";
import { levelById } from "../src/core/yeet/levels";

const OUT = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

describe("set dressing", () => {
  it("dresses the compound and both Industrial Yards, and nothing else", () => {
    for (const id of ["compound", "industrial", "industrial-party"]) expect(dressingFor(id), id).not.toBeNull();
    for (const id of ["coliseum", "junkyard", "island-party", "duel"]) expect(dressingFor(id), id).toBeNull();
  });
  it.each(["compound", "industrial", "industrial-party"])("%s: hangs every wall lamp on a wall, facing open space", (id) => {
    const boxes = levelById(id).arena.boxes.filter((b) => b.prop !== "scenery");
    const solid = (x: number, y: number, z: number) => boxes.some((b) => x > b.min.x && x < b.max.x && y > b.min.y && y < (b.drawTop ?? b.max.y) && z > b.min.z && z < b.max.z);
    for (const l of dressingFor(id)!.lamps.filter((k) => k.kind === "wall")) {
      const [ox, oz] = OUT[l.facing];
      expect(solid(l.x - ox * 0.05, l.y, l.z - oz * 0.05), `lamp ${l.x},${l.y},${l.z} has no wall behind it`).toBe(true);
      expect(solid(l.x + ox * 0.5, l.y, l.z + oz * 0.5), `lamp ${l.x},${l.y},${l.z} is buried`).toBe(false);
    }
  });
  it("stays inside the real-light budget", () => {
    for (const id of ["compound", "industrial", "industrial-party"])
      expect(dressingFor(id)!.lamps.filter((l) => l.real).length, id).toBeLessThanOrEqual(MAX_REAL_LIGHTS);
  });
});
