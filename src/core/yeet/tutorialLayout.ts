import type { TutorialBoard, TutorialStep } from "./tutorial";
import type { Pickup } from "./levels";
import type { Vec3 } from "./vec";

const sign = (x: number, y: number, z: number, yaw = 0, width = 3.5): TutorialBoard =>
  ({ center: { x, y, z }, yaw, pitch: 0, width, height: width * 0.38 });
const east = -Math.PI / 2;
const west = Math.PI / 2;

export const TUTORIAL_SPAWN = { x: -2, y: 0, z: 14.5 };
export const TUTORIAL_DUMMY = { x: -9.4, y: 5, z: -15 };
export const TUTORIAL_BOARDS = {
  intro: sign(-2, 1.7, 9),
  pistol: sign(2, 1.7, 9),
  "pistol-aim": sign(7.3, 1.7, 4.6),
  launch: sign(-4.9, 1.8, -18.3, 0, 4.8),
  dummy: sign(-8.5, 6.85, -17.9, east),
  walls: sign(-11.7, 6.65, -19.2),
  feet: sign(-16.1, 6.65, -19.2),
  recovery: sign(-16.1, 6.65, -12.5, Math.PI),
  "recovery-demo": sign(-14, 6.65, -14, Math.PI),
  "sakura-combo": sign(12, 1.75, 7.8, Math.PI),
  "sakura-lunge": sign(16.1, 1.8, 10, east),
  "sakura-dash": sign(16.1, 1.85, 14.5, east, 4.3),
  "sakura-ultra": sign(12.8, 1.85, 18.4, Math.PI, 4.3),
  "sakura-finisher": sign(7.1, 1.75, 14.4, west),
  "sakura-shake-lunge": sign(13, 1.75, 10.8, east),
  "sakura-shake-ultra": sign(10.3, 1.75, 15.4, Math.PI),
  "reaper-flip": sign(-11, 1.75, 10, west),
  "reaper-hook": sign(-15, 1.75, 12.1, west),
  "reaper-cartwheel": sign(-14.8, 1.75, 15.6, west),
  "reaper-shake-hook": sign(-16.1, 1.75, 11, west),
  "reaper-shake-far": sign(-9.2, 1.75, 16.5, Math.PI),
  "axe-rocket": sign(8.6, 1.75, -10.5),
  "axe-grenade": sign(14.3, 1.75, -13.6),
  "axe-shake": sign(10.2, 1.75, -17.1),
  "health-pickup": sign(-10.67, 2, -6.9, east, 4.5),
  heal: sign(1.5, 1.9, -10.8, 0, 4.8),
} satisfies Record<Exclude<TutorialStep, "completion-delay" | "done" | "free-practice">, TutorialBoard>;

export const TUTORIAL_TRUCK = { x: -12, z: -8 };
export const TUTORIAL_HEALTH_PICKUP: Vec3 = { x: -9.65, y: 0, z: -8 };

export const TUTORIAL_TARGET_SPAWNS: Record<"sakura" | "reaper" | "axe", Vec3> = {
  sakura: { x: 12, y: 0, z: 10.4 },
  reaper: { x: -13, y: 0, z: 13 },
  axe: { x: 10.5, y: 0, z: -14.3 },
};

export const PRACTICE_PICKUPS: readonly Pickup[] = [
  { weapon: "sniper", pos: { x: 5.4, y: 0, z: 4.5 } },
  { weapon: "copter", pos: { x: 13.8, y: 0, z: 1.2 } },
  { weapon: "rocket", pos: { x: -5.5, y: 0, z: -6.6 } },
  { weapon: "grenade", pos: { x: 1.8, y: 0, z: -12.6 } },
  { weapon: "shield", pos: { x: -6, y: 0, z: 9.5 } },
  { weapon: "sakura", pos: { x: 11.5, y: 0, z: 11.9 } },
  { weapon: "reaper", pos: { x: -12, y: 0, z: 15.2 } },
  { weapon: "axe", pos: { x: 12.6, y: 0, z: -11.4 } },
];
