// ---------------------------------------------------------------------------
// stamp.ts
// Purpose : The web address shot into the screen under the title: it slams in on the muzzle flash, cracks the glass
//           around it and throws shards. Drawn over a finished frame; depends only on the seconds since the shot.
// Notes   : Drawn without the camera shake: the cracks are in the viewer's screen, not in the scene.
//           Lettering is the menus' stencil (Saira Stencil One, OFL) in their pink.
// ---------------------------------------------------------------------------
import type { Layout } from "./layout";
import { ramp, rng } from "./timeline";

export const SITE = "YEETPOWDER.COM";
/** Seconds from the shot until the address hits the screen. */
export const SLAM = 0.09;

const font = (size: number) => `${size}px "Saira Stencil One"`;
const PINK = "#ff2e88";
const RAYS = 17;
const SHARDS = 70;

type Point = [x: number, y: number];
interface Crack { points: Point[]; width: number }
interface Shard { x: number; y: number; vx: number; vy: number; size: number; spin: number; life: number; colour: string }

/** A point on the oval round the lettering, pushed `out` pixels beyond it. */
function around(at: Layout["site"], angle: number, rx: number, ry: number, out: number): Point {
  return [at.x + Math.cos(angle) * (rx + out), at.y + Math.sin(angle) * (ry + out)];
}

/** Jagged rays from under the letters, each with a fork, joined here and there like a spider web. */
function cracks(at: Layout["site"], rx: number, ry: number, rand: () => number): Crack[] {
  const lines: Crack[] = [];
  const mids: Point[] = [];
  for (let i = 0; i < RAYS; i++) {
    const angle = ((i + rand() * 0.7) / RAYS) * Math.PI * 2;
    const reach = (40 + rand() * rand() * 170) * (Math.sin(angle) < 0 ? 0.35 : 1); // short upward: spare the title
    const points: Point[] = [around(at, angle, rx * 0.55, ry * 0.4, 0)];
    for (let s = 1; s <= 4; s++) {
      const bend = angle + (rand() - 0.5) * 0.16;
      points.push(around(at, bend, rx * (0.55 + 0.45 * s / 4), ry * (0.4 + 0.6 * s / 4), reach * (s / 4)));
    }
    lines.push({ points, width: 5 + rand() * 4 });
    mids.push(points[3]!);
    const [fx, fy] = points[3]!;
    const turn = angle + (rand() < 0.5 ? -0.7 : 0.7);
    const length = 20 + rand() * 60;
    lines.push({ points: [[fx, fy], [fx + Math.cos(turn) * length, fy + Math.sin(turn) * length]], width: 2.4 });
  }
  for (let i = 0; i < RAYS; i++) {
    if (rand() < 0.45) continue;
    lines.push({ points: [mids[i]!, mids[(i + 1) % RAYS]!], width: 2.2 });
  }
  return lines;
}

function shards(at: Layout["site"], rx: number, ry: number, rand: () => number): Shard[] {
  return Array.from({ length: SHARDS }, () => {
    const angle = rand() * Math.PI * 2;
    const [x, y] = around(at, angle, rx * 0.9, ry * 0.8, 0);
    const speed = 150 + rand() * 700;
    return {
      x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 120,
      size: 3 + rand() * rand() * 15, spin: (rand() - 0.5) * 30, life: 0.25 + rand() * 0.6,
      colour: rand() < 0.5 ? PINK : rand() < 0.5 ? "#ffd3e6" : "#f2e4c8",
    };
  });
}

/** Cracked glass: a dark split with a bright edge beside it, growing outward as `grown` goes 0 to 1. */
function drawCracks(ctx: CanvasRenderingContext2D, lines: readonly Crack[], grown: number): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "miter";
  const trace = ({ points, width }: Crack, dx: number, thin: number) => {
    const upto = grown * (points.length - 1);
    for (let i = 0; i < Math.ceil(upto); i++) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[i + 1]!;
      const part = Math.min(1, upto - i);
      ctx.beginPath();
      ctx.moveTo(ax + dx, ay + dx);
      ctx.lineTo(ax + (bx - ax) * part + dx, ay + (by - ay) * part + dx);
      ctx.lineWidth = width * thin * (1 - 0.75 * (i / points.length));
      ctx.stroke();
    }
  };
  for (const line of lines) {
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    trace(line, 0, 1);
    ctx.strokeStyle = "rgba(255,214,234,0.7)";
    trace(line, 1.8, 0.35);
  }
}

function drawShards(ctx: CanvasRenderingContext2D, all: readonly Shard[], age: number): void {
  for (const s of all) {
    if (age >= s.life) continue;
    const drag = (1 - Math.exp(-age * 4)) / 4;
    ctx.save();
    ctx.translate(s.x + s.vx * drag, s.y + s.vy * drag + 700 * age * age);
    ctx.rotate(s.spin * age);
    ctx.globalAlpha = 1 - age / s.life;
    ctx.fillStyle = s.colour;
    ctx.beginPath();
    ctx.moveTo(s.size, 0);
    ctx.lineTo(-s.size * 0.6, s.size * 0.45);
    ctx.lineTo(-s.size * 0.4, -s.size * 0.5);
    ctx.fill();
    ctx.restore();
  }
}

/** The address, `scale` times its resting size (it arrives huge, from the viewer's side). */
function drawName(ctx: CanvasRenderingContext2D, at: Layout["site"], scale: number, alpha: number): void {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;
  ctx.font = font(at.size);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 12;
  ctx.strokeStyle = "#0b0908";
  ctx.strokeText(SITE, 0, 0);
  ctx.fillStyle = "#4a0622";
  ctx.fillText(SITE, 5, 5);
  ctx.shadowColor = PINK;
  ctx.shadowBlur = 22;
  ctx.fillStyle = PINK;
  ctx.fillText(SITE, 0, 0);
  ctx.restore();
}

/** Loads the font and lays out the damage. Returns draw(ctx, seconds since the shot). */
export async function createStamp(at: Layout["site"]): Promise<(ctx: CanvasRenderingContext2D, sinceShot: number) => void> {
  const face = new FontFace("Saira Stencil One", `url(${new URL("../fonts/SairaStencilOne-Regular.ttf", import.meta.url).href})`);
  document.fonts.add(await face.load());
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = font(at.size);
  const rx = measure.measureText(SITE).width / 2;
  const ry = at.size * 0.52;
  const lines = cracks(at, rx, ry, rng(41));
  const debris = shards(at, rx, ry, rng(57));

  return (ctx, sinceShot) => {
    if (sinceShot < 0) return;
    const hit = sinceShot - SLAM;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (hit < 0) {
      const away = 1 - sinceShot / SLAM;
      drawName(ctx, at, 1 + 2.4 * away * away, 1 - away * 0.7);
    } else {
      drawCracks(ctx, lines, ramp(hit, 0, 0.07));
      const flare = Math.exp(-hit * 14);
      const g = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, rx * 1.2);
      g.addColorStop(0, `rgba(255,170,215,${0.7 * flare})`);
      g.addColorStop(1, "rgba(255,46,136,0)");
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = g;
      ctx.fillRect(at.x - rx * 1.2, at.y - rx * 1.2, rx * 2.4, rx * 2.4);
      ctx.globalCompositeOperation = "source-over";
      drawName(ctx, at, 1 - 0.09 * Math.exp(-hit * 16) * Math.cos(hit * 34), 1);
      drawShards(ctx, debris, hit);
    }
    ctx.restore();
  };
}
