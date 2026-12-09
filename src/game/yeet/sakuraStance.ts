// ---------------------------------------------------------------------------
// sakuraStance.ts
// Purpose : Third person: the hips and feet under the Sakura's cuts. Each cut lands in its own stance (lunge, tall,
//           wide, narrow), turned into the swing, so the arm isn't doing it alone and no two endings read alike.
// Usage   : const s = sakuraStance(cut, since, swing)   // null when no cut is posing
// Notes   : hips = yaw (rad, + toward the figure's left); sink = how far the hips drop (m); left/right = thigh pitch
//           (rad, - is forward); width = each leg's spread (rad). operative.ts bends the knees to keep both feet on
//           the floor.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-09
// ---------------------------------------------------------------------------
import { sakuraCutWeights } from "../../core/yeet/sakuraCombo";

/** [hips yaw, sink (m), left thigh, right thigh, width] (degrees but the sink): guard, then where each cut ends. */
const ENDS: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 3],
  [32, 0.1, 10, -24, 15], // 1: turned left, right foot out, wide
  [-30, 0.02, -28, 18, 2], // 2: tall and narrow, left foot forward
  [20, 0.28, 26, -55, 4], // 3: deep lunge on the right foot
  [-6, 0, -4, 4, 20], // 4: upright, feet wide and square
  [8, 0.3, -55, 32, 8], // 5: dropping onto the left foot
  [-34, 0.04, 14, -20, 2], // 6: risen out of the spin
];

export interface Stance { hips: number; sink: number; left: number; right: number; width: number }

export function sakuraStance(cut: number, since: number, swing: number): Stance | null {
  const w = sakuraCutWeights(cut, since, swing);
  if (!w) return null;
  const at = (i: number) => w.from * ENDS[cut - 1][i] + w.mid * (ENDS[cut - 1][i] + ENDS[cut][i]) / 2 + w.to * ENDS[cut][i] + w.guard * ENDS[0][i];
  const rad = Math.PI / 180;
  return { hips: at(0) * rad, sink: Math.max(0, at(1) + w.mid * 0.05), left: at(2) * rad, right: at(3) * rad, width: at(4) * rad };
}
