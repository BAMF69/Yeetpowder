// ---------------------------------------------------------------------------
// gunSounds.ts
// Purpose : The small sounds around a shot: the shell casing, the grenade
//           pin, the rocket's launch whoosh, and the Gatling's wind-up and wind-down; and the click when you change weapon. They play a
//           beat after (or before) the shot, so a short queue holds them; update() sends each when due.
// Usage   : const gun = new GunSounds(sound); gun.fired(weapon) on your own shot; gun.pinPulled(); gun.switched();
//           each frame gun.update() (game time never stalls it: it uses the wall clock like the rest of the sound).
// Notes   : Your own shot leads the mix, so these sit under it (dB below). Only your own gun: other players' shots are
//           left alone so eight players do not pile up clacks.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import type { WeaponId } from "../../core/yeet/tuning";
import type { YeetSound } from "./sound";

/** What follows a shot: [sound, seconds after, dB]. */
const AFTER_SHOT: Partial<Record<WeaponId, readonly (readonly [string, number, number])[]>> = {
  pistol: [["casing", 0.28, -8]],
  shotgun: [["pump", 0.4, -4]], // G01: the "ka-chk" after a Boomstick shot
  sniper: [["casing", 0.45, -7]],
  rocket: [["rocket_launch", 0, -3]],
};

/** After this long without a Gatling round, the barrels wind down. */
const SPIN_IDLE_S = 0.3;

export class GunSounds {
  private readonly due: { at: number; name: string; db: number }[] = [];
  private spinning = false;
  private lastCopterAt = 0;

  constructor(private readonly sound: YeetSound, private readonly now: () => number = () => performance.now() / 1000) {}

  /** You fired this weapon. */
  fired(weapon: WeaponId): void {
    const t = this.now();
    if (weapon === "copter") {
      if (!this.spinning) { this.spinning = true; this.sound.play("spin_up", -6, false); }
      this.lastCopterAt = t;
    }
    for (const [name, after, db] of AFTER_SHOT[weapon] ?? []) this.later(name, after, db);
  }

  pinPulled(): void { this.sound.play("pin_pull", -4, false); }

  /** You changed weapon: the old one goes away, the new one comes up a beat later (soundboard picks, 2026-12-12). */
  switched(): void { this.sound.play("holster", -6, false); this.later("draw", 0.14, -4); }

  update(): void {
    const t = this.now();
    if (this.spinning && t - this.lastCopterAt > SPIN_IDLE_S) { this.spinning = false; this.sound.play("spin_down", -6, false); }
    for (let i = this.due.length - 1; i >= 0; i--) {
      if (this.due[i].at > t) continue;
      const [d] = this.due.splice(i, 1);
      this.sound.play(d.name, d.db, false);
    }
  }

  private later(name: string, seconds: number, db: number): void {
    if (seconds <= 0) this.sound.play(name, db, false);
    else this.due.push({ at: this.now() + seconds, name, db });
  }
}
