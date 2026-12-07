// ---------------------------------------------------------------------------
// layout.ts
// Purpose : Everything that depends on the shape of the frame. WIDE is the title screen's own card; TALL is the
//           9:16 promo layout, with YEET stacked over POWDER so the word stays big on a phone.
//           Distances are canvas pixels; the art pieces are drawn at their own size in both.
// ---------------------------------------------------------------------------
export interface Layout {
  w: number;
  h: number;
  /** Where the flopping letters land and bounce. */
  floor: number;
  walls: readonly [number, number];
  ceiling: number;
  burst: { x: number; y: number };
  /** How hard letters fly: sideways reach and height. */
  launch: { side: number; lift: number };
  /** The fireball's stretch, sideways and up-down. */
  spread: { x: number; y: number };
  /** The barrel's mouth: where the gunshot comes from. */
  mouth: { x: number; y: number };
  /** The web address stamped under the title (the "site" cut). */
  site: { x: number; y: number; size: number };
  /** Move of letter i (0 = Y) from its place on the wide card. */
  shift(letter: number): { x: number; y: number };
}

export const WIDE: Layout = {
  w: 1672,
  h: 941,
  floor: 872,
  walls: [30, 1642],
  ceiling: 24,
  burst: { x: 836, y: 520 },
  launch: { side: 720, lift: 1 },
  spread: { x: 1.25, y: 0.72 },
  mouth: { x: 1519, y: 459 },
  site: { x: 828, y: 668, size: 100 },
  shift: () => ({ x: 0, y: 0 }),
};

/** YEET (letters 0-3) centred on the upper line; POWDER with its barrel and flash centred below. */
const UPPER = { x: 134, y: 321 };
const LOWER = { x: -582, y: 506 };

export const TALL: Layout = {
  w: 1080,
  h: 1920,
  floor: 1420,
  walls: [20, 1060],
  ceiling: 40,
  burst: { x: 540, y: 960 },
  launch: { side: 430, lift: 1.2 },
  spread: { x: 0.75, y: 1.3 },
  mouth: { x: 1519 + LOWER.x, y: 459 + LOWER.y },
  site: { x: 540, y: 1175, size: 92 },
  shift: (letter) => (letter < 4 ? UPPER : LOWER),
};
