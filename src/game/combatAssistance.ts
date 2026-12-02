import { aimAssist, anglesTo, pickTarget, turnToward, type AssistIn } from "../core/yeet/aimAssist";
import { rayArena, type Arena } from "../core/yeet/arena";
import { planShakeMove, type ShakeDir, type ShakeRunner } from "../core/yeet/shake";
import { TUNING } from "../core/yeet/tuning";
import { len, normalize, vec, type Vec3 } from "../core/yeet/vec";
import { PIVOT } from "./yeet/figures";

export function combatAimAssist(look: AssistIn, targets: Vec3[], visible: (index: number) => boolean, airborneCopter: boolean) {
  const tuning = TUNING.touch.assist;
  return aimAssist(look, targets, visible, airborneCopter
    ? { ...tuning, cone: .23, friction: .62, pull: 1.55 }
    : tuning);
}

/** Keep a controller Sakura combo pointed toward a nearby opponent inside the player's forward view. */
export function sakuraComboTurn(look: AssistIn, targets: Vec3[], visible: (index: number) => boolean, lunge: boolean) {
  const index = pickTarget(look.eye, look.yaw + look.dYaw, look.pitch + look.dPitch, targets, visible, .62, 10);
  if (index < 0) return null;
  const desired = anglesTo(look.eye, targets[index]);
  return turnToward(look.yaw + look.dYaw, look.pitch, { yaw: desired.yaw, pitch: look.pitch },
    lunge ? .38 : 5 * look.dt);
}

export function combatSight(arena: Arena, eye: Vec3, targets: Vec3[]): (index: number) => boolean {
  return (index) => {
    const target = targets[index];
    const offset = vec(target.x - eye.x, target.y - eye.y, target.z - eye.z);
    const distance = len(offset);
    return rayArena(arena, eye, normalize(offset), distance) >= distance - 0.4;
  };
}

type Fighter = { pos: Vec3; weapon: Parameters<typeof planShakeMove>[0]; yaw: number; pitch: number };

export function combatShake(fighter: Fighter, dir: ShakeDir, targets: Vec3[], visible: (index: number) => boolean) {
  let best = Infinity;
  if (fighter.weapon === "reaper") {
    targets.forEach((target, index) => {
      const flat = Math.hypot(target.x - fighter.pos.x, target.z - fighter.pos.z);
      if (flat < best && Math.abs(target.y - (fighter.pos.y + PIVOT)) < 1.9 && visible(index)) best = flat;
    });
  }
  const reach = TUNING.reaper.hook.range + TUNING.player.halfWidth;
  const reapInRange = best <= reach + TUNING.touch.shake.reapReach;
  const reapDash = reapInRange ? Math.max(0, best - reach + 0.5) / TUNING.sprint.speed : 0;
  return planShakeMove(fighter.weapon, dir, { reapInRange, reapDash }, TUNING);
}

export function combatShakeLook(runner: ShakeRunner, fighter: Fighter, eye: Vec3, targets: Vec3[],
  visible: (index: number) => boolean, dt: number): { dYaw: number; dPitch: number } | null {
  const goal = runner.look();
  if (!goal) return null;
  const { yaw, pitch } = fighter;
  const s = TUNING.touch.shake;
  if (goal.kind === "pitch") return turnToward(yaw, pitch, { yaw, pitch: goal.pitch }, s.homeRate * dt);
  const index = pickTarget(eye, yaw, pitch, targets, visible, s.homeCone, s.homeRange);
  return index < 0 ? null : turnToward(yaw, pitch, anglesTo(eye, targets[index]), (runner.active ? s.homeRate : s.lockRate) * dt);
}
