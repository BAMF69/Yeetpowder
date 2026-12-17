// ---------------------------------------------------------------------------
// botPersonas.test.ts
// Purpose : Bot personas (botPersonas.ts, bot.ts): names, seat filling, fetching the kit and health packs, and each
//           persona's weapon handling (blades, the shield, explosives kept outside their own blast), plus the
//           SOP-14 pair: a hard persona out-fights an easy one of the same kind.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { BotBrain, type BotSkill } from "../src/core/yeet/bot";
import { botName, PERSONA_DATA, PERSONAS, personaForSeat, type PersonaId } from "../src/core/yeet/botPersonas";
import { levelById } from "../src/core/yeet/levels";
import { NO_INPUT, YeetSim, type TaggedEvent } from "../src/core/yeet/sim";
import { TUNING, type WeaponId } from "../src/core/yeet/tuning";
import { Room } from "../src/net/room";

const v = (x: number, y: number, z: number) => ({ x, y, z });

/** Player 0 is the bot under test; player 1 stands still at `foe` (or is gone when null). */
function duel(persona: PersonaId, skill: BotSkill, weapons: WeaponId[], foe: { x: number; z: number } | null, level = "coliseum") {
  const sim = new YeetSim(TUNING, levelById(level), 2);
  const me = sim.players[0];
  me.pos = v(0, 0, 0); me.vel = v(0, 0, 0); me.yaw = 0; me.pitch = 0; me.onGround = true;
  for (const w of weapons) { if (!me.owned.includes(w)) me.owned.push(w); me.mag[w] = TUNING.weapons[w].mag; }
  if (weapons[0]) me.weapon = weapons[0];
  const other = sim.players[1];
  if (foe) { other.pos = v(foe.x, 0, foe.z); other.vel = v(0, 0, 0); other.onGround = true; }
  else { other.hp = 0; other.dead = 1e9; }
  if (foe) for (const p of sim.pickups) { p.taken = true; p.respawn = 1e9; } // a fight test: no pickups to wander onto
  const brain = new BotBrain(TUNING, 0, skill, 3, persona);
  const events: TaggedEvent[] = [];
  const inputs: ReturnType<BotBrain["think"]>["input"][] = [];
  /** Its distance to the target at each step it fired. */
  const firedAt: number[] = [];
  const run = (steps: number, pin = true) => {
    for (let i = 0; i < steps; i++) {
      const out = brain.think(sim); sim.look(out.dYaw, out.dPitch, 0); inputs.push(out.input);
      const step = sim.step([out.input, NO_INPUT]);
      if (foe && step.some((e) => e.type === "fire" && e.p === 0)) firedAt.push(Math.hypot(me.pos.x - foe.x, me.pos.z - foe.z));
      events.push(...step);
      if (pin && foe) { other.pos = v(foe.x, 0, foe.z); other.vel = v(0, 0, 0); other.hp = TUNING.player.hp; } // a target that stays put
    }
  };
  return { sim, me, brain, events, inputs, run, firedAt };
}
const mine = (events: TaggedEvent[], type: string) => events.filter((e) => e.type === type && e.p === 0);

