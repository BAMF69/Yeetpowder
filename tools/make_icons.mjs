#!/usr/bin/env node
// ---------------------------------------------------------------------------
// make_icons.mjs
// Purpose : The installed app's icons (manifest.webmanifest, apple-touch-icon). The art is concept c7 from
//           tools/icon_art.mjs (BAMF69's pick, 2026-12-04): an upright Y in the title card's style and bone texture
//           over an uneven hot-pink blast sunk into dark metal. Rendered to PNG by the Playwright Chromium that smoke
//           already uses. Android only offers "Install app" (fullscreen) with 192 and 512 px icons; without them it
//           made a shortcut that opened in a browser tab (BAMF69, 2026-11-24).
// Usage   : node tools/make_icons.mjs        (writes public/icons/*.png; ASSET_LOG A-0011)
//           node tools/make_icon_concepts.mjs  (the review sheet of every concept, captures/icon-concepts/)
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { CONCEPTS, maskable, SHIPPED, svg } from "./icon_art.mjs";

const OUT = "public/icons";
const SIZES = [
  { file: "icon-192.png", px: 192, mask: false },
  { file: "icon-512.png", px: 512, mask: false },
  { file: "icon-maskable-512.png", px: 512, mask: true }, // Android crops maskable icons: keep the art inside
  { file: "apple-touch-icon.png", px: 180, mask: false },
];

const art = CONCEPTS[SHIPPED];
if (!art) throw new Error(`icon_art.mjs has no concept "${SHIPPED}"`);

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const { file, px, mask } of SIZES) {
    const page = await browser.newPage({ viewport: { width: px, height: px } });
    await page.setContent(`<html><body style="margin:0">${mask ? maskable(art) : svg(art)}</body></html>`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/${file}` });
    await page.close();
    console.log(`[icons] ${OUT}/${file} (${px} px, ${SHIPPED}${mask ? ", maskable" : ""})`);
  }
} finally {
  await browser.close();
}

// ---------------------------------------------------------------------------
// end of make_icons.mjs
// ---------------------------------------------------------------------------
