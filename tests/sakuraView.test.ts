import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SAKURA_CUTS, SAKURA_TIMING } from "../src/core/yeet/sakuraCombo";
import { MaterialBank } from "../src/game/yeet/materials";
import { FOREARM_ROLL, sakuraView, WRIST_BEND } from "../src/game/yeet/sakuraView";

class PlainBank extends MaterialBank { override paint(): THREE.MeshStandardMaterial { return new THREE.MeshStandardMaterial(); } }
const bank = new PlainBank();
const rest = new THREE.Vector3(0.2, -0.21, -0.38), guard = new THREE.Quaternion();
const at = (n: number, since: number) => sakuraView(n, since, SAKURA_TIMING.swing, rest, guard, bank)!;

describe("Sakura cuts in first person", () => {
  it("never bends the wrist or rolls the forearm past the limit, and never jumps", () => {
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      let last = at(n, 0);
      for (let since = 0.002; since <= SAKURA_TIMING.swing; since += 0.002) {
        const now = at(n, since);
        expect(now.bend, `cut ${n} at ${since}`).toBeLessThanOrEqual(WRIST_BEND);
        expect(Math.abs(now.roll), `cut ${n} at ${since}`).toBeLessThanOrEqual(FOREARM_ROLL);
        expect(now.sword.angleTo(last.sword), `cut ${n} at ${since}`).toBeLessThan(0.6);
        last = now;
      }
    }
  });

  it("starts each cut where the last one ended, with the hand in frame", () => {
    for (let n = 1; n <= SAKURA_CUTS; n++) {
      const was = n === 1 ? { hand: rest, sword: guard } : at(n - 1, SAKURA_TIMING.swing);
      const start = at(n, 0);
      expect(start.hand.distanceTo(was.hand), `cut ${n}`).toBeLessThan(0.02);
      expect(start.sword.angleTo(was.sword), `cut ${n}`).toBeLessThan(0.1);
      for (let since = 0; since <= SAKURA_TIMING.swing; since += 0.01) {
        const { hand } = at(n, since);
        expect(Math.abs(hand.x), `cut ${n} at ${since}`).toBeLessThan(0.26);
        expect(hand.y, `cut ${n} at ${since}`).toBeGreaterThan(-0.3);
        expect(hand.z, `cut ${n} at ${since}`).toBeLessThan(-0.37);
      }
    }
  });
});