describe("persona names and seats", () => {
  it("gives every persona gamer tags within the 20-character profile limit, each one unique", () => {
    const all = PERSONAS.flatMap((p) => PERSONA_DATA[p].names);
    expect(new Set(all).size).toBe(all.length);
    for (const n of all) expect(n.length).toBeLessThanOrEqual(20);
  });
  it("picks a seeded name nobody in the room has, and numbers one when its whole list is taken", () => {
    expect(botName("boom", 7)).toBe(botName("boom", 7));
    const first = botName("sword", 7);
    expect(botName("sword", 7, [first])).not.toBe(first);
    const full = [...PERSONA_DATA.sniper.names];
    expect(full).not.toContain(botName("sniper", 7, full));
    expect(botName("sniper", 7, full).length).toBeLessThanOrEqual(20);
  });
  it("fills a room with one bot of each persona; the other bots are plain and say bot in their name", () => {
    const room = new Room("PERS", { capacity: 8, botFill: true });
    room.join({ name: "BAMF69", operator: "navy~pink" });
    const seats = room.profiles.flatMap((p, s) => room.bots[s] ? [{ name: p.name, persona: room.personaOf(s) }] : []);
    expect(seats).toHaveLength(7);
    expect(new Set(seats.map((b) => b.name)).size).toBe(7);
    for (const p of PERSONAS) {
      const mine = seats.filter((b) => b.persona === p);
      expect(mine).toHaveLength(1);
      expect(PERSONA_DATA[p].names).toContain(mine[0].name);
    }
    for (const b of seats.filter((b) => !b.persona)) expect(b.name).toMatch(/ bot \d$/);
    expect(new Set([0, 1, 2].map((s) => personaForSeat(s, 11))).size).toBe(3);
    expect(personaForSeat(0, 11, [...PERSONAS])).toBeNull();
  });
  it("keeps one of each persona through rounds and seat changes", () => {
    const room = new Room("PERS", { capacity: 8, botFill: true });
    const me = room.join({ name: "BAMF69", operator: "navy~pink" });
    const count = () => PERSONAS.map((p) => room.profiles.filter((_, s) => room.personaOf(s) === p).length);
    for (let i = 0; i < 4; i++) {
      const other = room.join({ name: `Guest${i}`, operator: "navy~pink" });
      expect(count().every((n) => n <= 1)).toBe(true);
      room.leave(other);
      expect(count().every((n) => n <= 1)).toBe(true);
    }
    room.leave(me);
    expect(count()).toEqual([1, 1, 1]);
  });
});

describe("persona kit and supplies", () => {
  it("walks to the nearest weapon of its kit and picks it up", () => {
    const d = duel("sword", "hard", [], null);
    d.run(120 * 20, false);
    expect(d.me.owned.includes("shield") || d.me.owned.includes("sakura")).toBe(true);
  });
  it("Boomstick-launches itself toward far kit, and gets there sooner than walking", () => {
    const run = (gearLaunch: number) => {
      const d = duel("sword", "hard", [], null);
      const craft = PERSONA_DATA.sword.craft.hard, keep = craft.gearLaunch;
      craft.gearLaunch = gearLaunch;
      let firstKit = -1;
      for (let i = 0; i < 120 * 20 && firstKit < 0; i++) {
        d.run(1, false);
        if (mine(d.events, "pickup").some((e) => e.type === "pickup" && (e.weapon === "shield" || e.weapon === "sakura"))) firstKit = i;
      }
      craft.gearLaunch = keep;
      const launches = mine(d.events, "fire").filter((e) => e.type === "fire" && e.weapon === "shotgun").length;
      return { firstKit, launches };
    };
    const launching = run(PERSONA_DATA.sword.craft.hard.gearLaunch), walking = run(0);
    expect(launching.launches).toBeGreaterThan(0);
    expect(walking.launches).toBe(0);
    expect(launching.firstKit).toBeGreaterThan(0);
    expect(launching.firstKit).toBeLessThan(walking.firstKit);
  });
  it("fetches a health pack when hurt with no heals left, then heals", () => {
    const d = duel("boom", "hard", [], null);
    d.me.hp = 20; d.me.healthUses = 0;
    d.run(120 * 25, false);
    expect(mine(d.events, "healthPack").length).toBeGreaterThan(0);
    expect(d.me.hp).toBeGreaterThan(20);
  });
  it("chooses its kit weapon by range: the Spin Doctor far away, Reaper's Kick up close", () => {
    const far = duel("sniper", "hard", ["sniper", "reaper"], { x: 0, z: -30 });
    far.run(120 * 2);
    expect(far.me.weapon).toBe("sniper");
    // (a Reaper's Kick shot flips it away, after which the Spin Doctor fits again: check the first choice)
    const near = duel("sniper", "hard", ["sniper", "reaper"], { x: 0, z: -4 });
    near.run(60);
    expect(mine(near.events, "switch")[0]).toMatchObject({ weapon: "reaper" });
  });
});

