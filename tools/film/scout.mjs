// Stage scout: ranks spawn+yaw pairs by how much open view the drawn scene leaves, and saves a still of the best few.
// Usage: node tools/film/scout.mjs   (writes captures/film/scout/*.jpg)
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { createServer } from "vite";

const server = await createServer({ root: process.cwd(), server: { port: 5233, strictPort: false, hmr: false }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--enable-gpu"] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.goto(`http://localhost:${server.config.server.port}/?play&film&nomusic&level=island-party&bot=easy`);
await page.waitForFunction(() => window.__film?.ready === true, null, { timeout: 120000 });
await page.waitForTimeout(5000);
const best = await page.evaluate(() => {
  const f = window.__film;
  f.manual = true;
  f.world.quiet();
  f.step(1 / 60);
  const out = [];
  const floors = f.sim.arena.boxes.filter((b) => b.kind === "floor");
  const onLand = (x, z) => floors.some((b) => Math.abs(b.max.y) < 0.6 && x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
  for (let x = -24; x <= 24; x += 3) for (let z = -24; z <= 24; z += 3) {
    if (!onLand(x, z)) continue;
    for (let i = 0; i < 16; i++) {
      const yaw = (i / 16) * Math.PI * 2;
      // flat all along the lane, run-up included: no collider standing anywhere near it
      const solid = (px, pz) => f.sim.arena.boxes.some((b) => b.max.y > 0.05 && b.min.y < 2 && px >= b.min.x - 1.2 && px <= b.max.x + 1.2 && pz >= b.min.z - 1.2 && pz <= b.max.z + 1.2);
      let flat = true;
      for (let r = -6; r <= 14; r += 0.5) { const px = x - Math.sin(yaw) * r, pz = z - Math.cos(yaw) * r; if (!onLand(px, pz) || solid(px, pz)) flat = false; }
      if (!flat) continue;
      if (![4, 8, 12, 14].every((r) => onLand(x - Math.sin(yaw) * r, z - Math.cos(yaw) * r))) continue;
      let score = 0;
      for (const off of [-0.7, -0.5, -0.3, -0.15, 0, 0.15, 0.3, 0.5, 0.7]) for (const h of [0.5, 1.5, 3]) {
        const y = yaw + off;
        const d = f.world.ray({ x, y: 1.5, z }, { x: x - Math.sin(y) * 18, y: h, z: z - Math.cos(y) * 18 });
        score += d < 0 ? 18 : d;
      }
      // room around the player for an orbiting camera
      for (let j = 0; j < 8; j++) {
        const y = (j / 8) * Math.PI * 2;
        const d = f.world.ray({ x, y: 1.4, z }, { x: x + Math.sin(y) * 7, y: 2.4, z: z + Math.cos(y) * 7 });
        score += d < 0 ? 28 : d * 4;
      }
      out.push({ x, z, yaw, score: Math.round(score) });
    }
  }
  out.sort((a, b) => b.score - a.score);
  const pick = [];
  for (const c of out) if (pick.every((p) => Math.hypot(p.x - c.x, p.z - c.z) > 8) && pick.length < 4) pick.push(c);
  return pick;
});
mkdirSync("captures/film/scout", { recursive: true });
for (const [i, c] of best.entries()) {
  await page.evaluate((c) => { const p = window.__film.sim.player; p.pos = { x: c.x, y: 0, z: c.z }; p.yaw = c.yaw; p.pitch = 0; p.vel = { x: 0, y: 0, z: 0 }; for (let k = 0; k < 5; k++) window.__film.step(1 / 60); }, c);
  await page.screenshot({ path: `captures/film/scout/${i}.jpg`, type: "jpeg", quality: 90 });
  console.log(i, JSON.stringify(c));
}
await browser.close();
await server.close();
