#!/usr/bin/env node
// ---------------------------------------------------------------------------
// cel_texture.mjs
// Purpose : Repaints a photo-real operator texture as flat cel paint, to sit beside the other operators: a few flat
//           colours per material, three hard tones, dark ink lines, and no normal or metal/roughness maps.
// Usage   : node tools/art/cel_texture.mjs <realistic.glb> <out.glb> [--preview out.jpg]
//           The input must still have its normal map (a repainted model is refused: painting twice muddies it).
// Notes   : Palette and material rules are written for the Viking (samurai-titan, A-0048). Each texel's 3D position
//           and normal are rasterised from the mesh, so rules can say "skin is only above the thighs" and shadow
//           shapes follow the body, not the UV islands. Runs in Playwright's Chromium, like slim_glb.mjs.
//           Meshes, skin, nodes and UVs are untouched; only the material and its images change.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-07
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const previewAt = args.indexOf("--preview");
const preview = previewAt >= 0 ? args.splice(previewAt, 2)[1] : null;
const [input, output] = args;
if (!input || !output) {
  console.error("usage: node tools/art/cel_texture.mjs <realistic.glb> <out.glb> [--preview out.jpg]");
  process.exit(2);
}

// ---- read the GLB ----------------------------------------------------------------
const glb = readFileSync(input);
const jsonLen = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
const bin = glb.subarray(28 + jsonLen);
const material = json.materials[0];
if (!material.normalTexture) throw new Error(`${input} has no normal map: already repainted?`);
const viewData = json.bufferViews.map((v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));

const READ = { 5121: "readUInt8", 5123: "readUInt16LE", 5125: "readUInt32LE", 5126: "readFloatLE" };
const WIDTH = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
const COMPS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function accessor(i) {
  const a = json.accessors[i];
  const data = viewData[a.bufferView];
  const n = COMPS[a.type], w = WIDTH[a.componentType];
  const stride = json.bufferViews[a.bufferView].byteStride ?? n * w;
  const out = new Array(a.count * n);
  for (let e = 0; e < a.count; e++)
    for (let c = 0; c < n; c++) out[e * n + c] = data[READ[a.componentType]]((a.byteOffset ?? 0) + e * stride + c * w);
  return out;
}
const mesh = json.meshes.flatMap((m) => m.primitives).map((p) => ({
  pos: accessor(p.attributes.POSITION), normal: accessor(p.attributes.NORMAL),
  uv: accessor(p.attributes.TEXCOORD_0), index: accessor(p.indices),
}));
const baseTexture = material.pbrMetallicRoughness.baseColorTexture.index;
const baseImage = json.images[json.textures[baseTexture].source];

// ---- the Viking's head, in (side, height) fractions of body height, read off a front projection ----
const FACE = {
  beard: [[-0.044, 0.902], [-0.051, 0.86], [-0.051, 0.84], [-0.044, 0.81], [-0.03, 0.798], [-0.012, 0.79], [0.014, 0.795],
    [0.027, 0.81], [0.039, 0.84], [0.038, 0.87], [0.029, 0.902], [0.012, 0.906], [-0.008, 0.903], [-0.027, 0.906]],
  eyes: [[-0.0222, 0.9288], [0.0102, 0.9286]],
  brows: [[[-0.0335, 0.9372], [-0.0135, 0.9343]], [[0.0012, 0.9343], [0.0212, 0.9372]]],
  mouth: [[-0.0185, 0.8925], [0.0055, 0.8925]],
};

