import * as THREE from "three";
import type { WeaponId } from "../../core/yeet/tuning";
import saved from "../../../data/yeet/reload-keyframes.json";
import { isReloadEditTrack, isReloadTrack, sampleReloadFrames, validReloadFrames,
  type ReloadEditTrack, type ReloadFrame, type ReloadTrack } from "./reloadKeyframes";

const HOLDS: Record<ReloadTrack, readonly [number, number, number, number, number]> = {
  pistol: [-0.08, 0.135, -0.14, 40, -7],
  copter: [-0.145, 0.27, -0.25, 63, -7],
  shotgun: [-0.115, 0.12, -0.23, 49, 24],
  sniper: [-0.12, 0.18, -0.22, 50, -7],
  reaper: [-0.115, 0.18, -0.22, 44, -7],
  sakura: [-0.11, 0.09, -0.19, 38, -7],
  axe: [-0.14, 0.22, 0.09, 44, -53],
  "axe-grenade": [-0.11, 0.08, -0.22, -44, 12],
  // rocket: held lower, further out and less across the middle so the reload hides less of the view (playtest 2026-12-08)
  rocket: [0.01, -0.18, -0.32, 48, -12],
};

export function defaultReloadFrames(id: ReloadTrack): ReloadFrame[] {
  const [x, y, z, yaw, roll] = HOLDS[id];
  const rest = (at: number): ReloadFrame => ({ at, action: at, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 });
  const pose = (at: number): ReloadFrame => ({ at, action: at, x, y, z, pitch: 0, yaw, roll });
  return id === "rocket"
    ? [rest(0), pose(0.22), pose(0.75), rest(1)]
    : [rest(0), rest(0.035), pose(0.20), pose(0.72), rest(0.99), rest(1)];
}

export const reloadTracks = new Map<ReloadEditTrack, readonly ReloadFrame[]>();
for (const [id, frames] of Object.entries(saved)) {
  if (isReloadEditTrack(id) && validReloadFrames(frames, id.endsWith("-left"))) reloadTracks.set(id, frames);
}
if (import.meta.hot) {
  import.meta.hot.on("yeet:reload-keyframes", ({ id, frames }) => {
    if (isReloadEditTrack(id) && validReloadFrames(frames, id.endsWith("-left"))) reloadTracks.set(id, frames);
  });
}

export function sampleReloadWrist(frames: readonly ReloadFrame[], at: number, rotation = new THREE.Quaternion()): ReloadFrame | undefined {
  if (!frames.length || at < frames[0].at || at > frames[frames.length - 1].at) return;
  const i = frames.findIndex((frame) => frame.at >= at);
  const a = frames[Math.max(0, i - 1)], b = frames[i];
  const rad = THREE.MathUtils.degToRad;
  const euler = new THREE.Euler(rad(a.pitch), rad(a.yaw), rad(a.roll));
  rotation.setFromEuler(euler);
  if (a !== b) {
    const t = THREE.MathUtils.smoothstep(at, a.at, b.at);
    rotation.slerp(new THREE.Quaternion().setFromEuler(euler.set(rad(b.pitch), rad(b.yaw), rad(b.roll))), t);
  }
  euler.setFromQuaternion(rotation);
  const deg = THREE.MathUtils.radToDeg;
  return { ...sampleReloadFrames(frames, at), pitch: deg(euler.x), yaw: deg(euler.y), roll: deg(euler.z) };
}

export function reloadWrist(id: string, at: number, rotation: THREE.Quaternion): ReloadFrame | undefined {
  if (!isReloadTrack(id)) return;
  const frames = reloadTracks.get(`${id}-left`);
  return frames && sampleReloadWrist(frames, at, rotation);
}

export function reloadPose(weapon: WeaponId, reload: number, alternate = 0): ReloadFrame | undefined {
  const id = weapon === "axe" && alternate > 0 ? "axe-grenade" : weapon;
  if (!isReloadTrack(id)) return;
  const at = id === "axe-grenade" ? alternate : reload;
  // A rest key in an authored track must never offset the idle weapon.
  if (at <= 0) return;
  return sampleReloadFrames(reloadTracks.get(id) ?? defaults[id], at);
}

const defaults = Object.fromEntries(Object.keys(HOLDS).map((id) => [id, defaultReloadFrames(id as ReloadTrack)])) as Record<ReloadTrack, ReloadFrame[]>;
