// Shark Island's shallows ring and wet bands (islandShore.ts): which land gets them, and that the strips are shaped right.
import { describe, expect, it } from "vitest";
import { levelById } from "../src/core/yeet/levels";
import { ringStrip, ringWidth, shoreLand } from "../src/game/yeet/islandShore";

describe("island shore", () => {
  it("covers only land that stands in the water, on the two island levels", () => {
    expect(shoreLand(levelById("junkyard"))).toEqual([]);
    expect(shoreLand(levelById("coliseum"))).toEqual([]);
    const duel = shoreLand(levelById("island"));
    expect(duel).toHaveLength(5); // the island and four platforms; the hill stands on dry sand
    expect(duel.filter((l) => l.wet === "sand")).toHaveLength(1);
  });
  it("leaves the duel platforms' wet band to their sea-stack models, but not the Party's rock", () => {
    for (const l of shoreLand(levelById("island")).filter((l) => l.wet === "rock")) expect(l.band).toBe(false);
    expect(shoreLand(levelById("island-party")).some((l) => l.wet === "rock" && l.band)).toBe(true);
  });
  it("makes a wide ring for the island and a narrow one for a causeway", () => {
    const party = shoreLand(levelById("island-party"));
    const widths = party.map(ringWidth);
    expect(Math.max(...widths)).toBe(7);
    expect(Math.min(...widths)).toBeLessThan(4.5);
  });
  it("walks a closed outline with inner points on it, uvs inside the art and every triangle facing up", () => {
    const l = shoreLand(levelById("island"))[0];
    const { pos, uv, index } = ringStrip(l);
    expect(index.length % 3).toBe(0);
    for (let i = 0; i < pos.length; i += 4) { // inner point of each pair
      const x = pos[i], z = pos[i + 1];
      expect(x >= l.x0 - 1e-6 && x <= l.x1 + 1e-6 && z >= l.z0 - 1e-6 && z <= l.z1 + 1e-6).toBe(true);
    }
    for (let i = 0; i < uv.length; i += 2) expect(Math.hypot(uv[i] - 0.5, uv[i + 1] - 0.5)).toBeGreaterThan(0.24);
    for (let t = 0; t < index.length; t += 3) {
      const p = (n: number) => [pos[index[n] * 2], 0, pos[index[n] * 2 + 1]];
      const [a, b, c] = [p(t), p(t + 1), p(t + 2)];
      const e1 = [b[0] - a[0], 0, b[2] - a[2]], e2 = [c[0] - a[0], 0, c[2] - a[2]];
      const ny = e1[2] * e2[0] - e1[0] * e2[2]; // y of e1 x e2
      expect(ny).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});
