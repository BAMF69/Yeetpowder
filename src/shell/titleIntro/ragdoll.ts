// ---------------------------------------------------------------------------
// ragdoll.ts
// Purpose : The letters as floppy bodies. Each letter is a 3x4 grid of points (Verlet): blasted out of the
//           explosion, tumbling and flopping on the floor, then driven by a spring toward a "getting up" pose
//           and finally its place on the title card. No DOM: the whole run is simulated up front, so any frame
//           can be drawn from it, and the impacts it records time the sound.
// Pseudocode:
//   before its get-up: gravity + neighbour links + a weak pull to the letter's own rigid shape + walls/floor
//   getting up: target = stand on the floor (push up), then hop in an arc to the home slot
//               points chase the target on springs; upper rows are softer, so the letter sags and whips
//   settle: blend to the exact home pose
// ---------------------------------------------------------------------------
import { WIDE, type Layout } from "./layout";
import { clamp01, PHYS, ramp, rng, smooth, T } from "./timeline";

export interface LetterRect { x: number; y: number; w: number; h: number }
export type ImpactKind = "thud" | "takeoff" | "land";
export interface Impact { t: number; letter: number; kind: ImpactKind; power: number }

export const COLS = 3;
export const ROWS = 4;
export const FPS = 120;
const N = COLS * ROWS;

export interface RagdollRun {
  /** frames[f][letter] = x0,y0,x1,y1,... row by row, at FPS frames a second. */
  frames: Float32Array[][];
  impacts: Impact[];
}

interface Body {
  rest: Float64Array; // offsets from the letter's centre
  links: [number, number, number][];
  p: Float64Array;
  q: Float64Array; // previous positions
  home: LetterRect;
  start: number; // get-up time
  fall: { x: number; angle: number } | null;
  lastThud: number;
  left: boolean; // has taken off for its hop
  landed: boolean;
}

function makeBody(home: LetterRect, i: number): Body {
  const rest = new Float64Array(N * 2);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      rest[(r * COLS + c) * 2] = (c / (COLS - 1) - 0.5) * home.w;
      rest[(r * COLS + c) * 2 + 1] = (r / (ROWS - 1) - 0.5) * home.h;
    }
  }
  const links: [number, number, number][] = [];
  for (let a = 0; a < N; a++) {
    for (let b = a + 1; b < N; b++) {
      const dc = Math.abs((a % COLS) - (b % COLS));
      const dr = Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS));
      if (dc <= 1 && dr <= 1) links.push([a, b, Math.hypot(rest[a * 2]! - rest[b * 2]!, rest[a * 2 + 1]! - rest[b * 2 + 1]!)]);
    }
  }
  return { rest, links, p: new Float64Array(N * 2), q: new Float64Array(N * 2), home, start: T.getUp + i * T.getUpStagger,
    fall: null, lastThud: -1, left: false, landed: false };
}

/** Throw the letter out of the blast: away from the middle, upward, spinning and twisted. */
function launch(b: Body, i: number, count: number, rand: () => number, stage: Layout): void {
  const side = (i - (count - 1) / 2) / ((count - 1) / 2); // -1 (Y) .. 1 (R)
  const vx = side * stage.launch.side + (rand() - 0.5) * 420;
  const vy = -(1120 + rand() * 520) * stage.launch.lift;
  const spin = (rand() < 0.5 ? -1 : 1) * (7 + rand() * 8);
  const a0 = (rand() - 0.5) * 2.6;
  const cx = stage.burst.x + side * 130;
  const cy = stage.burst.y + (rand() - 0.5) * 110;
  const cos = Math.cos(a0);
  const sin = Math.sin(a0);
  for (let k = 0; k < N; k++) {
    const rx = b.rest[k * 2]! * cos - b.rest[k * 2 + 1]! * sin;
    const ry = b.rest[k * 2]! * sin + b.rest[k * 2 + 1]! * cos;
    b.p[k * 2] = cx + rx;
    b.p[k * 2 + 1] = cy + ry;
    const px = vx - spin * ry + (rand() - 0.5) * 520; // per-point jitter bends the letter
    const py = vy + spin * rx + (rand() - 0.5) * 520;
    b.q[k * 2] = b.p[k * 2]! - px * PHYS.step;
    b.q[k * 2 + 1] = b.p[k * 2 + 1]! - py * PHYS.step;
  }
}

