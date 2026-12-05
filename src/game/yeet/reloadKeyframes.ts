export const RELOAD_TRACKS = ["pistol", "copter", "shotgun", "sniper", "reaper", "sakura", "axe", "axe-grenade", "rocket"] as const;
export type ReloadTrack = typeof RELOAD_TRACKS[number];
export type ReloadEditTrack = ReloadTrack | `${ReloadTrack}-left`;

export interface ReloadFrame {
  at: number;
  action: number;
  x: number;
  y: number;
  z: number;
  pitch: number;
  yaw: number;
  roll: number;
}

export const RELOAD_CHANNELS = ["x", "y", "z", "pitch", "yaw", "roll", "action"] as const;
export type ReloadChannel = typeof RELOAD_CHANNELS[number];

export function isReloadTrack(id: unknown): id is ReloadTrack {
  return RELOAD_TRACKS.includes(id as ReloadTrack);
}

export function isReloadEditTrack(id: unknown): id is ReloadEditTrack {
  return isReloadTrack(id) || (typeof id === "string" && id.endsWith("-left") && isReloadTrack(id.slice(0, -5)));
}

export function validReloadFrames(value: unknown, wrist = false): value is ReloadFrame[] {
  if (!Array.isArray(value) || value.length > 48 || (!wrist && value.length < 2)) return false;
  if (!wrist && (value[0]?.at !== 0 || value[0]?.action !== 0 || value.at(-1)?.at !== 1 || value.at(-1)?.action !== 1)) return false;
  return value.every((f, i) => f && typeof f.at === "number" && Number.isFinite(f.at) && f.at >= 0 && f.at <= 1
    && (i === 0 || (f.at > value[i - 1].at && f.action >= value[i - 1].action))
    && RELOAD_CHANNELS.every((key) => typeof f[key] === "number" && Number.isFinite(f[key])
      && (key === "action" ? f[key] >= 0 && f[key] <= 1 : Math.abs(f[key]) <= (key.length === 1 ? 2 : 180))));
}

export function sampleReloadFrames(frames: readonly ReloadFrame[], at: number): ReloadFrame {
  const to = frames.findIndex((f) => f.at >= at);
  if (to < 1) return frames[to === 0 ? 0 : frames.length - 1];
  const a = frames[to - 1], b = frames[to];
  const t = (at - a.at) / (b.at - a.at);
  const smooth = t * t * (3 - 2 * t);
  const sample = { ...a, at };
  for (const key of RELOAD_CHANNELS) sample[key] = a[key] + (b[key] - a[key]) * (key === "action" ? t : smooth);
  return sample;
}
