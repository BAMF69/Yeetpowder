#!/usr/bin/env node
// ---------------------------------------------------------------------------
// fix_skin_bridges.mjs
// Purpose : Removes "bridge" triangles from a rigged operator model: triangles joining a forearm or hand to the hips
//           or legs (each vertex judged by the bone that carries most of it). Meshy generated some operators with
//           their hands resting on their thighs, fusing the surfaces; when the arm lifts to aim, those triangles
//           stretch into long spikes down to the floor (Shadow Vanguard: 49, Field Survivor 4000: 13, 2026-11-29).
//           The arm and leg surfaces under them are whole, so dropping the bridges leaves no visible hole.
// Usage   : node tools/fix_skin_bridges.mjs <model.glb> [...]          # fixes in place, prints the count
//           node tools/fix_skin_bridges.mjs --check <model.glb> [...]  # exit 1 if any model still has bridges
// Notes   : Only the index list changes (shortened in place; the buffer keeps its size), so vertices, UVs, weights,
//           textures and the skeleton are untouched and a second run finds nothing. tools/prepare_operators.py
//           runs it on every operator after slim_glb.mjs. Standard library only.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync } from "node:fs";

const SIZE = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
const COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function parse(path) {
  const b = readFileSync(path);
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString("utf8"));
  const binOff = 20 + jsonLen + 8;
  return { b, json, binOff };
}

function view(glb, i) {
  const a = glb.json.accessors[i], bv = glb.json.bufferViews[a.bufferView];
  const comp = COMP[a.type], size = SIZE[a.componentType];
  return { a, comp, size, stride: bv.byteStride || comp * size, off: glb.binOff + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0) };
}

function readValue(glb, v, k, q) {
  const p = v.off + k * v.stride + q * v.size;
  switch (v.a.componentType) {
    case 5121: return glb.b.readUInt8(p);
    case 5123: return glb.b.readUInt16LE(p);
    case 5125: return glb.b.readUInt32LE(p);
    default: return glb.b.readFloatLE(p);
  }
}

/** Removes the bridges from every skinned primitive of one model; returns how many triangles went. */
export function fixBridges(glb) {
  const names = glb.json.skins?.[0]?.joints.map((i) => glb.json.nodes[i].name.replace(/^mixamorig:?/i, "")) ?? [];
  let removed = 0;
  for (const mesh of glb.json.meshes ?? []) for (const prim of mesh.primitives) {
    if (prim.attributes.WEIGHTS_0 === undefined || prim.indices === undefined) continue;
    const W = view(glb, prim.attributes.WEIGHTS_0), J = view(glb, prim.attributes.JOINTS_0), I = view(glb, prim.indices);
    const group = new Array(W.a.count);
    for (let k = 0; k < W.a.count; k++) {
      let best = 0, bw = -1;
      for (let q = 0; q < 4; q++) { const w = readValue(glb, W, k, q); if (w > bw) { bw = w; best = readValue(glb, J, k, q); } }
      const n = names[best] ?? "";
      group[k] = /ForeArm|Hand/i.test(n) ? "arm" : /UpLeg|Leg|Foot|Toe|Hips/i.test(n) ? "low" : "body";
    }
    const keep = [];
    for (let t = 0; t < I.a.count; t += 3) {
      const tri = [0, 1, 2].map((q) => readValue(glb, I, t + q, 0));
      const g = new Set(tri.map((v) => group[v]));
      if (g.has("arm") && g.has("low")) { removed++; continue; }
      keep.push(...tri);
    }
    if (keep.length === I.a.count) continue;
    keep.forEach((v, k) => {
      const p = I.off + k * I.size;
      if (I.size === 1) glb.b.writeUInt8(v, p); else if (I.size === 2) glb.b.writeUInt16LE(v, p); else glb.b.writeUInt32LE(v, p);
    });
    I.a.count = keep.length;
  }
  return removed;
}

/** The model's bytes with its JSON rewritten (same length chunk if it fits, else a rebuilt GLB). */
function write(path, glb) {
  const oldLen = glb.b.readUInt32LE(12);
  let json = Buffer.from(JSON.stringify(glb.json), "utf8");
  const pad = (4 - (json.length % 4)) % 4;
  json = Buffer.concat([json, Buffer.alloc(pad, 0x20)]);
  const bin = glb.b.subarray(20 + oldLen);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(20 + json.length + bin.length, 8);
  header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  writeFileSync(path, Buffer.concat([header, json, bin]));
}

const args = process.argv.slice(2);
const check = args.includes("--check");
let left = 0;
for (const path of args.filter((a) => a !== "--check")) {
  const glb = parse(path);
  const n = fixBridges(glb);
  if (check) { if (n) { console.log(`[FAIL] ${path}: ${n} arm-to-hip bridge triangles`); left += n; } continue; }
  if (n) write(path, glb);
  console.log(`${path}: ${n ? `removed ${n} arm-to-hip bridge triangles` : "no bridges"}`);
}
process.exit(check && left ? 1 : 0);

// ---------------------------------------------------------------------------
// End of fix_skin_bridges.mjs
// ---------------------------------------------------------------------------