describe("persona weapon handling", () => {
  it("swings Reaper's Kick at a target in reach", () => {
    const d = duel("sniper", "hard", ["reaper"], { x: 0, z: -2 });
    d.run(120 * 2);
    expect(mine(d.events, "slash").some((e) => e.type === "slash" && e.weapon === "reaper")).toBe(true);
  });
  it("waits out its own Reaper's Kick flip and a re-aim before the next shot, as a player must", () => {
    let pairs = 0;
    for (const skill of ["easy", "medium", "hard"] as const) {
      const d = duel("sniper", skill, ["reaper"], { x: 0, z: -5 }); // outside slash reach: it shoots
      const shots: number[] = [];
      for (let i = 0; i < 120 * 8; i++) {
        const before = d.events.length;
        d.run(1);
        if (d.events.slice(before).some((e) => e.type === "fire" && e.p === 0 && e.weapon === "reaper")) shots.push(d.sim.time);
      }
      const gap = TUNING.reaper.flipTime + TUNING.bot.skills[skill].reaction;
      for (let i = 1; i < shots.length; i++) expect(shots[i] - shots[i - 1], skill).toBeGreaterThan(gap);
      pairs += Math.max(0, shots.length - 1);
    }
    expect(pairs).toBeGreaterThanOrEqual(3); // it did keep shooting
  });
  it("raises the shield while closing in (no shooting behind it) and bashes in reach", () => {
    const d = duel("sword", "hard", ["shield"], { x: 0, z: -14 });
    d.run(120);
    const raised = d.inputs.filter((i) => i.aiming);
    expect(raised.length).toBeGreaterThan(60);
    expect(raised.every((i) => !i.firePressed && !i.fireHeld)).toBe(true);
    const close = duel("sword", "hard", ["shield"], { x: 0, z: -2.5 });
    close.run(120);
    expect(mine(close.events, "shieldBash").length).toBeGreaterThan(0);
  });
  it("cuts with the Six-Shot Sakura up close", () => {
    const d = duel("sword", "hard", ["sakura"], { x: 0, z: -2 });
    d.run(120 * 2);
    expect(mine(d.events, "slash").filter((e) => e.type === "slash" && e.weapon === "sakura").length).toBeGreaterThan(1);
  });
  it("never fires a rocket inside its own blast (backs off first), and does from a safe range", () => {
    const close = duel("boom", "hard", ["rocket"], { x: 0, z: -3 });
    close.run(120 * 2);
    for (const d of close.firedAt) expect(d).toBeGreaterThan(TUNING.projectile.rocket.blast.radius);
    const safe = duel("boom", "hard", ["rocket"], { x: 0, z: -15 });
    safe.run(120 * 3);
    expect(mine(safe.events, "fire").length).toBeGreaterThan(0);
  });
  it("lobs grenades from range", () => {
    const d = duel("boom", "hard", ["grenade"], { x: 0, z: -15 });
    d.run(120 * 3);
    expect(mine(d.events, "fire").some((e) => e.type === "fire" && e.weapon === "grenade")).toBe(true);
  });
  it("fires the Kaboomerax's rocket only from the shoulder (from the hip it goes into its own feet)", () => {
    const d = duel("boom", "hard", ["axe"], { x: 0, z: -14 });
    d.run(120 * 3);
    const shots = d.inputs.filter((i) => i.firePressed && !i.slashHeld);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((i) => i.aiming)).toBe(true);
  });
});

