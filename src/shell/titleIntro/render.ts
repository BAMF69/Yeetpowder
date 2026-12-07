// ---------------------------------------------------------------------------
// render.ts
// Purpose : Draw one moment of the intro on a canvas the size of its layout: metal plate, blast, ragdoll letters,
//           barrel, gunshot, and at the end the finished card (wide: the untouched title art). draw(t) depends only on t.
// Art     : public/assets/ui/intro/ (tools/art/make_title_intro.py cuts it from title_metal.webp, A-0023)
// ---------------------------------------------------------------------------
import { createFire } from "./fire";
import { WIDE, type Layout } from "./layout";
import { COLS, FPS, ROWS, simulate, type RagdollRun } from "./ragdoll";
import { clamp01, ramp, smooth, STING, T } from "./timeline";

interface Piece { sx: number; sy: number; w: number; h: number; x: number; y: number }

export interface IntroScene {
  run: RagdollRun;
  draw(ctx: CanvasRenderingContext2D, t: number): void;
  /** The same moment in the 1.5 s cut (STING). */
  drawSting(ctx: CanvasRenderingContext2D, t: number): void;
}

const LETTERS = 10;

function image(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = new URL(url, document.baseURI).href;
  return img.decode().then(() => img, () => { throw new Error("title intro: cannot load " + url); });
}

function silhouette(atlas: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = atlas.width;
  c.height = atlas.height;
  const g = c.getContext("2d")!;
  g.drawImage(atlas, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

type Corner = [col: number, row: number];

/** Draw a piece bent over its point grid: each grid triangle is its own affine copy of the art. */
function warp(ctx: CanvasRenderingContext2D, art: CanvasImageSource, piece: Piece, pts: ArrayLike<number>): void {
  const cw = piece.w / (COLS - 1);
  const rh = piece.h / (ROWS - 1);
  const tri = (ids: [Corner, Corner, Corner]) => {
    const [u0, u1, u2] = ids.map(([c]) => c * cw) as [number, number, number];
    const [v0, v1, v2] = ids.map(([, r]) => r * rh) as [number, number, number];
    const [x0, x1, x2] = ids.map(([c, r]) => pts[(r * COLS + c) * 2]!) as [number, number, number];
    const [y0, y1, y2] = ids.map(([c, r]) => pts[(r * COLS + c) * 2 + 1]!) as [number, number, number];
    const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    const a = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / det;
    const c = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / det;
    const b = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / det;
    const d = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / det;
    const mx = (x0 + x1 + x2) / 3;
    const my = (y0 + y1 + y2) / 3;
    ctx.save();
    ctx.beginPath();
    for (const [px, py] of [[x0, y0], [x1, y1], [x2, y2]] as const) {
      const len = Math.hypot(px - mx, py - my) || 1; // grown by a pixel so neighbouring triangles leave no seam
      ctx.lineTo(px + ((px - mx) / len) * 1.1, py + ((py - my) / len) * 1.1);
    }
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, x0 - a * u0 - c * v0, y0 - b * u0 - d * v0);
    ctx.drawImage(art, piece.sx, piece.sy, piece.w, piece.h, 0, 0, piece.w, piece.h);
    ctx.restore();
  };
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      tri([[c, r], [c + 1, r], [c, r + 1]]);
      tri([[c + 1, r], [c + 1, r + 1], [c, r + 1]]);
    }
  }
}

/** Camera: [x offset, y offset, zoom] for the two bangs. */
function shake(t: number): [number, number, number] {
  const hit = (at: number, power: number, decay: number) => (t < at ? 0 : power * Math.exp(-(t - at) * decay));
  const settle = 1 - ramp(t, T.finalFade[0] - 0.3, T.finalFade[0]);
  const amp = (hit(T.boom, 38, 5) + hit(T.shot, 20, 10)) * settle;
  return [Math.sin(t * 91) * amp, Math.cos(t * 77) * amp, 1 + 0.012 * settle + amp / 900];
}

