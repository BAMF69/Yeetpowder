import { readFileSync } from "node:fs";

const file = process.argv[2] ?? "weapon-kos.jsonl";
const totals = new Map();
let text;
try {
  text = readFileSync(file, "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  console.log(`No weapon KOs recorded in ${file} yet.`);
  process.exit(0);
}
if (file.endsWith(".json")) {
  for (const [weapon, count] of Object.entries(JSON.parse(text))) totals.set(weapon, count);
} else {
  for (const line of text.split(/\r?\n/).filter(Boolean)) {
    const { weapon, attacker } = JSON.parse(line);
    const count = totals.get(weapon) ?? { player: 0, bot: 0 };
    if (attacker === "player" || attacker === "bot") count[attacker]++;
    totals.set(weapon, count);
  }
}
console.table(Array.from(totals, ([weapon, { player, bot }]) => ({ weapon, player, bot, total: player + bot }))
  .sort((a, b) => b.player - a.player || b.total - a.total || a.weapon.localeCompare(b.weapon)));
