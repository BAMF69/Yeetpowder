#!/usr/bin/env node
// ---------------------------------------------------------------------------
// make_icon_concepts.mjs
// Purpose : App icon concepts for review (ASSET_LOG A-0011 is a placeholder until real key art). Each concept uses
//           the real "Y" cut from the title card (assets_src/icons/title_y.png, from title_metal.webp, A-0023), so the
//           lettering and its worn bone texture match the title exactly. Writes one PNG per concept plus a contact sheet
//           that shows each at 512, 96 and 48 px (how a phone home screen actually shows it).
// Usage   : node tools/make_icon_concepts.mjs   -> captures/icon-concepts/*.png (gitignored captures/)
//           The chosen concept then moves into tools/make_icons.mjs, which writes the shipped public/icons/.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const OUT = "captures/icon-concepts";
const dataUri = (path, type) => `data:${type};base64,${readFileSync(path).toString("base64")}`;
const Y = dataUri("assets_src/icons/title_y.png", "image/png");
const BONE = dataUri("assets_src/icons/bone_texture.png", "image/png");
const METAL = dataUri("public/assets/ui/dark_metal.webp", "image/webp");
// title card colours: the Y's bone face is drawn from the image; pink is the wordmark's fuse spark
const PINK = "#ff2e88", PINK_HOT = "#ff3fa4", PINK_SOFT = "#ff8cc9", NAVY = "#1b2233";

function burst(cx, cy, outer, inner, points, turn = 0) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / points - Math.PI / 2 + turn;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

/**
 * An uneven blast (BAMF69, 2026-12-04: "less symmetrical"): each spike's length, the dip between spikes and the
 * spacing vary from a seeded generator, so a seed always draws the same blast. Returns [outer, inner] point lists.
 */