/** Before the blast: a pink spark swelling in the dark. */
function charge(ctx: CanvasRenderingContext2D, u: number, burst: Layout["burst"]): void {
  const r = 8 + u * u * 150 + Math.sin(u * 60) * 6 * u;
  const g = ctx.createRadialGradient(burst.x, burst.y, 0, burst.x, burst.y, r);
  g.addColorStop(0, `rgba(255,255,255,${0.4 + 0.6 * u})`);
  g.addColorStop(0.25, `rgba(255,90,180,${0.3 + 0.6 * u})`);
  g.addColorStop(1, "rgba(255,0,130,0)");
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = g;
  ctx.fillRect(burst.x - r, burst.y - r, r * 2, r * 2);
  ctx.restore();
}

/** Pink light thrown on the metal by the fire. */
function glow(ctx: CanvasRenderingContext2D, t: number, stage: Layout): void {
  const age = t - T.boom;
  const power = age < 0 ? 0 : clamp01(1 - age / 2.1) * 0.75;
  if (power <= 0) return;
  const g = ctx.createRadialGradient(stage.burst.x, stage.burst.y, 40, stage.burst.x, stage.burst.y, 1000);
  g.addColorStop(0, `rgba(255,40,150,${power})`);
  g.addColorStop(1, "rgba(255,40,150,0)");
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, stage.w, stage.h);
  ctx.restore();
}

/** The metal plate is landscape: turned a quarter it fits the tall frame without blowing it up. */
function turned(plate: HTMLImageElement, stage: Layout): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = stage.w;
  c.height = stage.h;
  const g = c.getContext("2d")!;
  g.translate(stage.w, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(plate, 0, 0, stage.h, stage.w);
  return c;
}

