// ---------------------------------------------------------------------------
// fire.ts
// Purpose : The huge pink blast: rolling fireball puffs, a ground wave of flame, embers, shockwave and the
//           gunshot's burst. Every particle's position is a formula of its age (no per-frame state), so any
//           frame draws the same way, in the game and in the video export.
// ---------------------------------------------------------------------------
import type { Layout } from "./layout";
import { clamp01, rng, T } from "./timeline";

interface Puff {
  born: number; life: number; x: number; y: number; vx: number; vy: number; drag: number; rise: number;
  r0: number; r1: number; spin: number; roll: number; phase: number; art: number; heat: number;
}
interface Ember { born: number; life: number; vx: number; vy: number; size: number }

/** Flame colour stages from white-hot to smoke: [core, edge]. */
type Rgb = [number, number, number];
const STAGES: [Rgb, Rgb][] = [
  [[255, 255, 255], [255, 110, 200]], [[255, 190, 232], [255, 20, 140]], [[255, 55, 165], [150, 0, 95]],
  [[190, 15, 125], [38, 0, 40]], [[84, 62, 80], [18, 13, 20]],
];
const VARIANTS = 4;
const SPRITE = 160;

export interface Fire {
  /** Smoke and flame behind the letters (back = true) or the sparse tongues in front of them. */
  draw(ctx: CanvasRenderingContext2D, t: number, back: boolean): void;
  embers(ctx: CanvasRenderingContext2D, t: number): void;
  muzzle(ctx: CanvasRenderingContext2D, t: number, x: number, y: number): void;
}

/** Smooth value noise, 0..1, on a seeded lattice. */
function noise(seed: number): (x: number, y: number) => number {
  const rand = rng(seed);
  const grid = Float32Array.from({ length: 64 * 64 }, rand);
  const at = (x: number, y: number) => grid[(y & 63) * 64 + (x & 63)]!;
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * u;
    const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * u;
    return top + (bottom - top) * v;
  };
}

