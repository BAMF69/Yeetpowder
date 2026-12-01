// ---------------------------------------------------------------------------
// operatorMoves.test.ts
// Purpose : The operator clip rules: get-up picks follow the weights (0 = never) and repeat for a seed, trims and
//           times, the data file names real clips in the baked file, and the move-direction angle the leg clips use.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GET_UPS, getUpClipTime, getUpSeconds, LOCOMOTION, MOVE_SOURCES, pickGetUp, sourceOf, type GetUp } from "../src/core/yeet/operatorMoves";
import { moveAngle } from "../src/game/yeet/operativePose";

const g = (id: string, weight: number, start = 1, end = 3, speed = 2, kind: "hit" | "self" = "self"): GetUp => ({ id, for: kind, clip: id, from: "back", start, end, speed, weight });

describe("operator moves", () => {
  it("never picks a get-up with weight 0, and picks the rest about as often as their weights say", () => {
    const list = [g("a", 1), g("off", 0), g("b", 3)];
    const counts = [0, 0, 0];
    for (let s = 0; s < 4000; s++) counts[pickGetUp(s * 7919 + 13, "self", list)]++;
    expect(counts[1]).toBe(0);
    expect(counts[2] / counts[0]).toBeGreaterThan(2.4);
    expect(counts[2] / counts[0]).toBeLessThan(3.8);
  });

  it("a seed always picks the same get-up; no weights = no pick", () => {
    expect(pickGetUp(12345, "hit")).toBe(pickGetUp(12345, "hit"));
    expect(pickGetUp(1, "self", [g("x", 0)])).toBe(-1);
  });

  it("picks only get-ups of the tumble's kind", () => {
    const list = [g("hit-a", 1, 1, 3, 2, "hit"), g("self-a", 1), g("hit-b", 2, 1, 3, 2, "hit")];
    for (let s = 0; s < 300; s++) {
      expect(list[pickGetUp(s, "hit", list)].for).toBe("hit");
      expect(pickGetUp(s, "self", list)).toBe(1);
    }
  });

  it("the game's get-ups keep to the target lengths: hit 1-1.5 s, self about 0.5 s", () => {
    GET_UPS.forEach((x, i) => {
      if (x.weight <= 0) return;
      const t = getUpSeconds(i);
      if (x.for === "hit") { expect(t, x.id).toBeGreaterThanOrEqual(0.95); expect(t, x.id).toBeLessThanOrEqual(1.55); }
      else { expect(t, x.id).toBeGreaterThanOrEqual(0.4); expect(t, x.id).toBeLessThanOrEqual(0.6); }
    });
    expect(GET_UPS.some((x) => x.for === "hit" && x.weight > 0) && GET_UPS.some((x) => x.for === "self" && x.weight > 0)).toBe(true);
  });

  it("times: length = trim / speed, clip time runs from start and stops at end", () => {
    const list = [g("a", 1, 1, 3, 2)];
    expect(getUpSeconds(0, list)).toBeCloseTo(1);
    expect(getUpClipTime(0, 0, list)).toBe(1);
    expect(getUpClipTime(0, 0.5, list)).toBeCloseTo(2);
    expect(getUpClipTime(0, 9, list)).toBe(3);
  });

  it("local sources (Mixamo: no redistribution, public repo) are gitignored, untracked and unused by the game", () => {
    const local = Object.entries(MOVE_SOURCES).filter(([, s]) => s.local).map(([name]) => name);
    expect(local).toContain("mixamo");
    const used = new Set([sourceOf(LOCOMOTION.walk), sourceOf(LOCOMOTION.run), ...GET_UPS.map(sourceOf)]);
    for (const name of local) {
      const file = `public/assets/models/meshy/${MOVE_SOURCES[name].out}`;
      expect(used.has(name), `${name} clips are in play`).toBe(false);
      expect(execFileSync("git", ["check-ignore", "-q", file]).length, `${file} is gitignored`).toBe(0);
      expect(execFileSync("git", ["ls-files", file]).toString().trim(), `${file} is committed`).toBe("");
    }
  });

  it("every get-up and leg clip in data/operator_moves.json is in its source's baked file, trimmed sensibly", () => {
    const clipsIn = (src: string) => {
      const b = readFileSync(`public/assets/models/meshy/${MOVE_SOURCES[src].out}`);
      const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { animations: { name: string }[] };
      return new Set(json.animations.map((a) => a.name));
    };
    const names = clipsIn(sourceOf(LOCOMOTION.walk));
    for (const x of GET_UPS) {
      expect(clipsIn(sourceOf(x)).has(x.clip), x.clip).toBe(true);
      expect(x.end).toBeGreaterThan(x.start);
      expect(x.speed).toBeGreaterThan(0);
    }
    expect(names.has(LOCOMOTION.walk.clip) && names.has(LOCOMOTION.run.clip)).toBe(true);
    expect(GET_UPS.some((x) => x.weight > 0)).toBe(true);
  });

  it("move angle: 0 ahead, + to the left, ±pi behind, for any facing", () => {
    for (const yaw of [0, 1, -2.5]) {
      const f = [-Math.sin(yaw), -Math.cos(yaw)], l = [-Math.cos(yaw), Math.sin(yaw)];
      expect(moveAngle(f[0], f[1], yaw)).toBeCloseTo(0);
      expect(moveAngle(l[0], l[1], yaw)).toBeCloseTo(Math.PI / 2);
      expect(moveAngle(-l[0], -l[1], yaw)).toBeCloseTo(-Math.PI / 2);
      expect(Math.abs(moveAngle(-f[0], -f[1], yaw))).toBeCloseTo(Math.PI);
    }
    expect(moveAngle(0, 0, 0)).toBe(0);
  });
});
