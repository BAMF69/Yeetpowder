// ---------------------------------------------------------------------------
// bodyMotion.test.ts
// Purpose : Rules of third-person body motion: what knocked a body out, how it flies and keeps spinning, landings,
//           flinches, leans, the knockout poses, and that a replay's body follows the live one.
// Usage   : python tools/dev.py test
// Authored: Written with Claude (Opus 5.6, claude-opus-5-6), 2026-12-22
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { BODY_MOTION, bodyHeight, crouch, Flinch, hitPush, koCause, koSeed, landDrop, landSquash, landStrength, lying, newBody, pushFrom, stepBody, Sway, type BodyInput } from "../src/core/yeet/bodyMotion";
import { sandboxLevel } from "../src/core/yeet/levels";
import { getUpSeconds } from "../src/core/yeet/operatorMoves";
import { YeetSim } from "../src/core/yeet/sim";
import { TUNING, type WeaponId } from "../src/core/yeet/tuning";
import { bodyFromPlayer } from "../src/game/yeet/figureMotion";
import { KO_POSE, koPose } from "../src/game/yeet/koPose";
import { inputFromPlayer } from "../src/game/yeet/operativePose";
import { captureReplayFrame, replayFrame, replayVelocity } from "../src/net/highlight";

const DT = 1 / 60;
const run = (b: ReturnType<typeof newBody>, p: BodyInput, seconds: number) => { for (let t = 0; t < seconds; t += DT) stepBody(b, p, DT); return b; };

describe("what knocked a body out", () => {
  const victim = (weapon: WeaponId | undefined, hitAgo = 0) => ({ dead: TUNING.player.respawnAuto - 0.5, lastHitAt: 9.5 - hitAgo, lastHitBy: 1, lastHitWeapon: weapon, lastSlashAt: -99 });
  const by = (slashAt = -99) => ({ dead: 0, lastHitAt: -99, lastHitBy: -1, lastSlashAt: slashAt });
  it("tells a blast, a bullet, a shield and a blade apart", () => {
    expect(koCause([victim("rocket"), by()], 0, 10)).toBe("blast");
    expect(koCause([victim("sniper"), by()], 0, 10)).toBe("bullet");
    expect(koCause([victim("shield"), by()], 0, 10)).toBe("bonk");
    expect(koCause([victim("sakura"), by(9.4)], 0, 10)).toBe("slash");
    expect(koCause([victim("sakura"), by()], 0, 10)).toBe("bullet"); // it shoots too
  });
  it("is a bonk when nobody had just hit it, and keeps its answer while it lies there", () => {
    expect(koCause([victim("rocket", 2), by()], 0, 10)).toBe("bonk");
    expect(koCause([{ ...victim("rocket"), dead: TUNING.player.respawnAuto - 8.5 }, by()], 0, 18)).toBe("blast");
  });
});