/** A billow of flame: swirled fractal noise inside a ragged ball, one picture for each colour stage. */
function flameArt(seed: number): HTMLCanvasElement[] {
  const n = noise(seed);
  const fbm = (x: number, y: number) => n(x, y) * 0.5 + n(x * 2.1 + 9, y * 2.1) * 0.27 + n(x * 4.3, y * 4.3 + 5) * 0.15 + n(x * 8.7, y * 8.7) * 0.08;
  const shape = new Float32Array(SPRITE * SPRITE);
  const heat = new Float32Array(SPRITE * SPRITE);
  for (let y = 0; y < SPRITE; y++) {
    for (let x = 0; x < SPRITE; x++) {
      const nx = (x / SPRITE) * 2 - 1, ny = (y / SPRITE) * 2 - 1;
      const wx = nx + (fbm(nx * 2.4 + 3, ny * 2.4) - 0.5) * 0.9; // warp the space so the edges curl
      const wy = ny + (fbm(nx * 2.4, ny * 2.4 + 7) - 0.5) * 0.9;
      const detail = fbm(wx * 4 + 11, wy * 4 + 2);
      const body = clamp01((1 - Math.hypot(wx, wy) * 1.25 + (detail - 0.5) * 1.5) * 2.2);
      shape[y * SPRITE + x] = body * clamp01((1 - Math.hypot(nx, ny)) * 5); // never touch the square's edge
      heat[y * SPRITE + x] = clamp01((detail - 0.42) * 3.6 + body * 0.2);
    }
  }
  return STAGES.map(([core, edge]) => {
    const c = document.createElement("canvas");
    c.width = c.height = SPRITE;
    const g = c.getContext("2d")!;
    const img = g.createImageData(SPRITE, SPRITE);
    for (let i = 0; i < shape.length; i++) {
      const h = heat[i]!;
      for (let k = 0; k < 3; k++) img.data[i * 4 + k] = edge[k]! + (core[k]! - edge[k]!) * h;
      img.data[i * 4 + 3] = shape[i]! * 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  });
}

function makePuffs(stage: Layout): Puff[] {
  const rand = rng(41);
  const out: Puff[] = [];
  const add = (p: Partial<Puff>) => out.push({
    born: T.boom, life: 1, x: stage.burst.x, y: stage.burst.y, vx: 0, vy: 0, drag: 4, rise: 90, r0: 60, r1: 200,
    spin: (rand() - 0.5) * 5, roll: 14 + rand() * 40, phase: rand() * 7, art: Math.floor(rand() * VARIANTS), heat: 0, ...p,
  });
  for (let i = 0; i < 115; i++) { // the fireball
    const a = rand() * Math.PI * 2;
    const v = 250 + Math.pow(rand(), 0.7) * 2900;
    add({ born: T.boom + rand() * 0.16, life: 0.5 + rand() * 0.85, vx: Math.cos(a) * v * stage.spread.x, vy: Math.sin(a) * v * stage.spread.y,
      drag: 3.6 + rand() * 1.8, rise: 60 + rand() * 230, r0: 60 + rand() * 75, r1: 130 + rand() * 170, heat: Math.pow(rand(), 1.6) * 0.5 });
  }
  for (let i = 0; i < 70; i++) { // flame rolling along the floor
    const side = i % 2 ? 1 : -1;
    const v = 500 + rand() * 2500;
    add({ born: T.boom + 0.05 + rand() * 0.2, life: 0.65 + rand() * 0.8, y: stage.floor - 112 + rand() * 150, vx: side * v, vy: rand() * 60,
      drag: 2.6, rise: 40 + rand() * 130, r0: 40, r1: 120 + rand() * 120, spin: side * (3 + rand() * 4), roll: 30 + rand() * 50, heat: 0.08 });
  }
  return out;
}

export function createFire(stage: Layout): Fire {
  const variants = Array.from({ length: VARIANTS }, (_, v) => flameArt(100 + v));
  const art = STAGES.map((_, stage) => variants.map((v) => v[stage]!));
  const puffs = makePuffs(stage);
  const rand = rng(97);
  const embers: Ember[] = Array.from({ length: 190 }, () => {
    const a = rand() * Math.PI * 2;
    const v = 300 + rand() * 2100;
    return { born: T.boom + rand() * 0.2, life: 0.6 + rand() * 1.9, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - 300, size: 2 + rand() * 5 };
  });

  function sprite(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, r: number, dir: number,
    stretch: number, rot: number, alpha: number): void {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.translate(x, y);
    ctx.rotate(dir);
    ctx.scale(stretch, 1);
    ctx.rotate(rot - dir);
    ctx.drawImage(img, -r, -r, r * 2, r * 2);
    ctx.restore();
  }

  // flame is soft, so it is painted at half size and scaled up: a quarter of the pixels to fill
  const half = document.createElement("canvas");
  half.width = Math.ceil(stage.w / 2);
  half.height = Math.ceil(stage.h / 2);
  const buffer = half.getContext("2d")!;

  function draw(ctx: CanvasRenderingContext2D, t: number, back: boolean): void {
    if (t > T.boom && t < T.getUp + 0.6) {
      buffer.setTransform(1, 0, 0, 1, 0, 0);
      buffer.clearRect(0, 0, half.width, half.height);
      buffer.setTransform(0.5, 0, 0, 0.5, 0, 0);
      billows(buffer, t, back);
      ctx.drawImage(half, 0, 0, half.width * 2, half.height * 2);
    }
    if (!back) shockwave(ctx, t);
  }

  function billows(ctx: CanvasRenderingContext2D, t: number, back: boolean): void {
    ctx.save();
    puffs.forEach((p, i) => {
      if ((i % 6 === 0) === back) return;
      const age = t - p.born;
      if (age < 0 || age > p.life) return;
      const u = age / p.life;
      const go = (1 - Math.exp(-p.drag * age)) / p.drag;
      const turn = p.phase + age * p.spin * 1.7;
      const x = p.x + p.vx * go + Math.cos(turn) * p.roll * u * 2;
      const y = p.y + p.vy * go - p.rise * age * age + Math.sin(turn) * p.roll * u * 2;
      const r = p.r0 + (p.r1 - p.r0) * Math.sqrt(u);
      const s = Math.min(STAGES.length - 1, (u * 0.9 + p.heat) * (STAGES.length - 1) + Math.min(age, 0.3));
      const lo = Math.floor(s);
      const alpha = (back ? 1 : 0.55) * (u > 0.55 ? 1 - (u - 0.55) / 0.45 : 1);
      ctx.globalCompositeOperation = lo === 0 ? "lighter" : "source-over";
      const speed = Math.hypot(p.vx, p.vy) * Math.exp(-p.drag * age);
      const stretch = 1 + Math.min(1.1, speed / 1300); // fast flame is drawn out along its path
      const dir = stretch > 1.08 ? Math.atan2(p.vy, p.vx) : 0;
      const rot = p.phase + age * p.spin;
      sprite(ctx, art[lo]![p.art]!, x, y, r, dir, stretch, rot, alpha * (lo === 0 ? 0.65 : 0.95));
      if (lo < STAGES.length - 1) sprite(ctx, art[lo + 1]![p.art]!, x, y, r, dir, stretch, rot, alpha * (s - lo) * 0.9);
    });
    ctx.restore();
  }

  function shockwave(ctx: CanvasRenderingContext2D, t: number): void {
    const u = (t - T.boom) / 0.42;
    if (u <= 0 || u >= 1) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = `rgba(255,200,235,${(1 - u) * 0.85})`;
    ctx.lineWidth = 46 * (1 - u) + 3;
    ctx.beginPath();
    ctx.ellipse(stage.burst.x, stage.burst.y, 80 + u * 1150, 55 + u * 720, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawEmbers(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const e of embers) {
      const age = t - e.born;
      if (age < 0 || age > e.life) continue;
      const at = (a: number): [number, number] => {
        const go = (1 - Math.exp(-2.4 * a)) / 2.4;
        return [stage.burst.x + e.vx * go, stage.burst.y + e.vy * go + 330 * a * a];
      };
      const [x, y] = at(age);
      const [px, py] = at(Math.max(0, age - 0.035));
      ctx.strokeStyle = `rgba(255,${90 + Math.round(150 * (1 - age / e.life))},215,${1 - age / e.life})`;
      ctx.lineWidth = e.size;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The gunshot at (x, y): a spiked pink star, a forward jet and smoke curling off. */
  function muzzle(ctx: CanvasRenderingContext2D, t: number, x: number, y: number): void {
    const age = t - T.shot;
    if (age < 0) return;
    ctx.save();
    const smoke = rng(5);
    for (let i = 0; i < 14; i++) {
      const a = (smoke() - 0.5) * 1.5;
      const v = 80 + smoke() * 320;
      const r = 20 + age * 120 + smoke() * 20;
      const go = (1 - Math.exp(-3 * age)) / 3;
      const alpha = clamp01(age / 0.08) * (1 - clamp01(age / 0.7)) * 0.55;
      if (alpha <= 0) continue;
      ctx.globalAlpha = alpha;
      ctx.drawImage(art[4]![i % VARIANTS]!, x + Math.cos(a) * v * go - r, y + Math.sin(a) * v * go - 60 * age * age - r, r * 2, r * 2);
    }
    const u = age / 0.24;
    if (u < 1) {
      ctx.globalCompositeOperation = "lighter";
      const fade = 1 - u * u;
      ctx.globalAlpha = fade;
      ctx.drawImage(art[1]![0]!, x - 200, y - 200, 400, 400);
      ctx.drawImage(art[0]![1]!, x - 90, y - 90, 180, 180);
      const spike = rng(11);
      const grow = 0.55 + 0.45 * Math.sqrt(u);
      for (const [color, size] of [["#ff1f8f", 1], ["#ff7cc4", 0.66], ["#ffffff", 0.36]] as const) {
        ctx.fillStyle = color;
        ctx.beginPath();
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * Math.PI * 2;
          const forward = Math.pow(Math.max(0, Math.cos(a)), 6);
          const len = (i % 2 ? 26 + spike() * 18 : 80 + spike() * 90 + forward * 330) * size * grow;
          const px = x + Math.cos(a) * len;
          const py = y + Math.sin(a) * len * 0.8;
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = fade * 0.16; // one soft pink wash over the card (SOP-20: a single flash)
      ctx.fillStyle = "#ff2f98";
      ctx.fillRect(0, 0, stage.w, stage.h);
    }
    ctx.restore();
  }

  return { draw, embers: drawEmbers, muzzle };
}
