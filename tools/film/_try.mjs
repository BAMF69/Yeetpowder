import { createServer } from "vite";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 5242, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--enable-gpu"] });
const page = await browser.newPage();
page.setDefaultTimeout(120000);
await page.goto(`${server.resolvedUrls.local[0]}intro.html`);
await page.evaluate(async () => { window.art = await import("/tools/film/channelart_page.ts"); await window.art.ready(); });
const legs = { LeftUpLeg: [-0.9, 0, 0.3], RightUpLeg: [-0.2, 0, -0.3], LeftLeg: [1.4, 0, 0], RightLeg: [0.9, 0, 0] };
let i = 0;
for (const fling of [0, 0.3]) for (const yaw of [0.35, 0.8, -0.5, -1.0]) { const pitch = -1.45;
  const r = await page.evaluate((s) => window.art.shoot(s), { operator: "navy", untinted: true, size: [400, 400], rot: [-0.15, yaw, 0], pose: { weapon: "shotgun", onGround: false, fling, pitch }, bones: legs, exposure: 1.5 });
  writeFileSync(`captures/channel/try_${i++}_f${fling}_y${yaw}.png`, Buffer.from(r.png.split(",")[1], "base64"));
}
await browser.close(); await server.close();
