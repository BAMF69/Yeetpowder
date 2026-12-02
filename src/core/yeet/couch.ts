import { NO_INPUT, type YeetInput } from "./sim";
import { stick } from "../analog";
import type { ShakeDir } from "./shake";
import { fovForAspect } from "./view";
export interface PadState { axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }
export const COMBAT_PAD_BUTTONS = { fire: 7, aim: 6, sprint: 10, heal: 3, reload: 1, slash: 2, gunblade: 11 } as const;

export function stickShakeDirection(x: number, y: number): ShakeDir {
  if (Math.max(Math.abs(x), Math.abs(y)) < 0.35) return "up";
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? "left" : "right";
  return y > 0 ? "down" : "up";
}

export interface CouchFrame { input: YeetInput; dYaw: number; dPitch: number; cycle: number; pause: boolean; shake?: ShakeDir }
const axis = (n = 0) => Math.abs(n) <= 0.2 ? 0 : Math.sign(n) * (Math.abs(n) - 0.2) / 0.8;
export function padFrame(pad: PadState | null, before: readonly boolean[], dt: number, sprinting = false, sensitivity = 1, deadzone = 0.2, invertY = false): CouchFrame {
  const held = (i: number) => !!pad?.buttons[i]?.pressed || (pad?.buttons[i]?.value ?? 0) > 0.5;
  const pressed = (i: number) => held(i) && !before[i];
  const b = COMBAT_PAD_BUTTONS;
  const look = stick(pad?.axes[2] ?? 0, pad?.axes[3] ?? 0, deadzone, invertY);
  return { input: { ...NO_INPUT, moveX: axis(pad?.axes[0]), moveZ: -axis(pad?.axes[1]),
    jump: pressed(0), firePressed: pressed(b.fire), fireHeld: held(b.fire), aiming: held(b.aim),
    reload: pressed(b.reload), heal: pressed(b.heal), slash: pressed(b.slash), slashHeld: held(b.slash),
    sprint: !!pad && (sprinting !== pressed(b.sprint)) },
    shake: pressed(b.gunblade) ? stickShakeDirection(pad?.axes[2] ?? 0, pad?.axes[3] ?? 0) : undefined,
    dYaw: -look.x * 2.8 * dt * sensitivity, dPitch: -look.y * 2.2 * dt * sensitivity,
    cycle: pressed(5) ? 1 : pressed(4) ? -1 : 0, pause: pressed(9) };
}
/** Normalized viewport rectangles, top-to-bottom (renderer converts to bottom-origin pixels). */
export function couchViews(count: number): { x: number; y: number; w: number; h: number }[] {
  if (count <= 1) return count === 1 ? [{ x: 0, y: 0, w: 1, h: 1 }] : []; // TV couch: one phone joined so far
  return Array.from({ length: count }, (_, i) => count === 2 ? { x: 0, y: i / 2, w: 1, h: 0.5 }
    : { x: (i % 2) / 2, y: Math.floor(i / 2) / 2, w: 0.5, h: 0.5 });
}

/** Split-screen tunables: the widest sideways view a split view may have (a 2-player view is very wide). */
export const COUCH_TUNING = { maxHFov: 110 };

/**
 * A split view's vertical fov: the screen-shape rule every view uses (view.ts), then narrowed so a very wide view
 * (two players stacked on a TV: about 3.5:1) sees no more than maxHFov degrees sideways instead of a fish-eye.
 */
export function splitFov(fov: number, aspect: number, maxHFov = COUCH_TUNING.maxHFov): number {
  const base = fovForAspect(fov, aspect);
  const cap = 2 * Math.atan(Math.tan((maxHFov * Math.PI) / 360) / Math.max(aspect, 1e-3)) * 180 / Math.PI;
  return Math.min(base, cap);
}
