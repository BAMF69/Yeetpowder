// ---------------------------------------------------------------------------
// lookLimit.ts
// Purpose : Anti-snap look limiter (docs/SECURITY_AUDIT.md finding 6). A seat's look change per sim step is capped at
//           TUNING.maxLookPerStep; anything above that is owed and paid out on later steps, so a one-tick aimbot
//           snap becomes a visible ~4-step turn while an honest low-frame-rate mouse batch still arrives whole.
// Usage   : const look = new LookLimiter(); const { dYaw, dPitch } = look.take(rawYaw, rawPitch)  // once per step
// Notes   : The predicting client (predict.ts) and the room (room.ts) both run this, so an honest client never sends
//           more than the cap and the room's carry stays at zero: prediction and server agree exactly. The owed
//           amount is bounded (MAX_OWED) so a flood of huge deltas cannot bank a turn. Non-finite input counts as 0.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { TUNING } from "../core/yeet/tuning";

/** Most look change a seat may have owed (rad): one full turn. */
export const MAX_OWED = 2 * Math.PI;

const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

export class LookLimiter {
  private yaw = 0;
  private pitch = 0;

  constructor(private readonly cap = TUNING.maxLookPerStep) {}

  /** This step's capped look change; the rest is carried to the next call. */
  take(dYaw: number, dPitch: number): { dYaw: number; dPitch: number } {
    const y = clamp(this.yaw + (Number.isFinite(dYaw) ? dYaw : 0), MAX_OWED);
    const p = clamp(this.pitch + (Number.isFinite(dPitch) ? dPitch : 0), MAX_OWED);
    const out = { dYaw: clamp(y, this.cap), dPitch: clamp(p, this.cap) };
    this.yaw = y - out.dYaw; this.pitch = p - out.dPitch;
    return out;
  }

  /** True while some look change is still owed. */
  get owing(): boolean { return this.yaw !== 0 || this.pitch !== 0; }

  reset(): void { this.yaw = this.pitch = 0; }
}

// ---------------------------------------------------------------------------
// end of lookLimit.ts
// ---------------------------------------------------------------------------