describe("a knocked out body", () => {
  it("flies by cause, then spins on the floor until the respawn, clear of it: never still like a knockdown", () => {
    for (const cause of ["blast", "bullet", "bonk", "slash"] as const) {
      const b = newBody();
      run(b, { dead: true, tumbling: false, onGround: false, cause, vy: -9, forward: -6 }, 0.8);
      expect(b.pitch).toBeLessThan(-1); // thrown backwards
      const floor: BodyInput = { dead: true, tumbling: false, onGround: true, cause, speed: 3, forward: -3 };
      run(b, floor, 2.5);
      for (let t = 0; t < 20; t += DT) {
        const before = b.pitch;
        stepBody(b, floor, DT);
        expect(before - b.pitch).toBeCloseTo(BODY_MOTION.ko.spin.rate * DT, 2);
        // half a body is as far below the middle as it is upright
        expect(bodyHeight(b)).toBeGreaterThanOrEqual(BODY_MOTION.stand * Math.abs(Math.cos(b.pitch)));
      }
      expect(Math.abs(b.side)).toBeLessThan(0.01);
    }
  });
  it("seen late, is already spinning, and a knockdown is not", () => {
    const b = stepBody(newBody(), { dead: true, tumbling: false, onGround: true, cause: "blast", koAge: 5 }, DT);
    expect(b.pitch).toBeCloseTo(-BODY_MOTION.ko.spin.rate * DT); // backwards, unless thrown forwards
    const down = run(newBody(), { dead: false, tumbling: true, onGround: true, lie: "back" }, 1);
    expect(down.pitch).toBeCloseTo(-Math.PI / 2);
    expect(bodyHeight(down)).toBeCloseTo(BODY_MOTION.lie, 5);
  });
  it("a tumble spins at the sim's rate; standing up again is upright", () => {
    const b = stepBody(newBody(), { dead: false, tumbling: true, onGround: false, tumbleRoll: 6 }, 0.1);
    expect(b.pitch).toBeCloseTo(0.6);
    expect(stepBody(b, { dead: false, tumbling: false, onGround: true }, DT).pitch).toBe(0);
    expect(bodyHeight(b)).toBeCloseTo(BODY_MOTION.stand);
  });
  it("has a different pose for each cause, and the same stiff star in the spin", () => {
    const at = (cause: "blast" | "bullet" | "bonk" | "slash", down: number, age = 0.2) => JSON.stringify(koPose({ cause, age, down, back: true, seed: 0 }, 0.3), (_k, v) => typeof v === "number" ? Number(v.toFixed(6)) : v);
    expect(new Set([at("blast", 0), at("bullet", 0), at("bonk", 0), at("slash", 0)]).size).toBe(4);
    expect(new Set([at("blast", 1, 2), at("bullet", 1, 2), at("bonk", 1, 2), at("slash", 1, 2)]).size).toBe(1);
    expect(koPose({ cause: "blast", age: 2, down: 1, back: true, seed: 1 }, 0.3).legs[0].hip).toEqual(KO_POSE.star.legL);
  });
});

describe("lying before a get-up", () => {
  const p = { dead: 0, getUp: 0, getUpId: 0, onGround: true, tumbleAge: 1 };
  it("face down after a grenade in the hand, on the back after a Spin Doctor fall, never while knocked out", () => {
    expect(lying({ ...p, grenadeRecovery: true, getUp: getUpSeconds(0) + 1 })).toBe("front");
    expect(lying({ ...p, sniperBackFall: true })).toBe("back");
    expect(lying({ ...p, sniperBackFall: true, dead: 5 })).toBeNull();
    expect(lying(p)).toBeNull();
  });
});

describe("landings", () => {
  it("squash more and longer the faster the fall, and not at all from a step", () => {
    expect(landStrength(2)).toBe(0);
    expect(landStrength(8)).toBeLessThan(landStrength(15));
    expect(landDrop(1)).toBeGreaterThan(landDrop(0.2));
    expect(landSquash(BODY_MOTION.land.attack, 1)).toBeCloseTo(1);
    expect(landSquash(0.35, 1)).toBeGreaterThan(landSquash(0.35, 0.1));
    expect(landSquash(2, 1)).toBe(0);
  });
  it("bends hip and knee so the hips sink by exactly the drop", () => {
    const { hip, knee } = crouch(0.2, 0.42, 0.4);
    expect(0.42 * Math.cos(hip) + 0.4 * Math.cos(knee - hip)).toBeCloseTo(0.62);
    expect(0.42 * Math.sin(hip) - 0.4 * Math.sin(knee - hip)).toBeCloseTo(0); // the foot stays under the hip
  });
});

