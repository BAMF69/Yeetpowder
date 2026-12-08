// ---------------------------------------------------------------------------
// channelart.mjs
// Purpose : Renders the channel art's layers (operator cutouts, the Boomstick, pink fire) into
//           captures/channel/layers/; tools/film/channelart.py lays out the banners and profile pictures from them.
// Usage   : node tools/film/channelart.mjs [name ...]   (no names: every layer)
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";

const OUT = "captures/channel/layers";
mkdirSync(OUT, { recursive: true });

/** A figure flung through the air: arms thrown up and out, legs kicking apart. */
const FLUNG = { LeftArm: [0.4, 0, 1.9], RightArm: [0.3, 0, -1.3], LeftForeArm: [0, 0, 0.5], RightForeArm: [0, 0, -0.8], LeftUpLeg: [-0.5, 0, 0.35], RightUpLeg: [0.45, 0, -0.35], LeftLeg: [0.8, 0, 0], RightLeg: [0.5, 0, 0] };
const AIR = { onGround: false };
const full = (operator, rot, exposure = 1.35) => ({ operator, size: [1200, 1200], rot, pose: AIR, bones: FLUNG, exposure });
const head = (operator, rot, span, exposure = 1.2) => ({ operator, size: [1200, 1200], rot, pose: AIR, frame: "head", fov: 24, span, exposure });

const SHOTS = {
  head_alien: head("alien-t-pose", [0.05, 0.28, -0.2], [0.74, 0.13]),
  head_widow: head("tactical-shadow-4000", [0.05, 0.28, -0.16], [0.42, 0.05]),
  head_vanguard: head("navy", [0.05, 0.28, -0.16], [0.42, 0.06], 2.1),
  head_vanguard_natural: { ...head("navy", [0.05, 0.28, -0.16], [0.42, 0.06], 1.25), untinted: true },
  fly_vanguard_natural: { ...full("navy", [0.15, -0.5, -1.0], 1.5), untinted: true },
  silly_flail: {
    operator: "navy", untinted: true, silly: { look: [-0.06, 0.1, 0], big: 1.85 }, size: [1600, 1600], rot: [0, 0.1, 0], pose: AIR,
    bones: { LeftArm: [0.5, 0, 2.2], RightArm: [0.5, 0, -2.2], LeftForeArm: [0, 0, 0.7], RightForeArm: [0, 0, -0.7] },
    frame: "head", span: [0.95, 0.12], fov: 28, exposure: 1.35,
  },
  silly_launch: {
    operator: "navy", untinted: true, silly: { look: [0, -0.15, -0.3], big: 2.3 }, size: [1600, 1600], rot: [-0.15, -0.95, 0],
    pose: { weapon: "shotgun", onGround: false, fling: 0, pitch: -1.45 },
    bones: { LeftUpLeg: [-0.9, 0, 0.3], RightUpLeg: [-0.2, 0, -0.3], LeftLeg: [1.4, 0, 0], RightLeg: [0.9, 0, 0] }, exposure: 1.5,
  },
  fly_viking: full("samurai-titan", [0.1, 0.4, 0.75]),
  fly_widow: full("tactical-shadow-4000", [0.1, -0.35, -0.55]),
  fly_robot: full("t-pose-robot", [0.1, 0.5, 0.45]),
  fly_samurai: full("samurai-warrior", [0.1, -0.4, -0.8]),
  fly_ninja: full("ninja", [0.1, 0.3, 1.05], 2.2),
  fly_alien: full("alien-t-pose", [0.1, -0.2, 0.2]),
  boomstick_side: { size: [2000, 1100], rot: [0, -Math.PI / 2 + 0.28, 0.06], fov: 22, exposure: 1.9 },
};
const FLAMES = { boom_early: ["boom", 0.14], boom_mid: ["boom", 0.34], boom_late: ["boom", 0.62], shot: ["shot", 0.06] };

const want = process.argv.slice(2);
const picked = (name) => !want.length || want.includes(name);
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 5241, strictPort: false, open: false, hmr: false, watch: null } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--enable-gpu", "--mute-audio"] });
const errors = [];
const save = (name, url) => writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.split(",")[1], "base64"));
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(120000);
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}intro.html`);
  await page.evaluate(async () => { window.art = await import("/tools/film/channelart_page.ts"); await window.art.ready(); });
  const info = existsSync(`${OUT}/muzzle.json`) ? JSON.parse(readFileSync(`${OUT}/muzzle.json`, "utf8")) : {};
  for (const [name, shot] of Object.entries(SHOTS)) {
    if (!picked(name)) continue;
    const { png, muzzle } = await page.evaluate((s) => window.art.shoot(s), shot);
    save(name, png);
    if (muzzle) info[name] = muzzle;
    console.log(name);
  }
  writeFileSync(`${OUT}/muzzle.json`, JSON.stringify(info));
  for (const [name, [kind, t]] of Object.entries(FLAMES)) {
    if (!picked(name)) continue;
    save(name, await page.evaluate(([k, at]) => window.art.flame(k, at), [kind, t]));
    console.log(name);
  }
} finally {
  await browser.close();
  await server.close();
  if (errors.length) console.log("ERRORS\n" + errors.join("\n"));
}