/** Centre and best-fit rotation of the points against the rest shape. */
export function fit(p: ArrayLike<number>, rest: ArrayLike<number>): { x: number; y: number; angle: number } {
  let x = 0;
  let y = 0;
  for (let k = 0; k < N; k++) { x += p[k * 2]!; y += p[k * 2 + 1]!; }
  x /= N;
  y /= N;
  let s = 0;
  let c = 0;
  for (let k = 0; k < N; k++) {
    const dx = p[k * 2]! - x;
    const dy = p[k * 2 + 1]! - y;
    c += rest[k * 2]! * dx + rest[k * 2 + 1]! * dy;
    s += rest[k * 2]! * dy - rest[k * 2 + 1]! * dx;
  }
  return { x, y, angle: Math.atan2(s, c) };
}

function flop(b: Body, i: number, t: number, impacts: Impact[], stage: Layout): void {
  const h = PHYS.step;
  for (let k = 0; k < N * 2; k += 2) {
    const x = b.p[k]!;
    const y = b.p[k + 1]!;
    b.p[k] = x + (x - b.q[k]!) * 0.9988;
    b.p[k + 1] = y + (y - b.q[k + 1]!) * 0.9988 + PHYS.gravity * h * h;
    b.q[k] = x;
    b.q[k + 1] = y;
  }
  for (const [a, c, len] of b.links) {
    const dx = b.p[c * 2]! - b.p[a * 2]!;
    const dy = b.p[c * 2 + 1]! - b.p[a * 2 + 1]!;
    const d = Math.hypot(dx, dy) || 1;
    const f = ((d - len) / d) * 0.5 * 0.22; // soft: the letter bends like a body, not a plank
    b.p[a * 2]! += dx * f;
    b.p[a * 2 + 1]! += dy * f;
    b.p[c * 2]! -= dx * f;
    b.p[c * 2 + 1]! -= dy * f;
  }
  const m = fit(b.p, b.rest);
  const cos = Math.cos(m.angle);
  const sin = Math.sin(m.angle);
  for (let k = 0; k < N; k++) {
    const gx = m.x + b.rest[k * 2]! * cos - b.rest[k * 2 + 1]! * sin;
    const gy = m.y + b.rest[k * 2]! * sin + b.rest[k * 2 + 1]! * cos;
    b.p[k * 2]! += (gx - b.p[k * 2]!) * 0.034;
    b.p[k * 2 + 1]! += (gy - b.p[k * 2 + 1]!) * 0.034;
  }
  let hit = 0;
  for (let k = 0; k < N * 2; k += 2) {
    const vx = b.p[k]! - b.q[k]!;
    const vy = b.p[k + 1]! - b.q[k + 1]!;
    if (b.p[k + 1]! > stage.floor) {
      hit = Math.max(hit, vy / h);
      b.p[k + 1] = stage.floor;
      b.q[k + 1] = stage.floor + vy * 0.28;
      b.q[k] = b.p[k]! - vx * 0.93; // floor friction
    }
    if (b.p[k + 1]! < stage.ceiling) { b.p[k + 1] = stage.ceiling; b.q[k + 1] = stage.ceiling + vy * 0.4; }
    if (b.p[k]! < stage.walls[0]) { b.p[k] = stage.walls[0]; b.q[k] = stage.walls[0] + vx * 0.5; }
    if (b.p[k]! > stage.walls[1]) { b.p[k] = stage.walls[1]; b.q[k] = stage.walls[1] + vx * 0.5; }
  }
  if (hit > 420 && t - b.lastThud > 0.22) {
    b.lastThud = t;
    impacts.push({ t, letter: i, kind: "thud", power: clamp01(hit / 1800) });
  }
}

