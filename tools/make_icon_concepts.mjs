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
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { CONCEPTS, dataUri, svg } from "./icon_art.mjs";

const OUT = "captures/icon-concepts";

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