// ---- paint -------------------------------------------------------------------------
function paint({ src, mesh, FACE }) {
  const SIZE = 1024;
  // shade, base, light per material
  const PALETTE = {
    skin: [[140, 82, 64], [190, 128, 96], [216, 158, 120]],
    hair: [[88, 66, 50], [138, 108, 80], [180, 150, 114]],
    cloth: [[27, 26, 32], [45, 44, 54], [64, 63, 77]],
    red: [[88, 28, 34], [140, 46, 46], [178, 72, 58]],
    leather: [[60, 35, 22], [104, 64, 38], [142, 94, 56]],
    lace: [[130, 104, 76], [190, 164, 122], [222, 200, 158]],
    metal: [[74, 80, 92], [122, 130, 146], [172, 180, 194]],
    pink: [[196, 40, 112], [255, 76, 160], [255, 140, 196]],
  };
  const NAMES = Object.keys(PALETTE);
  const ID = Object.fromEntries(NAMES.map((n, i) => [n, i]));
  const TATTOO = [52, 66, 88];
  const INK = [30, 20, 24];

  return (async () => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(image, 0, 0, SIZE, SIZE);
    const pixels = g.getImageData(0, 0, SIZE, SIZE).data;
    const N = SIZE * SIZE;

    // ---- where each texel sits on the body -------------------------------------
    const covered = new Uint8Array(N), height = new Float32Array(N), facing = new Float32Array(N), front = new Float32Array(N), side = new Float32Array(N);
    let low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const part of mesh) for (let i = 0; i < part.pos.length; i++) {
      low[i % 3] = Math.min(low[i % 3], part.pos[i]);
      high[i % 3] = Math.max(high[i % 3], part.pos[i]);
    }
    const spans = [0, 1, 2].map((a) => high[a] - low[a]);
    const up = spans[1] >= spans[2] ? 1 : 2;
    const fwd = up === 1 ? 2 : 1, fwdSign = up === 1 ? 1 : -1;
    const key = [0.35, 0.75, 0.56]; // right, up, front (and from behind: backs are seen as much as chests)
    for (const part of mesh) {
      for (let t = 0; t < part.index.length; t += 3) {
        const v = [part.index[t], part.index[t + 1], part.index[t + 2]];
        const p = v.map((i) => [part.uv[i * 2] * SIZE, part.uv[i * 2 + 1] * SIZE]);
        const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
        if (!area) continue;
        const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0]))), x1 = Math.min(SIZE - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0])));
        const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1]))), y1 = Math.min(SIZE - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5;
          const w0 = ((p[1][0] - px) * (p[2][1] - py) - (p[2][0] - px) * (p[1][1] - py)) / area;
          const w1 = ((p[2][0] - px) * (p[0][1] - py) - (p[0][0] - px) * (p[2][1] - py)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
          const at = (arr, a) => w0 * arr[v[0] * 3 + a] + w1 * arr[v[1] * 3 + a] + w2 * arr[v[2] * 3 + a];
          const i = y * SIZE + x;
          const nx = at(part.normal, 0), nu = at(part.normal, up), nf = at(part.normal, fwd) * fwdSign;
          const len = Math.hypot(nx, nu, nf) || 1;
          covered[i] = 1;
          height[i] = (at(part.pos, up) - low[up]) / spans[up];
          facing[i] = (nx * key[0] + nu * key[1] + Math.abs(nf) * key[2]) / len;
          front[i] = nf / len;
          side[i] = (at(part.pos, 0) - (low[0] + high[0]) / 2) / spans[up];
        }
      }
    }

    // ---- smooth away pores and grain, keeping edges (bilateral) ------------------
    function bilateral(source, radius, sigmaColour) {
      const out = new Float32Array(source.length);
      const colourK = -1 / (2 * sigmaColour * sigmaColour), spaceK = -1 / (2 * (radius / 2) ** 2);
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        const i = y * SIZE + x;
        if (!covered[i]) continue;
        let r = 0, gg = 0, b = 0, sum = 0;
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= SIZE || yy >= SIZE) continue;
          const j = yy * SIZE + xx;
          if (!covered[j]) continue;
          const d = (source[j * 3] - source[i * 3]) ** 2 + (source[j * 3 + 1] - source[i * 3 + 1]) ** 2 + (source[j * 3 + 2] - source[i * 3 + 2]) ** 2;
          const w = Math.exp(d * colourK + (dx * dx + dy * dy) * spaceK);
          r += source[j * 3] * w; gg += source[j * 3 + 1] * w; b += source[j * 3 + 2] * w; sum += w;
        }
        out[i * 3] = r / sum; out[i * 3 + 1] = gg / sum; out[i * 3 + 2] = b / sum;
      }
      return out;
    }
    const raw = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) raw[i * 3 + c] = pixels[i * 4 + c];
    const smooth = bilateral(bilateral(raw, 4, 30), 4, 22);
    const luma = (a, i) => 0.299 * a[i * 3] + 0.587 * a[i * 3 + 1] + 0.114 * a[i * 3 + 2];

    // box blur of a scalar over covered texels only
    function blur(values, radius, mask = covered) {
      const pass = (src, w, step, line) => {
        const sum = new Float32Array(N), count = new Float32Array(N);
        for (let a = 0; a < SIZE; a++) {
          let s = 0, c = 0;
          for (let b = -radius; b < SIZE; b++) {
            const add = b + radius, drop = b - radius - 1;
            if (add < SIZE) { const j = a * line + add * step; s += src[j]; c += w[j]; }
            if (drop >= 0) { const j = a * line + drop * step; s -= src[j]; c -= w[j]; }
            if (b >= 0) { const j = a * line + b * step; sum[j] = s; count[j] = c; }
          }
        }
        return [sum, count];
      };
      const v = new Float32Array(N), m = new Float32Array(N);
      for (let i = 0; i < N; i++) if (mask[i]) { v[i] = values[i]; m[i] = 1; }
      const [s1, c1] = pass(v, m, 1, SIZE);
      const [s2] = pass(s1, c1, SIZE, 1);
      const [c2] = pass(c1, c1, SIZE, 1);
      const out = new Float32Array(N);
      for (let i = 0; i < N; i++) out[i] = c2[i] > 0.5 ? s2[i] / c2[i] : values[i];
      return out;
    }

    // ---- which material each texel is ------------------------------------------------
    let label = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (!covered[i]) continue;
      const r = smooth[i * 3], gg = smooth[i * 3 + 1], b = smooth[i * 3 + 2];
      const L = luma(smooth, i), max = Math.max(r, gg, b), min = Math.min(r, gg, b);
      const sat = max ? (max - min) / max : 0, h = height[i];
      let m;
      const pr = raw[i * 3], pg = raw[i * 3 + 1], pb = raw[i * 3 + 2];
      if (h < 0.7 && pr > 130 && pr - pg > 55 && pb - pg > 12) m = ID.pink;
      else if (h > 0.5 && L > 112 && r / (gg + 1) > 1.17 && r - b > 30) m = ID.skin;
      else if (h > 0.5 && L > 78) m = ID.hair;
      else if (h > 0.8) m = ID.hair; // nothing up here is trouser cloth
      else if (h < 0.3 && r > gg * 1.28 && r - b > 14) m = ID.red;
      else if (h < 0.3 && L > 112) m = ID.lace;
      else if (L < 82 && sat < 0.24) m = ID.cloth;
      else if (sat < 0.12 && L > 82) m = ID.metal;
      else if (L > 118) m = ID.lace;
      else m = ID.leather;
      label[i] = m;
    }
    // the pale fringe round a tattoo is still skin
    const skinShare = blur(Float32Array.from(label, (m, i) => (covered[i] && m === ID.skin ? 1 : 0)), 12);
    for (let i = 0; i < N; i++) if (covered[i] && height[i] > 0.52 && skinShare[i] > 0.42 && label[i] !== ID.skin && luma(smooth, i) > 70) label[i] = ID.skin;
    // the beard is hair whatever its highlights look like
    const inside = (x, y, shape) => {
      let hit = false;
      for (let a = 0, b = shape.length - 1; a < shape.length; b = a++) {
        const [ax, ay] = shape[a], [bx, by] = shape[b];
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
      }
      return hit;
    };
    const beard = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (covered[i] && front[i] > -0.3 && inside(side[i], height[i], FACE.beard)) { beard[i] = 1; label[i] = ID.hair; }
    const along = (x, y, [[ax, ay], [bx, by]]) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
    };
    // features drawn, not filtered: eyes, brows and mouth are only a few texels and would otherwise go blank
    const feature = (i) => {
      if (front[i] < 0.15 || height[i] < 0.88 || height[i] > 0.945) return null;
      const x = side[i], y = height[i];
      for (const [ex, ey] of FACE.eyes) {
        const dx = (x - ex) / 0.0062, dy = (y - ey) / 0.0027;
        if (dx * dx + dy * dy < 1) return dy > 0.25 || Math.abs(x - ex) < 0.0022 ? INK : [226, 214, 202];
      }
      if (FACE.brows.some((b) => along(x, y, b) < 0.0021)) return [62, 42, 30];
      if (along(x, y, FACE.mouth) < 0.0011) return INK;
      return null;
    };
    // majority vote: no speckle left between materials
    for (let pass = 0; pass < 2; pass++) {
      const votes = NAMES.map((_, m) => {
        const one = new Float32Array(N);
        for (let i = 0; i < N; i++) one[i] = label[i] === m ? 1 : 0;
        return blur(one, 3);
      });
      const next = label.slice();
      for (let i = 0; i < N; i++) {
        if (!covered[i] || beard[i] || label[i] === ID.pink) continue;
        let best = label[i];
        for (let m = 0; m < NAMES.length; m++) if (m !== ID.pink && votes[m][i] > votes[best][i]) best = m;
        next[i] = best;
      }
      label = next;
    }

    // ---- three hard tones: the body's own light plus the painted detail ------------------
    const L = new Float32Array(N);
    for (let i = 0; i < N; i++) L[i] = covered[i] ? luma(smooth, i) : 0;
    const fine = blur(L, 1), near = blur(L, 3), wide = blur(L, 18);
    const light = blur(facing, 4);
    const skinness = new Float32Array(N);
    for (let i = 0; i < N; i++) skinness[i] = label[i] === ID.skin ? 1 : 0;
    const aroundSkin = blur(skinness, 14);

    const out = g.createImageData(SIZE, SIZE);
    const done = new Uint8Array(N);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (!covered[i]) continue;
      const m = label[i], name = NAMES[m];
      const detail = (near[i] - wide[i]) / (wide[i] + 20);
      const score = (light[i] - 0.32) * 0.9 + detail * (name === "cloth" ? 0.7 : 1.4);
      let tone = score < -0.26 ? 0 : score > 0.3 ? 2 : 1;
      let colour = PALETTE[name][tone];
      // tattoos: dark marks surrounded by skin become one flat blue-black ink
      const face = height[i] > 0.88 && front[i] > 0.35 && Math.abs(side[i] + 0.006) < 0.036;
      const tattoo = !face && !beard[i] && height[i] > 0.52 && aroundSkin[i] > 0.5 && fine[i] < 128 && fine[i] < wide[i] - 20 && name !== "pink";
      // drawn lines: where the picture dips sharply (strands, straps, seams, features) and between materials
      const dip = fine[i] - near[i];
      const lineAt = name === "hair" ? -7 : name === "skin" ? -9 : name === "cloth" ? -9 : -10;
      const seam = x + 1 < SIZE && y + 1 < SIZE && ((covered[i + 1] && label[i + 1] !== m) || (covered[i + SIZE] && label[i + SIZE] !== m))
        && !((m === ID.skin && label[i + 1] === ID.hair) || (m === ID.hair && label[i + 1] === ID.skin));
      const lace = name === "red" && luma(raw, i) > wide[i] + 18;
      const drawn = feature(i);
      if (drawn) colour = drawn;
      else if (face && !beard[i] && name === "skin") colour = PALETTE.skin[score < -0.26 ? 0 : 1];
      else if (lace) colour = PALETTE.lace[1];
      else if (tattoo) colour = tone === 0 ? [36, 46, 64] : TATTOO;
      else if (seam) colour = INK;
      else if (dip < lineAt) colour = name === "skin" ? PALETTE.skin[0] : name === "hair" ? [82, 54, 32] : INK;
      else if (name === "hair" && dip > 6) colour = PALETTE.hair[2];
      out.data.set([...colour, 255], i * 4);
      done[i] = 1;
    }
    // bleed island edges into the gutter so mipmaps never pull in black
    for (let step = 0; step < 12; step++) {
      const grown = [];
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        const i = y * SIZE + x;
        if (done[i]) continue;
        const j = x > 0 && done[i - 1] ? i - 1 : x < SIZE - 1 && done[i + 1] ? i + 1 : y > 0 && done[i - SIZE] ? i - SIZE : y < SIZE - 1 && done[i + SIZE] ? i + SIZE : -1;
        if (j >= 0) grown.push([i, j]);
      }
      for (const [i, j] of grown) { out.data.set(out.data.subarray(j * 4, j * 4 + 4), i * 4); done[i] = 1; }
    }
    for (let i = 0; i < N; i++) if (!done[i]) out.data.set([...PALETTE.cloth[0], 255], i * 4);
    g.putImageData(out, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.92);
  })();
}