describe("hits", () => {
  const me = { pos: { x: 0, z: 0 }, yaw: 0 }; // facing -z, left is -x
  it("push away from the shooter, in the body's own frame", () => {
    expect(pushFrom(0, me, { x: 0, z: -5 }, 1)).toMatchObject({ f: -1 });
    expect(pushFrom(0, me, { x: 5, z: 0 }, 1).l).toBeCloseTo(1);
    expect(pushFrom(0, { ...me, yaw: Math.PI }, { x: 0, z: -5 }, 1).f).toBeCloseTo(1);
  });
  it("flinch once per hit, swing back and settle", () => {
    const f = new Flinch(), hit = pushFrom(3, me, { x: 0, z: -5 }, 1);
    expect(f.hit(hit)).toBe(true);
    expect(f.hit(hit)).toBe(false);
    let low = 0, high = 0;
    for (let t = 0; t < 1.5; t += DT) { f.step(DT); low = Math.min(low, f.f); high = Math.max(high, f.f); }
    expect(low).toBeLessThan(-0.2);
    expect(low).toBeGreaterThanOrEqual(-BODY_MOTION.flinch.limit);
    expect(high).toBeGreaterThan(0.01);
    expect(Math.abs(f.f)).toBeLessThan(0.01);
  });
  it("an old hit, or your own blast, does not flinch", () => {
    const p = (o: object) => ({ dead: 0, lastHitAt: 5, lastHitBy: 1, lastSlashAt: -99, ...me, ...o });
    expect(hitPush([p({}), p({})], 0, 5.1)).toBeDefined();
    expect(hitPush([p({}), p({})], 0, 6)).toBeUndefined();
    expect(hitPush([p({ lastHitBy: 0 }), p({})], 0, 5.1)).toBeUndefined();
  });
});

it("a body leans into a start and back from a stop, then stands straight", () => {
  const s = new Sway();
  for (let i = 0; i < 6; i++) s.step(8, 0, true, DT);
  expect(s.f).toBeGreaterThan(0.05);
  for (let i = 0; i < 120; i++) s.step(8, 0, true, DT);
  expect(Math.abs(s.f)).toBeLessThan(0.01);
  for (let i = 0; i < 6; i++) s.step(0, 0, true, DT);
  expect(s.f).toBeLessThan(-0.05);
});

describe("a replay's body", () => {
  const down = () => {
    const sim = new YeetSim(TUNING, sandboxLevel(), 2), [a] = sim.players;
    Object.assign(a, { dead: TUNING.player.respawnAuto - 0.2, lastHitAt: -0.2, lastHitBy: 1, lastHitWeapon: "rocket", tumbleRoll: 5, getUp: 0.5, getUpId: 0 });
    return sim;
  };
  it("records the cause, the spin and the same lying pose as live, and no get-up while knocked out", () => {
    const { players } = down(), actor = captureReplayFrame(0, players, [true, true]).actors[0]!;
    const live = inputFromPlayer(players[0], 0, 0, 0, players, 0);
    expect(actor.ko).toEqual({ cause: "blast", age: live.ko!.age, seed: koSeed(players[0], 0) });
    expect(live.ko).toMatchObject({ cause: bodyFromPlayer(players, 0, 0).cause, seed: actor.ko!.seed });
    expect(actor.roll).toBe(5);
    expect(actor.getUp).toBeUndefined();
    expect(live.getUp).toBeUndefined();
  });
  it("carries nothing extra for a player on their feet", () => {
    const sim = new YeetSim(TUNING, sandboxLevel(), 2);
    const actor = captureReplayFrame(50, sim.players, [true, true]).actors[0]!;
    for (const key of ["ko", "roll", "lie", "getUp", "hit"]) expect(actor).not.toHaveProperty(key);
  });
  it("knows its speed from the frames, ages between them, and does not fly to a respawn", () => {
    const sim = down(), p = sim.players[0], frames = [captureReplayFrame(0, sim.players, [true, true])];
    p.pos = { ...p.pos, x: p.pos.x + 1 }; p.dead -= 0.1;
    frames.push(captureReplayFrame(0.1, sim.players, [true, true]));
    p.pos = { ...p.pos, x: p.pos.x + 40 };
    frames.push(captureReplayFrame(0.2, sim.players, [true, true]));
    const clip = { slot: 0, speed: 0, peak: 0, frames };
    expect(replayVelocity(clip, 0.05, 0).x).toBeCloseTo(10);
    expect(replayVelocity(clip, 0.15, 0)).toEqual({ x: 0, y: 0, z: 0 });
    expect(replayFrame(clip, 0.05).actors[0]!.ko!.age).toBeCloseTo(0.25);
  });
});

// ---------------------------------------------------------------------------
// End of bodyMotion.test.ts
// ---------------------------------------------------------------------------
