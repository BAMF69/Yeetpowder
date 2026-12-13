// ---------------------------------------------------------------------------
// movementSounds.ts
// Purpose : When a player's body makes a sound: footsteps (one per stride, by speed and surface), jump, soft and heavy
//           landings, getting up. Engine-free so it is unit tested; src/game/yeet/movementSounds.ts plays the result.
// Usage   : const s = new Strider(rules.stride_m, rules.speed_bands);  s.step(slot, body, dt) -> "walk"|"run"|"sprint"|null
//           moveCues(was, is, jumpSpeed, rules) -> ("jump"|"land"|"land_heavy"|"standup")[]
//           surfaceAt(rules.surfaces, levelId, y) -> "sand"|"metal"|"concrete"|"scrap"
// Notes   : Numbers are data/movement_sounds.json. A step is owed every `stride` metres walked on the ground, so a
//           faster player steps faster and a standing one never does. Tumbling, getting up, stunned, swimming, dead
//           and airborne bodies make no steps.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
export type Surface = "sand" | "metal" | "concrete" | "scrap";
export type StepKind = "walk" | "run" | "sprint";
export type MoveCue = "jump" | "land" | "land_heavy" | "standup";

/** The parts of a player's state these sounds read (a snapshot: the sim changes its players in place). */
export interface MoveBody {
  dead: number; onGround: boolean; velY: number; speed: number; stun: number; getUp: number; tumbling: number; swimT: number;
}

export interface MoveRules {
  land: { min_speed: number; heavy_speed: number };
}

export interface SurfaceRules {
  default: string;
  metal_above: Record<string, number>;
  /** Height (m) above which a level's ground is junk piles (scrap steps). */
  scrap_above?: Record<string, number>;
  ground: Record<string, string>;
  [list: string]: string | string[] | Record<string, number> | Record<string, string> | undefined;
}

/** Whether a body can be heard walking at all this frame. */
export function grounded(b: MoveBody): boolean {
  return b.dead === 0 && b.onGround && b.stun === 0 && b.getUp === 0 && b.tumbling === 0 && b.swimT === 0;
}

/** The kind of step at a speed (m/s), or null when too slow to step. */
export function stepKind(speed: number, bands: { min: number; walk_below: number; sprint_above: number }): StepKind | null {
  if (speed < bands.min) return null;
  return speed < bands.walk_below ? "walk" : speed > bands.sprint_above ? "sprint" : "run";
}

/** Counts metres walked per player and says when a stride is complete. */
export class Strider {
  private readonly walked = new Map<number, number>();

  constructor(private readonly stride: Record<StepKind, number>, private readonly bands: { min: number; walk_below: number; sprint_above: number }) {}

  step(slot: number, body: MoveBody, dt: number): StepKind | null {
    const kind = grounded(body) ? stepKind(body.speed, this.bands) : null;
    if (!kind) { this.walked.set(slot, 0); return null; } // the next step starts a fresh stride, not a half-finished one
    const length = this.stride[kind];
    const so = (this.walked.get(slot) ?? length * 0.5) + body.speed * dt; // half a stride in: the first step comes quickly
    if (so < length) { this.walked.set(slot, so); return null; }
    this.walked.set(slot, so - length);
    return kind;
  }

  forget(slot: number): void { this.walked.delete(slot); }
}

/** Jump, landing and get-up cues from what changed in a body between two frames. */
export function moveCues(was: MoveBody, is: MoveBody, jumpSpeed: number, rules: MoveRules): MoveCue[] {
  if (is.dead > 0 || was.dead > 0) return [];
  const cues: MoveCue[] = [];
  if (is.onGround && !was.onGround) {
    const fell = -was.velY;
    if (fell >= rules.land.heavy_speed) cues.push("land_heavy");
    else if (fell >= rules.land.min_speed && is.tumbling === 0 && is.getUp === 0) cues.push("land");
  }
  if (is.getUp > 0 && was.getUp === 0) cues.push("standup");
  // a take-off at the jump's own speed (a launch or a knockback leaves the ground faster and is not a hop)
  if (was.onGround && !is.onGround && is.velY <= jumpSpeed + 0.1 && is.velY >= jumpSpeed - 4) cues.push("jump");
  return cues;
}

/** What is underfoot at height y on a level ("island-party" counts as "island"). */
export function surfaceAt(rules: SurfaceRules, levelId: string, y: number): Surface {
  const id = levelId.replace(/-party$/, "");
  const above = rules.metal_above[id];
  if (above !== undefined && y >= above) return "metal";
  const scrap = rules.scrap_above?.[id];
  if (scrap !== undefined && y >= scrap) return "scrap";
  const ground = rules.ground[id];
  if (ground) return ground as Surface;
  for (const s of ["sand", "concrete", "metal"] as const) {
    const list = rules[s];
    if (Array.isArray(list) && list.includes(id)) return s;
  }
  return rules.default as Surface;
}
