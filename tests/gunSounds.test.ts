// gunSounds.test.ts: the small sounds around a shot arrive in order and on time (src/game/yeet/gunSounds.ts)
import { describe, expect, it } from "vitest";
import { GunSounds } from "../src/game/yeet/gunSounds";
import type { YeetSound } from "../src/game/yeet/sound";

function rig() {
  const played: [string, number, boolean | undefined][] = [];
  let t = 0;
  const sound = { play: (n: string, db: number, caption?: boolean) => { played.push([n, db, caption]); } } as unknown as YeetSound;
  const gun = new GunSounds(sound, () => t);
  return { gun, played, at: (s: number) => { t = s; gun.update(); } };
}
const names = (r: ReturnType<typeof rig>) => r.played.map((p) => p[0]);

describe("gun sounds", () => {
  it("the pump follows a shotgun shot, and the casing a pistol shot, but not at once", () => {
    const r = rig();
    r.gun.fired("shotgun"); r.at(0.1);
    expect(names(r)).toEqual([]);
    r.at(0.5);
    expect(names(r)).toEqual(["pump"]);
    r.gun.fired("pistol"); r.at(0.6);
    expect(names(r)).toEqual(["pump"]);
    r.at(0.9);
    expect(names(r)).toEqual(["pump", "casing"]);
  });
  it("the rocket's whoosh plays with the shot", () => {
    const r = rig();
    r.gun.fired("rocket");
    expect(names(r)).toEqual(["rocket_launch"]);
  });
  it("the Gatling winds up once, stays quiet while firing, and winds down after it stops", () => {
    const r = rig();
    for (let i = 0; i < 10; i++) { r.at(i * 0.05); r.gun.fired("copter"); }
    expect(names(r)).toEqual(["spin_up"]);
    r.at(0.45 + 0.1); expect(names(r)).toEqual(["spin_up"]);
    r.at(0.45 + 0.4); expect(names(r)).toEqual(["spin_up", "spin_down"]);
    r.gun.fired("copter"); expect(names(r)).toEqual(["spin_up", "spin_down", "spin_up"]);
  });
  it("a weapon switch holsters, then draws a beat later; none of it is captioned", () => {
    const r = rig();
    r.gun.switched(); r.at(0.05); expect(names(r)).toEqual(["holster"]);
    r.at(0.2); expect(names(r)).toEqual(["holster", "draw"]);
    expect(r.played.every((p) => p[2] === false)).toBe(true);
  });
  it("other guns add nothing", () => {
    const r = rig();
    r.gun.fired("sakura"); r.gun.fired("grenade"); r.at(2);
    expect(names(r)).toEqual([]);
  });
});