/** Where point k should be `u` seconds into the get-up. */
function pose(b: Body, k: number, u: number, floor: number): [number, number] {
  const fall = b.fall!;
  const push = clamp01(u / T.pushUp);
  const hop = clamp01((u - T.pushUp) / T.hop);
  const homeX = b.home.x + b.home.w / 2;
  const homeBase = b.home.y + b.home.h;
  const angle = fall.angle * (1 - smooth(clamp01(push * 1.15)));
  let baseX = fall.x;
  let baseY = floor;
  let sx = 1.12 - 0.12 * push;
  let sy = 0.55 + 0.45 * smooth(push);
  if (push > 0.8 && hop === 0) { sy -= (push - 0.8) * 1.4; sx += (push - 0.8) * 0.9; } // crouch before the jump
  // a letter that landed on its head pivots over without sinking into the floor
  const lift = Math.max(0, (b.home.w / 2) * sx * Math.abs(Math.sin(angle)), b.home.h * sy * -Math.cos(angle) + (b.home.w / 2) * sx * Math.abs(Math.sin(angle)));
  baseY -= lift;
  if (hop > 0) {
    baseX = fall.x + (homeX - fall.x) * smooth(hop);
    baseY = floor + (homeBase - floor) * hop - Math.sin(hop * Math.PI) * 130;
    const stretch = Math.sin(hop * Math.PI);
    sx = 1 - 0.12 * stretch;
    sy = 1 + 0.2 * stretch;
  }
  const after = u - T.pushUp - T.hop;
  if (after > 0) { // landing squash that rings out
    const ring = Math.exp(-after * 11) * Math.cos(after * 26);
    sy = 1 - 0.22 * ring;
    sx = 1 + 0.15 * ring;
  }
  const lx = b.rest[k * 2]! * sx;
  const ly = (b.rest[k * 2 + 1]! - b.home.h / 2) * sy; // measured up from the feet
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [baseX + lx * cos - ly * sin, baseY + lx * sin + ly * cos];
}

function rise(b: Body, i: number, t: number, impacts: Impact[], stage: Layout): void {
  const h = PHYS.step;
  const u = t - b.start;
  if (!b.fall) { const m = fit(b.p, b.rest); b.fall = { x: m.x, angle: m.angle }; }
  if (!b.left && u >= T.pushUp) { b.left = true; impacts.push({ t, letter: i, kind: "takeoff", power: 0.6 }); }
  if (!b.landed && u >= T.pushUp + T.hop) { b.landed = true; impacts.push({ t, letter: i, kind: "land", power: 0.8 }); }
  for (let k = 0; k < N; k++) {
    const row = Math.floor(k / COLS) / (ROWS - 1); // 0 head, 1 feet
    const stiff = (220 + 1500 * row * row) * (0.35 + 0.65 * ramp(u, 0, 0.3)) + 2400 * ramp(u, T.pushUp + T.hop * 0.5, T.pushUp + T.hop);
    const damp = 2 * Math.sqrt(stiff) * 0.55;
    const [tx, ty] = pose(b, k, u, stage.floor);
    for (let a = 0; a < 2; a++) {
      const j = k * 2 + a;
      const x = b.p[j]!;
      const v = (x - b.q[j]!) / h;
      const next = v + (stiff * ((a ? ty : tx) - x) - damp * v) * h;
      b.q[j] = x;
      b.p[j] = x + next * h;
      if (a === 0) b.p[j] = Math.min(stage.w, Math.max(0, b.p[j]!)); // a springy overshoot stays in the frame
    }
  }
}

/** Simulate every letter from the blast to the end of the intro. */
export function simulate(homes: readonly LetterRect[], stage: Layout = WIDE, seed = 7): RagdollRun {
  const rand = rng(seed);
  const bodies = homes.map(makeBody);
  bodies.forEach((b, i) => launch(b, i, bodies.length, rand, stage));
  const frames: Float32Array[][] = [];
  const impacts: Impact[] = [];
  const sub = Math.round(1 / (FPS * PHYS.step));
  for (let f = 0; f <= Math.round(T.end * FPS); f++) {
    const time = f / FPS;
    if (time > T.boom) {
      for (let s = 0; s < sub; s++) {
        const t = time - (sub - s) * PHYS.step;
        bodies.forEach((b, i) => (t < b.start ? flop(b, i, t, impacts, stage) : rise(b, i, t, impacts, stage)));
      }
    }
    const settle = smooth(ramp(time, ...T.settle));
    frames.push(bodies.map((b) => {
      const out = new Float32Array(N * 2);
      for (let k = 0; k < N; k++) {
        const hx = b.home.x + b.home.w / 2 + b.rest[k * 2]!;
        const hy = b.home.y + b.home.h / 2 + b.rest[k * 2 + 1]!;
        out[k * 2] = b.p[k * 2]! + (hx - b.p[k * 2]!) * settle;
        out[k * 2 + 1] = b.p[k * 2 + 1]! + (hy - b.p[k * 2 + 1]!) * settle;
      }
      return out;
    }));
  }
  return { frames, impacts };
}
