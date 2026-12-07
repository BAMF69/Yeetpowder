import { createServer } from "vite";
const s = await createServer({ server: { hmr: false, watch: null, middlewareMode: true }, logLevel: "error" });
const { levelById } = await s.ssrLoadModule("/src/core/yeet/levels.ts");
const lv = levelById(process.argv[2] ?? "industrial");
const solid = lv.arena.boxes.filter((b) => b.max.y > 0.1 && b.min.y < 1.7);
for (let z = -19; z <= 19; z += 1) {
  let row = "";
  for (let x = -32; x < 33; x += 1) row += solid.some((b) => x + 0.5 > b.min.x - 0.4 && x + 0.5 < b.max.x + 0.4 && z > b.min.z - 0.4 && z < b.max.z + 0.4) ? "#" : ".";
  console.log(String(z).padStart(3), row);
}
await s.close();
