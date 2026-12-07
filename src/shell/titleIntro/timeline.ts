// ---------------------------------------------------------------------------
// timeline.ts
// Purpose : Every time and tuning number of the 5 s animated title card, in one place.
//           Times are seconds from the start; distances are pixels on the 1672x941 title art.
// ---------------------------------------------------------------------------
export const CARD = { w: 1672, h: 941 };

export const T = {
  end: 5,
  boom: 0.45,
  /** Letter i starts picking itself up at getUp + i * getUpStagger, takes pushUp then hop. */
  getUp: 2.15,
  getUpStagger: 0.065,
  pushUp: 0.5,
  hop: 0.42,
  /** Letters ease onto their exact home pose between these (so the last frame is the real card). */
  settle: [3.75, 4.0] as const,
  barrel: 3.8,
  shot: 4.28,
  /** Cross-fade to the untouched title art. */
  finalFade: [4.72, 4.98] as const,
};

/** The 1.5 s promo cut: the word already standing, the barrel pops out, bang, "Yeetpowder!". */
export const STING = { end: 1.5, barrel: 0.04, shot: 0.28 };

export const PHYS = {
  gravity: 3000,
  floor: 872,
  walls: [30, 1642] as const,
  ceiling: 24,
  burst: { x: 836, y: 520 },
  step: 1 / 240,
};

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const ramp = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
export const smooth = (v: number): number => v * v * (3 - 2 * v);

/** Seeded random (mulberry32): the intro plays the same way every time. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
