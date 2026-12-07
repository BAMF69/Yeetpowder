// scan grenade throw pitches headless: where it bounces and when/where it blows
import { createServer } from "vite";
const s = await createServer({ server: { hmr: false, watch: null, middlewareMode: true }, logLevel: "error" });
const { levelById } = await s.ssrLoadModule("/src/core/yeet/levels.ts");
const { YeetSim, NO_INPUT } = await s.ssrLoadModule("/src/core/yeet/sim.ts");
const { TUNING } = await s.ssrLoadModule("/src/core/yeet/tuning.ts");
for (const aiming of [false, true]) for (const pitch of [-0.05, 0.03, 0.1, 0.18, 0.28, 0.4]) {
  const lv = levelById("coliseum");
  const sim = new YeetSim(TUNING, lv, 1);
  const p = sim.players[0];
  p.pos = { x: 0, y: 0, z: 15 }; p.yaw = 0; p.pitch = pitch; p.weapon = "grenade"; p.owned.push("grenade");
  for (const k of sim.pickups) k.taken = true;
  let out = "";
  for (let i = 0; i < 360; i++) {
    const ev = sim.step({ ...NO_INPUT, aiming, firePressed: i === 1, fireHeld: i >= 1 && i < 6 });
    for (const e of ev) if (e.type === "bounce" || e.type === "blast") out += `${e.type}@${(i / 120).toFixed(2)}s z=${e.at.z.toFixed(1)} y=${e.at.y.toFixed(1)}  `;
  }
  console.log(aiming ? "aimed" : "hip", pitch, out);
}
await s.close();
