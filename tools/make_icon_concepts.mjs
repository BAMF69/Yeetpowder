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
function boneY(cx, cy, h, outline = "#0b0b0c") {
  const k = h / 100, x = cx - 50 * k, y = cy - 50 * k;
  const at = `translate(${x} ${y}) scale(${k})`;
  return `<defs>
      <clipPath id="yclip"><path d="${Y_PATH}" transform="${at}"/></clipPath>
      <pattern id="bone" patternUnits="userSpaceOnUse" width="${34 * k}" height="${34 * k}">
        <image href="${BONE}" width="${34 * k}" height="${34 * k}"/></pattern>
      <filter id="rust" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="${0.55 / k}" numOctaves="2" seed="7"/>
        <feColorMatrix values="0 0 0 0 .32  0 0 0 0 .2  0 0 0 0 .11  0 0 0 -16 6.6"/></filter>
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
        <rect x="${x}" y="${y}" width="${h}" height="${h}" fill="url(#yshade)"/>
      </g>
    </g>`;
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
