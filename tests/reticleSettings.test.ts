import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { sandboxLevel } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim } from "../src/core/yeet/sim";
import { TUNING } from "../src/core/yeet/tuning";
import { alignReaperScope, reaperAimPoint } from "../src/game/yeet/scopedAim";
import { defaultReticle, DEFAULT_TRANSFORM, gameReticleSettings, parseReticleSettings, scopeKindFor } from "../src/game/yeet/reticleSettings";

const parse = (weapons: object) => parseReticleSettings(JSON.stringify({ version: 1, weapons }));
const hip = { ...defaultReticle("pistol", "hip"), color: "#04ffaa", shape: "dot", x: 8.5 };
const scope = { ...defaultReticle("rocket", "scope"), angle: -32, size: 80 };
const overlay = { ...DEFAULT_TRANSFORM, x: -12, y: 5, angle: 15, size: 130 };

describe("reticle settings", () => {
  it("keeps hip, scoped reticle and optic changes independent for each weapon", () => {
    const weapons = { pistol: { hip }, rocket: { scope, overlay }, sniper: { overlay: DEFAULT_TRANSFORM } };
    expect(parse(weapons)?.weapons).toEqual(weapons);
    expect(defaultReticle("pistol", "hip").color).toBe("#e8dcc4");
    expect(defaultReticle("rocket", "scope").color).toBe("#8dffb0");
  });

  it("rejects unknown shapes, malformed colors, unsupported optics and invalid transforms", () => {
    expect(parse({ pistol: { hip: { ...hip, shape: "star" } } })).toBeNull();
    expect(parse({ rifle: { hip } })).toBeNull();
    expect(parse({ pistol: { hip: { ...hip, color: "url(bad)" } } })).toBeNull();
    expect(parse({ pistol: { scope } })).toBeNull();
    expect(parse({ sniper: { scope: { ...scope, anchor: "hip" } } })).toBeNull();
    expect(parse({ rocket: { overlay: { ...overlay, size: 0 } } })).toBeNull();
    expect(parseReticleSettings('{"version":1,"weapons":{"rocket":{"overlay":{"x":1e999,"y":0,"angle":0,"size":100}}}}')).toBeNull();
    expect(parseReticleSettings('{"version":2,"weapons":{}}')).toBeNull();
  });

  it("maps each scoped weapon to the game's corresponding overlay", () => {
    expect(scopeKindFor("sniper")).toBe("round");
    expect(scopeKindFor("rocket")).toBe("digital");
    expect(scopeKindFor("reaper")).toBe("reaper");
    expect(scopeKindFor("shotgun")).toBeUndefined();
  });

  it("uses the approved layers as defaults and only overrides edited layers", () => {
    const defaults = gameReticleSettings().weapons;
    expect(defaults.shotgun?.hip).toMatchObject({ angle: 45, size: 229.5, color: "#e89c9c" });
    expect(defaults.rocket?.overlay?.size).toBe(115.9);
    const overrides = parse({ reaper: { overlay } })!;
    expect(gameReticleSettings(overrides).weapons.reaper).toEqual({ ...defaults.reaper, overlay });
  });
});

describe("Reaper scope alignment", () => {
  it.each([32 / 9, 16 / 9, 8 / 9, 9 / 16])("projects a real Reaper hit onto the hip-fire intersection at aspect %s", (aspect) => {
    const level = sandboxLevel();
    level.arena.dummySpawns = [{ x: 0, y: 0, z: 8 }];
    const sim = new YeetSim(TUNING, level);
    sim.player.weapon = "reaper";
    const shot = sim.step({ ...NO_INPUT, aiming: true, firePressed: true }).find((event) => event.type === "fire");
    expect(shot?.weapon).toBe("reaper");
    const tracer = shot!.tracers[0];
    expect(tracer.hit).toBe(true);

    const camera = new PerspectiveCamera(18, aspect, 0.05, 350);
    camera.position.set(tracer.from.x, tracer.from.y, tracer.from.z);
    camera.updateMatrixWorld();
    alignReaperScope(camera, gameReticleSettings().weapons.reaper);
    const impact = new Vector3(tracer.to.x, tracer.to.y, tracer.to.z).project(camera);
    expect(impact.x).toBeCloseTo(0, 8);
    expect(impact.y).toBeCloseTo(0, 8);
  });

  it("follows edits to the overlay's rotation and scale", () => {
    const point = reaperAimPoint(1, {
      scope: { ...defaultReticle("reaper", "scope"), x: 20, y: 10 },
      overlay: { x: 5, y: -5, angle: 90, size: 50 },
    });
    expect(point.x).toBeCloseTo(0.43 - 0.1 * 0.33, 8);
    expect(point.y).toBeCloseTo(0.33 + 0.2 * 0.33, 8);
  });

  it("tracks a moved hip reticle independently of lens position, rotation and scale", () => {
    const point = reaperAimPoint(16 / 9, {
      hip: { ...defaultReticle("reaper", "hip"), x: 4, y: -6 },
      scope: { ...defaultReticle("reaper", "scope"), anchor: "hip" },
      overlay: { x: 12, y: -5, angle: -35, size: 80 },
    });
    expect(point.x).toBeCloseTo(0.54, 8);
    expect(point.y).toBeCloseTo(0.44, 8);
  });
});
