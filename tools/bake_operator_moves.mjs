#!/usr/bin/env node
// ---------------------------------------------------------------------------
// bake_operator_moves.mjs
// Purpose : Copies the operator clips the game plays (data/operator_moves.json: the leg clips and the get-ups) out of
//           the local exports in Yeetpowder/animations into small files the game ships, one per source (sources:
//           the Meshy export -> operator-moves.glb, the Mixamo clips from tools/blender/mixamo_to_glb.py ->
//           operator-moves-mixamo.glb, gitignored: never commit it) in public/assets/models/meshy/. No mesh, no textures: the source's skeleton
//           (kept as a skin with no mesh, so GLTFLoader still makes Bones; Mixamo's keeps its finger bones) and
//           the clips that source gives.
// Usage   : node tools/bake_operator_moves.mjs            # write the file
//           node tools/bake_operator_moves.mjs --check    # exit 1 if the file is missing or stale (skips, exit 0,
//                                                           for a source export not on this computer)
// Notes   : Get-ups are trimmed to their start..end (one key either side kept, times unchanged, so the game samples
//           them at the same clip times as the lab). Scale channels and every translation but the hips' are dropped:
//           they never move in these exports (their bones' rest values stand in). Standard library only.
//           Source folder: YEET_LAB_ANIMATIONS, else ../animations next to the project (as the lab).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MOVES = JSON.parse(readFileSync(join(ROOT, "data", "operator_moves.json"), "utf8"));
const SRC_DIR = resolve(process.env.YEET_LAB_ANIMATIONS ?? join(ROOT, "..", "animations"));
const OUT_DIR = join(ROOT, "public", "assets", "models", "meshy");
const srcOf = (x) => x.src ?? "meshy";
const COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function readGlb(path) {
  const b = readFileSync(path);
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString("utf8"));
  const binStart = 20 + jsonLen + 8;
  const binLen = b.readUInt32LE(20 + jsonLen);
  return { json, bin: b.subarray(binStart, binStart + binLen) };
}

function readAccessor(glb, i) {
  const a = glb.json.accessors[i];
  const bv = glb.json.bufferViews[a.bufferView];
  if (a.componentType !== 5126) throw new Error(`accessor ${i}: only float data is supported`);
  const comp = COMP[a.type];
  const off = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const stride = bv.byteStride ?? comp * 4;
  const out = new Float32Array(a.count * comp);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < comp; c++) out[k * comp + c] = glb.bin.readFloatLE(off + k * stride + c * 4);
  return { data: out, comp, type: a.type };
}

/** Which clips of source `src` to keep and the time range of each ([0, Infinity] = whole). */
function wanted(src) {
  const ranges = new Map();
  for (const l of Object.values(MOVES.locomotion)) if (srcOf(l) === src) ranges.set(l.clip, [0, Infinity]);
  for (const g of MOVES.getUps) {
    if (srcOf(g) !== src) continue;
    const r = ranges.get(g.clip);
    ranges.set(g.clip, r ? [Math.min(r[0], g.start), Math.max(r[1], g.end)] : [g.start, g.end]);
  }
  return ranges;
}