function rough(cx, cy, outer, inner, points, seed, innerScale = 0.66) {
  let x = seed >>> 0;
  const rnd = () => ((x = (Math.imul(x ^ (x >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 2 ** 32);
  const angles = [], radii = [], dips = [];
  let a = rnd() * Math.PI;
  for (let i = 0; i < points; i++) {
    angles.push(a); a += ((2 * Math.PI) / points) * (0.6 + rnd() * 0.8);
    radii.push(outer * (0.72 + rnd() * 0.42)); dips.push(inner * (0.8 + rnd() * 0.35));
  }
  const scale = (2 * Math.PI) / (a - angles[0]); // close the circle exactly
  const ring = (k) => {
    const pts = [];
    for (let i = 0; i < points; i++) {
      const a0 = angles[0] + (angles[i] - angles[0]) * scale, a1 = angles[0] + ((angles[(i + 1) % points] - angles[0] + (i + 1 === points ? a - angles[0] : 0)) * scale);
      const mid = (a0 + a1) / 2;
      pts.push(`${(cx + radii[i] * k * Math.cos(a0)).toFixed(1)},${(cy + radii[i] * k * Math.sin(a0)).toFixed(1)}`);
      pts.push(`${(cx + dips[i] * k * Math.cos(mid)).toFixed(1)},${(cy + dips[i] * k * Math.sin(mid)).toFixed(1)}`);
    }
    return pts.join(" ");
  };
  return [ring(1), ring(innerScale)];
}

/** The title Y, centred at (cx, cy) with height h, with a dark outline and a drop shadow so it reads when tiny. */
function titleY(cx, cy, h, outline = NAVY) {
  const w = h * (156 / 163);
  return `<defs><filter id="yo" x="-20%" y="-20%" width="140%" height="140%">
      <feMorphology in="SourceAlpha" operator="dilate" radius="${h * 0.035}" result="grow"/>
      <feFlood flood-color="${outline}"/><feComposite in2="grow" operator="in" result="edge"/>
      <feOffset in="edge" dx="${h * 0.03}" dy="${h * 0.04}" result="drop"/>
      <feMerge><feMergeNode in="drop"/><feMergeNode in="edge"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter></defs>
    <image href="${Y}" x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" filter="url(#yo)"/>`;
}

/**
 * An upright Y in the title's style (BAMF69, 2026-12-04: "non italicized, inspired by it"): chunky flat-cut arms, a
 * wide stem, a dark extruded edge like the title's 3D lettering, filled with the title letters' own bone texture
 * (assets_src/icons/bone_texture.png, a mirrored patch of title_metal.webp) plus procedural rust speckles.
 * The path is in a 100 x 100 box; it is scaled to height h around (cx, cy).
 */
const Y_PATH = "M0 0 H32 L50 31 L68 0 H100 L67 54 V100 H33 V54 Z";
function boneY(cx, cy, h, outline = "#0b0b0c", bigRust = false) {
  const k = h / 100, x = cx - 50 * k, y = cy - 50 * k;
  const at = `translate(${x} ${y}) scale(${k})`;
  return `<defs>
      <clipPath id="yclip"><path d="${Y_PATH}" transform="${at}"/></clipPath>
      <pattern id="bone" patternUnits="userSpaceOnUse" width="${34 * k}" height="${34 * k}">
        <image href="${BONE}" width="${34 * k}" height="${34 * k}"/></pattern>
      <filter id="rust" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="${0.55 / k}" numOctaves="2" seed="7"/>
        <feColorMatrix values="0 0 0 0 .32  0 0 0 0 .2  0 0 0 0 .11  0 0 0 -16 6.6"/></filter>
      <filter id="rust2" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="${0.1 / k}" numOctaves="4" seed="21"/>
        <feColorMatrix values="0 0 0 0 .36  0 0 0 0 .19  0 0 0 0 .08  0 0 0 -22 8.9"/></filter>
      <filter id="yo2" x="-20%" y="-20%" width="140%" height="140%">
        <feMorphology in="SourceAlpha" operator="dilate" radius="${h * 0.03}" result="grow"/>
        <feFlood flood-color="${outline}"/><feComposite in2="grow" operator="in" result="edge"/>
        <feOffset in="edge" dx="${h * 0.035}" dy="${h * 0.045}" result="drop"/>
        <feMerge><feMergeNode in="drop"/><feMergeNode in="edge"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <linearGradient id="yshade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient>
    </defs>
    <g filter="url(#yo2)">
      <path d="${Y_PATH}" transform="translate(${x + h * 0.025} ${y + h * 0.03}) scale(${k})" fill="#4a3a2a"/>
      <g clip-path="url(#yclip)">
        <rect x="${x}" y="${y}" width="${h}" height="${h}" fill="url(#bone)"/>
        <rect x="${x}" y="${y}" width="${h}" height="${h}" filter="url(#rust)"/>
        ${bigRust ? `<rect x="${x}" y="${y}" width="${h}" height="${h}" filter="url(#rust2)" opacity=".85"/>` : ""}
        <rect x="${x}" y="${y}" width="${h}" height="${h}" fill="url(#yshade)"/>
      </g>
    </g>`;
}

/**
 * The pink blast imprinted in metal (BAMF69, 2026-12-04, on c2), pseudocode:
 *   metal plate behind (dark_metal.webp)
 *   style "paint": the burst is pink paint on that plate (the metal's scratches show through, soft-light blend so the pink stays hot pink), sunk
 *                  in: a dark inner shadow on the top-left edges, a thin light catch on the bottom-right
 *   style "rim"  : as paint, plus a raised steel rim around the burst (a stroked outline with a steel gradient)
 *   style "plate": as rim, on a round riveted steel badge stamped into the plate
 */
function stampedBurst(style, opts = {}) {
  const [outer, inner] = opts.seed !== undefined ? rough(50, 50, 52, 30, 13, opts.seed)
    : [burst(50, 50, 50, 29, 14, 0.12), burst(50, 50, 33, 23, 14, 0.12)];
  const fillOuter = opts.outerColor ?? PINK, fillInner = opts.innerColor ?? PINK_HOT, blend = opts.blend ?? 0.75;
  const metal = `<image href="${METAL}" x="-40" y="0" width="180" height="100" preserveAspectRatio="xMidYMid slice"/>`;
  const rim = style !== "paint";
  return `<defs>
      <clipPath id="bclip"><polygon points="${outer}"/></clipPath>
      <filter id="sunk" x="-10%" y="-10%" width="120%" height="120%">
        <feFlood flood-color="#000" flood-opacity=".85"/><feComposite in2="SourceAlpha" operator="out" result="outside"/>
        <feGaussianBlur in="outside" stdDeviation="1.2"/><feOffset dx="1" dy="1.3" result="shadow"/>
        <feComposite in="shadow" in2="SourceAlpha" operator="in" result="innerShadow"/>
        <feFlood flood-color="#ffd0e6" flood-opacity=".7"/><feComposite in2="SourceAlpha" operator="out" result="out2"/>
        <feGaussianBlur in="out2" stdDeviation=".5"/><feOffset dx="-.7" dy="-.8" result="catch"/>
        <feComposite in="catch" in2="SourceAlpha" operator="in" result="innerCatch"/>
        <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="innerShadow"/><feMergeNode in="innerCatch"/></feMerge></filter>
      <linearGradient id="steel" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#d9dde2"/><stop offset=".35" stop-color="#6d737b"/><stop offset=".6" stop-color="#b8bec6"/>
        <stop offset="1" stop-color="#3b3f45"/></linearGradient>
      <radialGradient id="vig2"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".55"/></radialGradient>
    </defs>
    ${metal}<rect width="100" height="100" fill="url(#vig2)"/>
    ${style === "plate" ? `<circle cx="50" cy="50" r="47" fill="#2a2c30" stroke="url(#steel)" stroke-width="2.4"/>
      <circle cx="50" cy="50" r="47" fill="none" stroke="#000" stroke-opacity=".6" stroke-width=".6"/>
      ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i * Math.PI) / 4 + Math.PI / 8;
        return `<circle cx="${50 + 44 * Math.cos(a)}" cy="${50 + 44 * Math.sin(a)}" r="1.3" fill="url(#steel)" stroke="#111" stroke-width=".3"/>`; }).join("")}` : ""}
    <g filter="url(#sunk)">
      <polygon points="${outer}" fill="${fillOuter}"/>
      <polygon points="${inner}" fill="${fillInner}"/>
      <g clip-path="url(#bclip)" style="mix-blend-mode:soft-light" opacity="${blend}">${metal}</g>
    </g>
    ${rim ? `<polygon points="${outer}" fill="none" stroke="#0b0b0c" stroke-width="3.2" stroke-linejoin="miter"/>
      <polygon points="${outer}" fill="none" stroke="url(#steel)" stroke-width="1.8" stroke-linejoin="miter"/>` : ""}`;
}

