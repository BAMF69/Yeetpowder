// ---------------------------------------------------------------------------
// test_scenic_additions_browser.mjs
// Purpose : Browser playtest for the 2026-12-06 scenic additions: every level loads its scenery with no fallbacks,
//           missing files or console errors, and gets a ground-level and a high-launch capture toward the new
//           landmarks and the horizon (captures/progress/scenic-*.png), plus close-ups of lockers, tank and gulls.
// Usage   : node tools/test_scenic_additions_browser.mjs [--maps coliseum,duel]
// Notes   : Software WebGL in headless Chromium: proves loading and placement, never frame rate. Fixture changes
//           (player position, facing, dummies parked) only set up repeatable viewpoints.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
// [name, eye position, look-at point]
const VIEWS = {
  coliseum: [["ground", [-20, 0, 20], [36, 12, -36]], ["high", [0, 40, 30], [0, 0, -112]], ["brazier", [30, 6, -30], [36, 13, -36]]],
  sandbox: [["ground", [0, 0, 10], [-15, 1, 20]], ["high", [0, 6, 0], [12, 0, 20]], ["lockers", [-15.5, 0, 16], [-15.5, 1, 20]]],
  fight: [["ground", [0, 0, 15], [17, 1, 25]], ["high", [0, 8, 0], [-25, 0, 12]]],
  duel: [["ground", [0, 0, 0], [15, 1, -12]], ["high", [0, 7, 0], [-15, 0, 12]]],
  industrial: [["cyclone", [-18, 0, 11.5], [-22.5, 1.5, 11.5]], ["samovar", [-9, 0, 5.3], [-13.4, 1.4, 5.3]], ["ground", [6, 0, 10], [68, 10, 4]], ["high", [25, 40, 0], [58, 0, -52]], ["tank", [8, 0, -6.5], [8, 0.5, -10]]],
  "industrial-party": [["mixers", [-34, 0, -21], [-41, 1.4, -21]], ["ground", [58, 0, 0], [102, 10, -6]], ["high", [50, 45, 0], [92, 0, -72]]],
  junkyard: [["ground", [20, 0, 20], [56, 5, 48]], ["high", [0, 40, 0], [-58, 0, -44]]],
  "junkyard-party": [["ground", [40, 0, 30], [92, 5, 38]], ["high", [0, 45, 40], [12, 0, 98]]],
  island: [["boat", [16, 0, 16], [30, 0, 30]], ["ground", [-8, 0, -8], [-100, 15, -74]], ["high", [0, 35, 0], [-100, 10, -74]], ["gulls", [10, 0, -8], [40, 17, -22]]],
  "island-party": [["ground", [-20, 0, -12], [-128, 15, -96]], ["high", [0, 40, 0], [58, 15, -30]]],
};
const MAPS = (arg("--maps") ?? Object.keys(VIEWS).join(",")).split(",");
await mkdir("captures/progress", { recursive: true });
const server = await createServer({ logLevel: "silent", server: { host: "127.0.0.1", port: 4192, hmr: false, open: false } });
await server.listen();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(240000);
let errors = [], failed = [], logs = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { logs.push(m.text()); if (m.type() === "error") errors.push(m.text()); });
page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
await page.addInitScript(() => localStorage.setItem("scenic-qa/settings.json", JSON.stringify({ version: 1, display: { frame_cap: 30 }, telemetry: { consent: "no" } })));
const base = server.resolvedUrls.local[0];
const world = (source) => page.evaluate(async (source) => { const { game } = await import("/src/main.ts"); return new Function("w", "game", source)(game.world, game); }, source);
async function until(read, label, ms = 240000) { const end = Date.now() + ms; while (Date.now() < end) { if (await read()) return; await page.waitForTimeout(100); } throw new Error(`Timeout: ${label}\n${logs.slice(-10).join("\n")}`); }
const report = [];
try {
  for (const map of MAPS) {
    errors = []; failed = []; logs = [];
    await page.goto(`${base}?data-dir=scenic-qa&play&level=${map}`, { waitUntil: "domcontentloaded", timeout: 240000 });
    await until(() => page.evaluate(async () => { const { game } = await import("/src/main.ts"); const { shell } = await import("/src/shell/app.ts"); return !!(game.loaded && game.world && shell.top?.gameplay); }), `gameplay ${map}`);
    await world("w.sim.dummies?.forEach(d=>{d.down=1e9;d.pos.y=-500}); return true");
    const ready = logs.find((l) => l.includes("SCENERY_READY"));
    assert(ready, `${map}: no SCENERY_READY`);
    assert.match(ready, /fallbacks=0/, `${map}: scenery fell back to boxes: ${ready}`);
    for (const [name, eye, at] of VIEWS[map]) {
      const yaw = Math.atan2(-(at[0] - eye[0]), -(at[2] - eye[2]));
      const pitch = Math.atan2(at[1] - eye[1] - 1.6, Math.hypot(at[0] - eye[0], at[2] - eye[2]));
      // held in place for the capture: high views hang at their height instead of falling
      await world(`const p=w.sim.player;w.__hold={x:${eye[0]},y:${eye[1]},z:${eye[2]}};p.pos={...w.__hold};p.vel={x:0,y:0,z:0};p.yaw=${yaw};p.pitch=${pitch};return true`);
      for (let i = 0; i < 6; i++) { await page.waitForTimeout(150); await world(`const p=w.sim.player;p.pos={...w.__hold};p.vel={x:0,y:0,z:0};p.yaw=${yaw};p.pitch=${pitch};return true`); }
      await page.screenshot({ path: `captures/progress/scenic-${map}-${name}.png` });
    }
    assert.deepEqual(errors, [], `${map}: console errors`);
    assert.deepEqual(failed, [], `${map}: failed requests`);
    report.push(`${map}: ${ready.replace(/.*SCENERY_READY/, "SCENERY_READY")}`);
    console.log(report.at(-1));
  }
  console.log("SCENIC_ADDITIONS_OK");
} finally {
  await browser.close();
  await server.close();
}