const browser = await chromium.launch();
let painted;
try {
  const page = await browser.newPage();
  const src = `data:${baseImage.mimeType};base64,${viewData[baseImage.bufferView].toString("base64")}`;
  painted = Buffer.from((await page.evaluate(paint, { src, mesh, FACE })).split(",")[1], "base64");
} finally {
  await browser.close();
}
if (preview) writeFileSync(preview, painted);

// ---- write the GLB back with one flat matte material --------------------------------
const dropped = new Set(json.images.filter((i) => i !== baseImage).map((i) => i.bufferView));
viewData[baseImage.bufferView] = painted;
baseImage.mimeType = "image/jpeg";
delete material.normalTexture;
delete material.occlusionTexture;
delete material.emissiveTexture;
delete material.emissiveFactor;
material.pbrMetallicRoughness = { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 };
json.textures = [{ ...json.textures[baseTexture], source: 0 }];
json.images = [baseImage];

const remap = new Map();
const views = [], parts = [];
let offset = 0;
json.bufferViews.forEach((view, i) => {
  if (dropped.has(i)) return;
  const data = viewData[i];
  remap.set(i, views.length);
  views.push({ ...view, byteOffset: offset, byteLength: data.length });
  const padded = (data.length + 3) & ~3;
  parts.push(data, Buffer.alloc(padded - data.length));
  offset += padded;
});
json.bufferViews = views;
for (const a of json.accessors) a.bufferView = remap.get(a.bufferView);
baseImage.bufferView = remap.get(baseImage.bufferView);
const newBin = Buffer.concat(parts);
json.buffers = [{ byteLength: newBin.length }];
let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + jsonBuf.length + newBin.length, 8);
const chunk = (length, type) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(length, 0);
  b.writeUInt32LE(type, 4);
  return b;
};
writeFileSync(output, Buffer.concat([header, chunk(jsonBuf.length, 0x4e4f534a), jsonBuf, chunk(newBin.length, 0x004e4942), newBin]));
console.log(`[cel] ${input} -> ${output} (${(glb.length / 1e6).toFixed(2)} -> ${((28 + jsonBuf.length + newBin.length) / 1e6).toFixed(2)} MB)`);
