// ---------------------------------------------------------------------------
// soundFalloff.ts
// Purpose : How much quieter a sound gets with distance from the listener, in dB. Other players' gunshots used to
//           play at full volume across the whole map (playtest 2026-11-30: "always loud, even far away").
// Usage   : sound.play("pea", falloffDb(distance))   // 0 dB up close, quieter with distance, -Infinity = skip
// Notes   : Inverse-distance law (-6 dB per doubling) past `near`, clamped at `floorDb` so a distant fight is
//           still faintly audible, and silent beyond `cull`. Pure: no Web Audio, unit tested.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

/** Tunables: metres and dB. */
export const FALLOFF = {
  near: 4,       // full volume inside this radius
  floorDb: -30,  // never quieter than this while still audible
  cull: 140,     // beyond this, not played at all
};

/** Gain offset in dB for a sound `dist` metres from the listener; -Infinity means do not play it. */
export function falloffDb(dist: number, f = FALLOFF): number {
  if (!Number.isFinite(dist) || dist > f.cull) return -Infinity;
  if (dist <= f.near) return 0;
  return Math.max(f.floorDb, -20 * Math.log10(dist / f.near));
}
