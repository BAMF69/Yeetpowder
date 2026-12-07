// ---------------------------------------------------------------------------
// hd_child_order.mjs
// Purpose : After tools/hd_rig_transfer.py, put every node's children back in the donor's order. Blender's glTF
//           export reorders them, and operativeSkin.ts aims a bone with no torso successor at its FIRST child: a
//           Head whose first child became `headfront` (points forward) instead of HeadTop_End (up) pitches 90°.
// Usage   : node tools/hd_child_order.mjs <donor.glb> <hd.glb>     (rewrites hd.glb in place)
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-06
// ---------------------------------------------------------------------------
import fs from "node:fs";
const read = (f) => { const b = fs.readFileSync(f); const n = b.readUInt32LE(12); return { b, n, j: JSON.parse(b.subarray(20, 20 + n)) }; };
const [donorPath, hdPath] = process.argv.slice(2);
const d = read(donorPath).j, h = read(hdPath);
const order = new Map();
for (const n of d.nodes) if (n.children) order.set(n.name, n.children.map((i) => d.nodes[i].name));
let moved = 0;
for (const n of h.j.nodes) {
  const want = order.get(n.name);
  if (!n.children || !want) continue;
  const before = n.children.join();
  n.children.sort((a, b) => (want.indexOf(h.j.nodes[a].name) + 1 || 999) - (want.indexOf(h.j.nodes[b].name) + 1 || 999));
  if (n.children.join() !== before) moved++;
}
let json = Buffer.from(JSON.stringify(h.j));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const rest = h.b.subarray(20 + h.n);
const head = Buffer.alloc(20);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + json.length + rest.length, 8);
head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
fs.writeFileSync(hdPath, Buffer.concat([head, json, rest]));
console.log(`${hdPath}: reordered children on ${moved} node(s)`);