describe("SOP-14 pair: skill still decides", () => {
  it("a hard Sword to a Gunfight out-fights an easy one", () => {
    const sim = new YeetSim(TUNING, levelById("coliseum"), 2);
    const hard = new BotBrain(TUNING, 0, "hard", 5, "sword"), easy = new BotBrain(TUNING, 1, "easy", 9, "sword");
    const dealt = [0, 0];
    for (let i = 0; i < 120 * 60; i++) {
      const a = hard.think(sim), b = easy.think(sim);
      sim.look(a.dYaw, a.dPitch, 0); sim.look(b.dYaw, b.dPitch, 1);
      for (const e of sim.step([a.input, b.input])) if (e.type === "pvpHit") dealt[e.by] += e.damage;
    }
    expect(dealt[0]).toBeGreaterThan(dealt[1]);
  });
});

describe("persona footing on Shark Island", () => {
  it("does not grenade-slash itself off the shore with the Kaboomerax", () => {
    // facing out to sea at the east shore, target just past the edge (on the water-side lip)
    const d = duel("boom", "hard", ["axe"], { x: 12.9, z: 0 }, "island");
    d.me.pos = v(11.2, 0, 0); d.me.yaw = -Math.PI / 2;
    d.run(120 * 2);
    expect(d.events.filter((e) => e.type === "sharkApproach" && e.p === 0)).toEqual([]);
  });
});

describe("King Explosion against a Gatling Copter flyer", () => {
  /** The bot holds a Boomstick-range gun; a copter flyer hovers 12 m up, 25 m away, with a ground player nearer. */
  function flyerFight() {
    const f = duel("boom", "hard", ["rocket", "pistol"], { x: 0, z: -8 });
    f.sim.players.push({ ...f.sim.players[1] });
    const fly = f.sim.players[2];
    fly.pos = v(0, 12, -25); fly.vel = v(0, 0, 0); fly.onGround = false; fly.dead = 0; fly.hp = TUNING.player.hp;
    fly.owned = ["pistol", "copter"]; fly.weapon = "copter";
    return { ...f, fly };
  }
  it("fires rockets at the flyer, not the nearer ground player, and they lock on", () => {
    const { run, events, fly, sim, me } = flyerFight();
    let homed = false;
    for (let i = 0; i < 600; i++) {
      run(1);
      fly.pos = v(0, 12, -25); fly.vel = v(0, 0, 0); fly.onGround = false; fly.hp = TUNING.player.hp;
      homed ||= sim.projectiles.some((p) => p.owner === 0 && p.target === 2);
    }
    expect(me.weapon).toBe("rocket");
    expect(events.some((e) => e.type === "fire" && e.p === 0)).toBe(true);
    expect(homed).toBe(true);
  });
  it("locks on and hits a flyer above normal sight and rocket travel distance", () => {
    const { run, fly, sim } = flyerFight();
    sim.arena.boxes = sim.arena.boxes.filter(box => box.kind !== "ceiling");
    const rocket = TUNING.projectile.rocket;
    const altitude = Math.max(TUNING.bot.sightRange, rocket.speed * rocket.life) + 30;
    let locked = false;
    for (let i = 0; i < 1200; i++) {
      fly.pos = v(0, altitude, -25); fly.vel = v(0, 0, 0); fly.onGround = false;
      run(1);
      locked ||= sim.projectiles.some(p => p.owner === 0 && p.target === 2);
      if (fly.lastHitBy === 0 && fly.hp < TUNING.player.hp) break;
    }
    expect(locked).toBe(true);
    expect(fly.lastHitBy).toBe(0);
    expect(fly.hp).toBeLessThan(TUNING.player.hp);
  });
  it("does not chase a flyer out of homing range", () => {
    const { run, fly, me } = flyerFight();
    for (let i = 0; i < 300; i++) { run(1); fly.pos = v(0, 12, -(TUNING.projectile.rocket.homing.range + 20)); fly.onGround = false; }
    expect(me.weapon).not.toBe("copter");
  });
});