const CONCEPTS = {
  // A: the current icon, with the title's Y in place of the Arial Black one
  "a-classic": `<rect width="100" height="100" fill="${NAVY}"/>
    <polygon points="${burst(50, 52, 46, 27, 12)}" fill="${PINK_HOT}"/>
    <polygon points="${burst(50, 52, 30, 20, 12)}" fill="${PINK_SOFT}"/>
    ${titleY(50, 53, 58)}`,
  // B: the title card itself: dark riveted metal, the Y, and the wordmark's pink fuse spark at its foot
  "b-metal-fuse": `<image href="${METAL}" x="-40" y="0" width="180" height="100" preserveAspectRatio="xMidYMid slice"/>
    <rect width="100" height="100" fill="url(#vig)"/>
    <defs><radialGradient id="vig"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".6"/></radialGradient></defs>
    ${titleY(46, 50, 66, "#0b0b0c")}
    <polygon points="${burst(80, 78, 13, 4, 7, 0.3)}" fill="${PINK}"/>
    <polygon points="${burst(80, 78, 6, 2.5, 7, 0.3)}" fill="${PINK_SOFT}"/>`,
  // C: a big yeetpowder blast on black, the Y punched over it
  "c-blast": `<rect width="100" height="100" fill="#0b0b0c"/>
    <polygon points="${burst(50, 50, 52, 30, 14, 0.12)}" fill="${PINK}"/>
    <polygon points="${burst(50, 50, 34, 24, 14, 0.12)}" fill="${PINK_HOT}"/>
    ${titleY(50, 51, 62, "#0b0b0c")}`,
  // B2 and C2: B and C with the upright, title-inspired Y (BAMF69's picks, 2026-12-04)
  "b2-metal-fuse-upright": `<image href="${METAL}" x="-40" y="0" width="180" height="100" preserveAspectRatio="xMidYMid slice"/>
    <rect width="100" height="100" fill="url(#vig)"/>
    <defs><radialGradient id="vig"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".6"/></radialGradient></defs>
    ${boneY(46, 48, 62)}
    <polygon points="${burst(80, 80, 13, 4, 7, 0.3)}" fill="${PINK}"/>
    <polygon points="${burst(80, 80, 6, 2.5, 7, 0.3)}" fill="${PINK_SOFT}"/>`,
  "c2-blast-upright": `<rect width="100" height="100" fill="#0b0b0c"/>
    <polygon points="${burst(50, 50, 52, 30, 14, 0.12)}" fill="${PINK}"/>
    <polygon points="${burst(50, 50, 34, 24, 14, 0.12)}" fill="${PINK_HOT}"/>
    ${boneY(50, 50, 56)}`,
  // C3-C5: c2 refined (BAMF69, 2026-12-04): larger rust spots, and the blast imprinted in metal three ways
  "c3-blast-paint": `${stampedBurst("paint")}${boneY(50, 50, 56, "#0b0b0c", true)}`,
  // C6/C7: c3, pinker (lighter pinks, less metal darkening) and uneven (seeded spikes); two seeds to choose from
  "c6-blast-paint-rough": `${stampedBurst("paint", { seed: 11, outerColor: PINK_HOT, innerColor: PINK_SOFT, blend: 0.45 })}${boneY(50, 50, 56, "#0b0b0c", true)}`,
  "c7-blast-paint-rough": `${stampedBurst("paint", { seed: 4242, outerColor: PINK_HOT, innerColor: PINK_SOFT, blend: 0.45 })}${boneY(50, 50, 56, "#0b0b0c", true)}`,
  "c4-blast-rim": `${stampedBurst("rim")}${boneY(50, 50, 56, "#0b0b0c", true)}`,
  "c5-blast-plate": `${stampedBurst("plate")}${boneY(50, 50, 52, "#0b0b0c", true)}`,
  // D: hot pink tile, the Y in bone with a heavy black drop: loudest at 48 px
  "d-pink-tile": `<rect width="100" height="100" fill="${PINK}"/>
    <rect width="100" height="100" fill="url(#shade)"/>
    <defs><radialGradient id="shade" cx="35%" cy="30%"><stop offset="0%" stop-color="#fff" stop-opacity=".18"/><stop offset="100%" stop-color="#000" stop-opacity=".35"/></radialGradient></defs>
    ${titleY(50, 51, 70, "#0b0b0c")}`,
};

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">${body}</svg>`;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [name, body] of Object.entries(CONCEPTS)) {
    const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
    await page.setContent(`<html><body style="margin:0">${svg(body)}</body></html>`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/${name}.png` });
    await page.close();
    console.log(`[icons] ${OUT}/${name}.png`);
  }
  // contact sheet: each concept large, then at home-screen sizes with the rounded mask phones apply
  const png = (n) => dataUri(`${OUT}/${n}.png`, "image/png"); // setContent pages cannot read file:// images
  const cells = Object.keys(CONCEPTS).map((n) => `<figure><img class="big" src="${png(n)}"><div class="row">
      <img class="m" src="${png(n)}" style="width:96px"><img class="m" src="${png(n)}" style="width:48px">
      <img class="m circle" src="${png(n)}" style="width:48px"></div><figcaption>${n}</figcaption></figure>`).join("");
  const page = await browser.newPage({ viewport: { width: 1180, height: 560 }, deviceScaleFactor: 2 });
  await page.setContent(`<html><body style="margin:0;background:#2a2d33;font:600 16px system-ui;color:#ddd;display:flex;flex-wrap:wrap;width:1140px;gap:20px;padding:20px">
    <style>figure{margin:0;display:flex;flex-direction:column;gap:10px;align-items:center}.big{width:260px;border-radius:46px}
    .row{display:flex;gap:14px;align-items:center}.m{border-radius:22%}.circle{border-radius:50%}</style>${cells}</body></html>`);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${OUT}/sheet.png`, fullPage: true });
  console.log(`[icons] ${OUT}/sheet.png`);
} finally {
  await browser.close();
}