function bake(name) {
  const srcPath = join(SRC_DIR, MOVES.sources[name].file);
  if (!existsSync(srcPath)) return null;
  const src = readGlb(srcPath);
  const J = src.json;
  const skin = J.skins[0];
  const hips = J.nodes.findIndex((n) => /hips$/i.test(n.name));
  // the skeleton: the scene root (the Armature) and everything under it, minus meshes
  const keep = [];
  const walk = (i) => { keep.push(i); for (const c of J.nodes[i].children ?? []) walk(c); };
  for (const r of J.scenes[J.scene ?? 0].nodes) walk(r);
  const nodeMap = new Map();
  const nodes = [];
  for (const i of keep) {
    const n = J.nodes[i];
    if (n.mesh !== undefined && !(skin.joints.includes(i))) continue; // the body mesh node
    nodeMap.set(i, nodes.length);
    const { mesh: _m, skin: _s, ...rest } = n;
    nodes.push(rest);
  }
  for (const n of nodes) if (n.children) {
    n.children = n.children.filter((c) => nodeMap.has(c)).map((c) => nodeMap.get(c));
    if (!n.children.length) delete n.children;
  }

  const chunks = [];
  let byteLength = 0;
  const bufferViews = [], accessors = [];
  const addAccessor = (data, type, minmax) => {
    const buf = Buffer.alloc(data.length * 4);
    data.forEach((v, k) => buf.writeFloatLE(v, k * 4));
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: buf.length });
    chunks.push(buf); byteLength += buf.length;
    const comp = COMP[type];
    const acc = { bufferView: bufferViews.length - 1, componentType: 5126, count: data.length / comp, type };
    if (minmax) { acc.min = [data[0]]; acc.max = [data[data.length - 1]]; }
    accessors.push(acc);
    return accessors.length - 1;
  };

  const ranges = wanted(name);
  const animations = [];
  for (const [clipName, [from, to]] of ranges) {
    const a = J.animations.find((x) => x.name === clipName);
    if (!a) throw new Error(`clip ${clipName} is not in ${MOVES.sources[name].file}`);
    const channels = [], samplers = [];
    for (const ch of a.channels) {
      const path = ch.target.path;
      if (!nodeMap.has(ch.target.node)) continue;
      if (path === "scale" || (path === "translation" && ch.target.node !== hips)) continue;
      const s = a.samplers[ch.sampler];
      const t = readAccessor(src, s.input).data;
      const v = readAccessor(src, s.output);
      // keys inside the range, plus one either side
      let lo = 0, hi = t.length - 1;
      while (lo < t.length - 1 && t[lo + 1] <= from) lo++;
      while (hi > 0 && t[hi - 1] >= to) hi--;
      const times = t.slice(lo, hi + 1);
      const values = v.data.slice(lo * v.comp, (hi + 1) * v.comp);
      samplers.push({ input: addAccessor(times, "SCALAR", true), output: addAccessor(values, v.type), interpolation: s.interpolation ?? "LINEAR" });
      channels.push({ sampler: samplers.length - 1, target: { node: nodeMap.get(ch.target.node), path } });
    }
    animations.push({ name: clipName, channels, samplers });
  }

  const json = {
    asset: { version: "2.0", generator: "Yeetpowder tools/bake_operator_moves.mjs", copyright: `Clips from ${MOVES.sources[name].file} (docs/ASSET_LOG.md)` },
    scene: 0,
    scenes: [{ name: "operator-moves", nodes: J.scenes[J.scene ?? 0].nodes.map((r) => nodeMap.get(r)) }],
    nodes,
    skins: [{ joints: skin.joints.map((j) => nodeMap.get(j)) }],
    animations,
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
  };
  return writeGlb(json, Buffer.concat(chunks));
}

function writeGlb(json, bin) {
  const pad = (buf, fill) => (buf.length % 4 ? Buffer.concat([buf, Buffer.alloc(4 - (buf.length % 4), fill)]) : buf);
  const j = pad(Buffer.from(JSON.stringify(json), "utf8"), 0x20);
  const b = pad(bin, 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(j.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, j, bh, b]);
}

let failed = false;
for (const name of Object.keys(MOVES.sources)) {
  if (!wanted(name).size) continue;
  const out = bake(name);
  const OUT = join(OUT_DIR, MOVES.sources[name].out);
  const rel = OUT.slice(ROOT.length + 1).replace(/\\/g, "/");
  if (!out) { console.log(`[SKIP] ${MOVES.sources[name].file} is not in ${SRC_DIR}: ${rel} not baked or checked here`); continue; }
  if (process.argv.includes("--check")) {
    const same = existsSync(OUT) && readFileSync(OUT).equals(out);
    console.log(same ? `[ OK ] ${rel} matches data/operator_moves.json` : `[FAIL] ${rel} is stale: run node tools/bake_operator_moves.mjs`);
    failed ||= !same;
    continue;
  }
  writeFileSync(OUT, out);
  console.log(`wrote ${rel} (${(out.length / 1024).toFixed(0)} KB, ${wanted(name).size} clips)`);
}
process.exit(failed ? 1 : 0);

// ---------------------------------------------------------------------------
// End of bake_operator_moves.mjs
// ---------------------------------------------------------------------------
