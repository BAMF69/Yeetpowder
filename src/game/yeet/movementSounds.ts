// ---------------------------------------------------------------------------
// movementSounds.ts
// Purpose : Plays the body sounds in a match: footsteps, jump, landings, getting up (core/movementSounds.ts decides
//           when, data/movement_sounds.json how loud). You and your split-screen seats sit well under the guns;
//           other players are heard by distance, only the nearest few, and not at all beyond a short range.
// Usage   : const moves = new MovementSounds(sound); each frame moves.update(players, dt, levelId)
//           (the same player list the barks get). ?moves=off mutes them.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import movesJson from "../../../data/movement_sounds.json";
import { moveCues, Strider, surfaceAt, type MoveBody, type MoveCue, type StepKind, type SurfaceRules } from "../../core/movementSounds";
import { TUNING } from "../../core/yeet/tuning";
import { shell } from "../../shell/app";
import type { YeetSound } from "./sound";

const RULES = movesJson;

/** Which sound each cue plays. A jump and a get-up have none: the operator's own grunt and the body-fall thud carry
 *  them (no jump or get-up take was approved on the soundboard, 2026-12-12). Landings: soft thuds, or the hard set. */
const CUE_EVENT: Record<MoveCue, string | null> = { jump: null, standup: null, land: "thud", land_heavy: "thud_hard" };

export interface MovePlayer {
  slot: number;
  /** On this screen (you, or a split-screen seat). */
  own: boolean;
  /** Distance falloff for a player who is not on this screen. */
  falloffDb: number;
  body: { dead: number; onGround: boolean; stun: number; getUp: number; tumbling: number; swimT: number;
    vel: { x: number; y: number; z: number }; pos: { y: number } };
}

export class MovementSounds {
  private readonly off = shell.params.get("moves") === "off";
  private readonly strider = new Strider(RULES.stride_m as Record<StepKind, number>, RULES.speed_bands);
  private readonly was = new Map<number, MoveBody>();

  constructor(private readonly sound: YeetSound) {}

  update(players: readonly MovePlayer[], dt: number, levelId: string): void {
    if (this.off || dt <= 0) return;
    // the nearest few others only: eight players must not pile their steps up
    const heard = new Set(players.filter((p) => p.own || p.falloffDb >= RULES.others_min_db));
    let others = 0;
    let swimming = false;
    let air = 0; // the fastest own body in the air (m/s), for the wind
    for (const p of players) {
      if (!p.own || p.body.dead > 0) continue;
      if (p.body.swimT > 0) swimming = true;
      else if (!p.body.onGround) air = Math.max(air, Math.hypot(p.body.vel.x, p.body.vel.y, p.body.vel.z));
    }
    // loops (soundboard picks, 2026-12-12): paddling while you swim, rushing air on a big launch or fall
    this.sound.loop("swim", swimming ? RULES.water.swim_db : -Infinity);
    const w = RULES.wind;
    this.sound.loop("wind_fall_slow", air >= w.slow_from && air < w.fast_from ? w.slow_db : -Infinity);
    this.sound.loop("wind_fall_fast", air >= w.fast_from ? w.fast_db : -Infinity);
    for (const p of [...players].sort((a, b) => Number(b.own) - Number(a.own) || b.falloffDb - a.falloffDb)) {
      const is: MoveBody = { dead: p.body.dead, onGround: p.body.onGround, velY: p.body.vel.y, speed: Math.hypot(p.body.vel.x, p.body.vel.z),
        stun: p.body.stun, getUp: p.body.getUp, tumbling: p.body.tumbling, swimT: p.body.swimT };
      const was = this.was.get(p.slot);
      this.was.set(p.slot, is); // everyone is tracked, heard or not: a player walking into earshot has no stale last frame
      if (!was || !heard.has(p)) continue;
      if (!p.own && ++others > RULES.max_others) continue;
      const db = p.own ? RULES.own_db : RULES.others_db + p.falloffDb;
      if (was.swimT === 0 && is.swimT > 0) this.sound.play("splash", db + RULES.water.splash_db, !p.own);
      for (const cue of moveCues(was, is, TUNING.player.jumpSpeed, RULES)) {
        const event = CUE_EVENT[cue];
        if (event) this.sound.play(event, db + (cue === "land_heavy" ? RULES.land.heavy_db : RULES.land.soft_db), !p.own);
      }
      const step = this.strider.step(p.slot, is, dt);
      if (step) {
        const surface = surfaceAt(RULES.surfaces as unknown as SurfaceRules, levelId, p.body.pos.y);
        this.sound.play(`step_${surface}`, db + RULES.step_db[step], !p.own);
      }
    }
  }
}