export async function loadScene(stage: Layout = WIDE): Promise<IntroScene> {
  const [metal, atlas, art, meta] = await Promise.all([
    image("assets/ui/intro/plate.webp"),
    image("assets/ui/intro/atlas.webp"),
    image("assets/ui/title_metal.webp"),
    fetch(new URL("assets/ui/intro/atlas.json", document.baseURI)).then((r) => r.json() as Promise<Record<string, Piece>>),
  ]);
  const piece = (name: string): Piece => {
    const p = meta[name];
    if (!p) throw new Error("title intro: atlas.json has no " + name);
    return p;
  };
  const moved = (p: Piece, by: { x: number; y: number }): Piece => ({ ...p, x: p.x + by.x, y: p.y + by.y });
  const letters = Array.from({ length: LETTERS }, (_, i) => moved(piece("letter" + i), stage.shift(i)));
  const barrel = moved(piece("barrel"), stage.shift(LETTERS - 1));
  const flash = moved(piece("flash"), stage.shift(LETTERS - 1));
  const run = simulate(letters, stage);
  const fire = createFire(stage);
  const mouth = stage.mouth;
  const tall = stage.h > stage.w;
  const plate = tall ? turned(metal, stage) : metal;
  const shadow = silhouette(atlas);

  const blit = (ctx: CanvasRenderingContext2D, art: CanvasImageSource, p: Piece, x: number, y: number) =>
    ctx.drawImage(art, p.sx, p.sy, p.w, p.h, x, y, p.w, p.h);

  function drawLetters(ctx: CanvasRenderingContext2D, t: number): void {
    if (t < T.boom + 0.07) return; // still inside the fireball
    const frame = run.frames[Math.min(run.frames.length - 1, Math.round(t * FPS))]!;
    const kick = t < T.shot ? 0 : Math.exp(-(t - T.shot) * 13) * Math.sin(Math.min(1, (t - T.shot) * 30) * 1.57);
    letters.forEach((p, i) => {
      const dx = -kick * 26 * ((i + 1) / LETTERS); // the shot shoves the word back, hardest at the R
      ctx.save();
      ctx.translate(dx, 13);
      ctx.globalAlpha = 0.55;
      if (t >= T.settle[1]) blit(ctx, shadow, p, p.x, p.y);
      else warp(ctx, shadow, p, frame[i]!);
      ctx.translate(0, -13);
      ctx.globalAlpha = 1;
      if (t >= T.settle[1]) blit(ctx, atlas, p, p.x, p.y);
      else warp(ctx, atlas, p, frame[i]!);
      ctx.restore();
    });
  }

  /** The barrel shoots out from behind the R with an overshoot, then recoils on the shot. */
  function drawBarrel(ctx: CanvasRenderingContext2D, t: number, out = T.barrel): void {
    const u = ramp(t, out, out + 0.24);
    if (u <= 0) return;
    const back = 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);
    const recoil = t < T.shot ? 0 : Math.exp(-(t - T.shot) * 12) * 30;
    blit(ctx, atlas, barrel, barrel.x - (1 - back) * 62 - recoil, barrel.y);
  }

  /** The card's own pink flash: slams in huge on the shot and shrinks to its drawn size. */
  function drawFlashArt(ctx: CanvasRenderingContext2D, t: number): void {
    const age = t - T.shot;
    if (age < 0) return;
    const size = 1 + 2.6 * Math.exp(-age * 11);
    ctx.drawImage(atlas, flash.sx, flash.sy, flash.w, flash.h,
      mouth.x - (mouth.x - flash.x) * size, mouth.y - (mouth.y - flash.y) * size, flash.w * size, flash.h * size);
  }

  /** Blank canvas, then the metal plate under the camera shake of moment t. */
  function backdrop(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0e0c0a";
    ctx.fillRect(0, 0, stage.w, stage.h);
    const [sx, sy, z] = shake(t);
    ctx.setTransform(z, 0, 0, z, (stage.w / 2) * (1 - z) + sx, (stage.h / 2) * (1 - z) + sy);
    ctx.drawImage(plate, 0, 0, stage.w, stage.h);
  }

    /** The finished card. Wide has the original art; tall is put together from the same pieces. */
  function finished(): CanvasImageSource {
    if (!tall) return art;
    const c = document.createElement("canvas");
    c.width = stage.w;
    c.height = stage.h;
    const g = c.getContext("2d")!;
    g.drawImage(plate, 0, 0);
    g.globalAlpha = 0.55;
    for (const p of letters) blit(g, shadow, p, p.x, p.y + 13);
    g.globalAlpha = 1;
    blit(g, atlas, barrel, barrel.x, barrel.y);
    for (const p of letters) blit(g, atlas, p, p.x, p.y);
    blit(g, atlas, flash, flash.x, flash.y);
    return c;
  }
  const card = finished();

  /** Cross-fade to the finished card. */
  function fadeToCard(ctx: CanvasRenderingContext2D, t: number): void {
    const done = smooth(ramp(t, ...T.finalFade));
    if (done <= 0) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = done;
    ctx.drawImage(card, 0, 0, stage.w, stage.h);
    ctx.globalAlpha = 1;
  }

  function draw(ctx: CanvasRenderingContext2D, time: number): void {
    const t = Math.max(0, Math.min(T.end, time));
    backdrop(ctx, t);
    if (t < T.boom) charge(ctx, t / T.boom, stage.burst);
    glow(ctx, t, stage);
    fire.draw(ctx, t, true);
    drawBarrel(ctx, t);
    drawLetters(ctx, t);
    fire.draw(ctx, t, false);
    fire.embers(ctx, t);
    drawFlashArt(ctx, t);
    fire.muzzle(ctx, t, mouth.x, mouth.y);

    const boom = t - T.boom;
    if (boom >= 0 && boom < 0.2) { // the blast's single flash
      ctx.globalAlpha = 0.85 * (1 - boom / 0.2);
      ctx.fillStyle = "#ffd9ef";
      ctx.fillRect(-60, -60, stage.w + 120, stage.h + 120);
      ctx.globalAlpha = 1;
    }
    fadeToCard(ctx, t);
  }

  /** Borrows the long intro's gunshot: s is the sting's time moved so both shots line up. */
  function drawSting(ctx: CanvasRenderingContext2D, time: number): void {
    const s = Math.max(0, Math.min(STING.end, time)) + T.shot - STING.shot;
    backdrop(ctx, s);
    drawBarrel(ctx, s, T.shot - (STING.shot - STING.barrel));
    drawLetters(ctx, Math.max(s, T.settle[1])); // standing from the first frame
    drawFlashArt(ctx, s);
    fire.muzzle(ctx, s, mouth.x, mouth.y);
    fadeToCard(ctx, s);
  }

  return { run, draw, drawSting };
}
