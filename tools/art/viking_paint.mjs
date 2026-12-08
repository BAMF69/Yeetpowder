#!/usr/bin/env node
// ---------------------------------------------------------------------------
// viking_paint.mjs
// Purpose : Paints the Viking (samurai-titan, A-0048) from two sources on the same mesh: face and smooth skin from the
//           cartoon retexture, and clothes, shoes, tattoos and hair repainted from the photo-real original with bolder
//           colour, hard shadow shapes and ink in the creases. No normal or metal/roughness maps.
//           Also writes the kit-colour mask (src/game/yeet/kitColor.ts): red hair and beard, green tattoo, blue
//           skin that keeps its colour. It rides in the occlusion slot at strength 0, so it never darkens anything.
// Usage   : node tools/art/viking_paint.mjs <original-hd.glb> <cartoon.glb> <original-low.glb> <out-hd.glb> <out-low.glb>
//           Originals: git show 24039b6:<path> | git lfs smudge > file  (public/assets/models/operators-hd/ and
//           assets_src/approved-art/operators/rigged/). Cartoon: assets_src/approved-art/operators/viking-paint/.
// Notes   : The cartoon keeps the HD mesh with its own unwrap, so it is matched triangle for triangle. The low mesh is
//           baked from the finished HD paint by nearest surface point. Meshes, rig and UVs are untouched.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5), 2026-12-08
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const [origHd, cartoon, origLow, outHd, outLow] = process.argv.slice(2);
if (!outLow) {
  console.error("usage: node tools/art/viking_paint.mjs <original-hd.glb> <cartoon.glb> <original-low.glb> <out-hd.glb> <out-low.glb>");
  process.exit(2);
}

function load(file) {
  const glb = readFileSync(file), n = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + n)), bin = glb.subarray(28 + n);
  const views = json.bufferViews.map((v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
  const READ = { 5121: "readUInt8", 5123: "readUInt16LE", 5125: "readUInt32LE", 5126: "readFloatLE" };
  const W = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }, C = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const acc = (i) => {
    const a = json.accessors[i], d = views[a.bufferView], k = C[a.type], w = W[a.componentType];
    const stride = json.bufferViews[a.bufferView].byteStride ?? k * w, out = [];
    for (let e = 0; e < a.count; e++) for (let c = 0; c < k; c++) out.push(d[READ[a.componentType]]((a.byteOffset ?? 0) + e * stride + c * w));
    return out;
  };
  const p = json.meshes[0].primitives[0];
  const mesh = { pos: acc(p.attributes.POSITION), normal: acc(p.attributes.NORMAL), uv: acc(p.attributes.TEXCOORD_0), index: acc(p.indices) };
  if (!json.materials[0].pbrMetallicRoughness.baseColorTexture) throw new Error(`${file} has no base colour texture`);
  const image = json.images[json.textures[json.materials[0].pbrMetallicRoughness.baseColorTexture.index].source];
  const src = `data:${image.mimeType};base64,${views[image.bufferView].toString("base64")}`;
  return { json, views, mesh, image, src };
}

// per-triangle-corner UVs of `from`, looked up for every triangle of `to` (same surface, different unwrap and scale)
function matchUv(to, from) {
  const norm = (m) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    m.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
    return m.pos.map((v, i) => (v - (lo[i % 3] + hi[i % 3]) / 2) / (hi[1] - lo[1]));
  };
  const a = norm(to), b = norm(from);
  const centroids = (pos, index) => {
    const out = [];
    for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) out.push((pos[index[t] * 3 + c] + pos[index[t + 1] * 3 + c] + pos[index[t + 2] * 3 + c]) / 3);
    return out;
  };
  const ca = centroids(a, to.index), cb = centroids(b, from.index);
  const uv = [];
  let worst = 0, off = 0;
  for (let t = 0; t < to.index.length / 3; t++) {
    let best = 0, bd = 1e9;
    for (let s = 0; s < from.index.length / 3; s++) {
      const d = (ca[t * 3] - cb[s * 3]) ** 2 + (ca[t * 3 + 1] - cb[s * 3 + 1]) ** 2 + (ca[t * 3 + 2] - cb[s * 3 + 2]) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
    worst = Math.max(worst, Math.sqrt(bd));
    if (bd > 1e-6) off++;
    for (let k = 0; k < 3; k++) {
      const i = to.index[t * 3 + k];
      let v = 0, vd = 1e9;
      for (let j = 0; j < 3; j++) {
        const q = from.index[best * 3 + j];
        const d = Math.hypot(a[i * 3] - b[q * 3], a[i * 3 + 1] - b[q * 3 + 1], a[i * 3 + 2] - b[q * 3 + 2]);
        if (d < vd) { vd = d; v = q; }
      }
      uv.push(from.uv[v * 2], from.uv[v * 2 + 1]);
    }
  }
  if (off) throw new Error("the cartoon is not the same mesh as the original");
  console.log(`matched ${to.index.length / 3} triangles; worst offset ${worst.toFixed(4)} of body height, ${off} not exact`);
  return uv;
}

const hd = load(origHd), toon = load(cartoon), low = load(origLow);
for (const [file, model] of [[origHd, hd], [origLow, low]])
  if (!model.json.materials[0].normalTexture) throw new Error(`${file} has no normal map: already repainted?`);
const toonUv = matchUv(hd.mesh, toon.mesh);

async function paint({ origSrc, toonSrc, mesh, toonUv }) {
  const S = 1024, N = S * S;
  const read = async (src, size) => {
    const im = new Image(); im.src = src; await im.decode();
    const c = document.createElement("canvas"); c.width = c.height = size;
    const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high";
    g.drawImage(im, 0, 0, size, size);
    return g.getImageData(0, 0, size, size).data;
  };
  const origPx = await read(origSrc, S), toonPx = await read(toonSrc, 2048);
  const covered = new Uint8Array(N), h = new Float32Array(N), side = new Float32Array(N), front = new Float32Array(N), depth = new Float32Array(N), light = new Float32Array(N);
  const O = new Float32Array(N * 3), T = new Float32Array(N * 3);
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  mesh.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  const tall = hi[1] - lo[1];
  // interiors first, then a thin rim, so a neighbour island never overwrites real texels
  for (const slack of [0.001, 0.08]) {
    for (let t = 0; t < mesh.index.length; t += 3) {
      const v = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]];
      const p = v.map((i) => [mesh.uv[i * 2] * S, mesh.uv[i * 2 + 1] * S]);
      const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
      if (!area) continue;
      const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0])) - 1), x1 = Math.min(S - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0])) + 1);
      const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1])) - 1), y1 = Math.min(S - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])) + 1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * S + x;
        if (covered[i]) continue;
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((p[1][0] - px) * (p[2][1] - py) - (p[2][0] - px) * (p[1][1] - py)) / area;
        const w1 = ((p[2][0] - px) * (p[0][1] - py) - (p[0][0] - px) * (p[2][1] - py)) / area;
        const w = [w0, w1, 1 - w0 - w1];
        if (w[0] < -slack || w[1] < -slack || w[2] < -slack) continue;
        const at = (a) => w[0] * mesh.pos[v[0] * 3 + a] + w[1] * mesh.pos[v[1] * 3 + a] + w[2] * mesh.pos[v[2] * 3 + a];
        const nm = (a) => w[0] * mesh.normal[v[0] * 3 + a] + w[1] * mesh.normal[v[1] * 3 + a] + w[2] * mesh.normal[v[2] * 3 + a];
        covered[i] = 1;
        h[i] = (at(1) - lo[1]) / tall;
        side[i] = (at(0) - (lo[0] + hi[0]) / 2) / tall;
        depth[i] = (at(2) - (lo[2] + hi[2]) / 2) / tall;
        const len = Math.hypot(nm(0), nm(1), nm(2)) || 1;
        front[i] = nm(2) / len;
        light[i] = (nm(0) * 0.35 + nm(1) * 0.75 + Math.abs(nm(2)) * 0.56) / len;
        const tu = w[0] * toonUv[t * 2] + w[1] * toonUv[t * 2 + 2] + w[2] * toonUv[t * 2 + 4];
        const tv = w[0] * toonUv[t * 2 + 1] + w[1] * toonUv[t * 2 + 3] + w[2] * toonUv[t * 2 + 5];
        const fx = Math.max(0, Math.min(2046, tu * 2048 - 0.5)), fy = Math.max(0, Math.min(2046, tv * 2048 - 0.5));
        const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
        for (let c = 0; c < 3; c++) {
          const q = (dx, dy) => toonPx[((iy + dy) * 2048 + ix + dx) * 4 + c];
          T[i * 3 + c] = (q(0, 0) * (1 - ax) + q(1, 0) * ax) * (1 - ay) + (q(0, 1) * (1 - ax) + q(1, 1) * ax) * ay;
          O[i * 3 + c] = origPx[i * 4 + c];
        }
      }
    }
  }
  const luma = (a, i) => 0.299 * a[i * 3] + 0.587 * a[i * 3 + 1] + 0.114 * a[i * 3 + 2];
  const blur = (values, r, mask = covered) => {
    const tmpS = new Float32Array(N), tmpC = new Float32Array(N), out = new Float32Array(N);
    for (let y = 0; y < S; y++) {
      let s = 0, c = 0;
      for (let x = -r; x < S; x++) {
        if (x + r < S) { const j = y * S + x + r; if (mask[j]) { s += values[j]; c++; } }
        if (x - r - 1 >= 0) { const j = y * S + x - r - 1; if (mask[j]) { s -= values[j]; c--; } }
        if (x >= 0) { tmpS[y * S + x] = s; tmpC[y * S + x] = c; }
      }
    }
    for (let x = 0; x < S; x++) {
      let s = 0, c = 0;
      for (let y = -r; y < S; y++) {
        if (y + r < S) { const j = (y + r) * S + x; s += tmpS[j]; c += tmpC[j]; }
        if (y - r - 1 >= 0) { const j = (y - r - 1) * S + x; s -= tmpS[j]; c -= tmpC[j]; }
        if (y >= 0) out[y * S + x] = c > 0.5 ? s / c : values[y * S + x];
      }
    }
    return out;
  };
  // edge-keeping smooth of the photo: grain goes, stitches, straps and ink stay
  const Os = new Float32Array(N * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    if (!covered[i]) continue;
    let r = 0, g = 0, b = 0, sum = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const j = (y + dy) * S + x + dx;
      if (x + dx < 0 || x + dx >= S || y + dy < 0 || y + dy >= S || !covered[j]) continue;
      const d = (O[j * 3] - O[i * 3]) ** 2 + (O[j * 3 + 1] - O[i * 3 + 1]) ** 2 + (O[j * 3 + 2] - O[i * 3 + 2]) ** 2;
      const w = Math.exp(-d / 1500 - (dx * dx + dy * dy) / 6);
      r += O[j * 3] * w; g += O[j * 3 + 1] * w; b += O[j * 3 + 2] * w; sum += w;
    }
    Os[i * 3] = r / sum; Os[i * 3 + 1] = g / sum; Os[i * 3 + 2] = b / sum;
  }
  const L = new Float32Array(N), TL = new Float32Array(N);
  for (let i = 0; i < N; i++) if (covered[i]) { L[i] = luma(Os, i); TL[i] = luma(T, i); }
  const near = blur(L, 2), wide = blur(L, 12), vast = blur(L, 28), lit = blur(light, 4);
  const fold = blur(blur(L, 3), 3);

  // materials, read from the cartoon's clean colours
  const OTHER = 0, SKIN = 1, HAIR = 2, FACE = 3;
  const kind = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!covered[i]) continue;
    const r = T[i * 3], g = T[i * 3 + 1], b = T[i * 3 + 2];
    const tan = r > 120 && r - b > 35 && g > 80 && r / (g + 1) < 1.7;
    const face = h[i] > 0.872 && h[i] < 0.965 && front[i] > 0.25 && Math.abs(side[i] + 0.006) < 0.037;
    const dark = Math.max(r, g, b) < 85 && Math.abs(r - g) < 22;
    const greenBand = g >= r && g > 40 && h[i] > 0.65; // the cartoon's arm bands sit on skin
    const nose = h[i] > 0.894 && h[i] < 0.922 && front[i] > -0.7 && depth[i] > 0.02 && Math.abs(side[i] + 0.004) < 0.017;
    if (nose) kind[i] = FACE;
    else if (face && (tan || (h[i] > 0.9 && h[i] < 0.945))) kind[i] = FACE;
    else if (h[i] > 0.6 && tan) kind[i] = SKIN;
    else if (h[i] > 0.6 && greenBand && Math.abs(side[i]) > 0.12) kind[i] = SKIN;
    else if (h[i] > 0.66 && dark) kind[i] = HAIR;
    else if (h[i] > 0.88) kind[i] = HAIR;
    else if (h[i] > 0.66 && L[i] > 118) kind[i] = SKIN;
  }
  const skinMask = Uint8Array.from(kind, (k, i) => (covered[i] && k === SKIN ? 1 : 0));
  const tones = []; for (let i = 0; i < N; i++) if (skinMask[i]) tones.push(TL[i]);
  tones.sort((a, b) => a - b);
  const midSkin = tones[tones.length >> 1];
  const skinLocal = blur(L, 16, skinMask);

  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const inkRaw = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!skinMask[i]) continue;
    const pendant = Math.abs(side[i]) < 0.034 && h[i] > 0.695;
    const bare = h[i] < 0.652 || (h[i] < 0.738 && front[i] > -0.1 && !pendant); // no ink on the abs and ribs: those are muscle shadows
    if (!bare) inkRaw[i] = Math.max(smooth(150, 108, L[i]), smooth(7, 24, skinLocal[i] - L[i]));
  }
  const inkSoft = blur(inkRaw, 1, skinMask);
  const mix = (a, b, t) => a.map((v, c) => v + (b[c] - v) * t);
  const scale = (a, k) => a.map((v) => v * k);
  const saturate = (rgb, k) => { const l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]; return rgb.map((v) => l + (v - l) * k); };

  // the photo repainted: boosted local detail, soft tone steps, inked creases, richer colour
  const painted = (i, o) => {
    const detail = L[i] - near[i];
    let l = wide[i] + (fold[i] - wide[i]) * o.detail;
    l = 255 * Math.pow(Math.max(0, l) / 255, o.gamma);
    const step = o.step, base = Math.floor(l / step);
    l = (base + smooth(0.35, 0.65, l / step - base)) * step;
    l = Math.max(0, l + (L[i] - fold[i]) * o.detail);
    let rgb = [0, 1, 2].map((c) => Os[i * 3 + c] * (l + 6) / (L[i] + 6));
    rgb = saturate(rgb, o.sat);
    if (detail < -7) rgb = mix(rgb, [26, 16, 18], Math.min(0.65, (-detail - 7) / 14) * o.ink);
    if (detail > 8) rgb = scale(rgb, 1.14);
    return rgb;
  };

  const make = (o) => {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = S;
    const g = canvas.getContext("2d"), out = g.createImageData(S, S);
    const done = new Uint8Array(N);
    const maskCanvas = document.createElement("canvas"); maskCanvas.width = maskCanvas.height = S;
    const maskG = maskCanvas.getContext("2d"), mask = maskG.createImageData(S, S);
    for (let i = 0; i < N; i++) {
      if (!covered[i]) continue;
      // above the belt there is no cloth, so anything unclassified there keeps its colour
      let part = kind[i] === HAIR ? [255, 0, 0] : kind[i] === FACE || h[i] > 0.66 ? [0, 0, 255] : [0, 0, 0];
      const toon = [T[i * 3], T[i * 3 + 1], T[i * 3 + 2]];
      let rgb;
      const skinFrom = (lum) => { const k = Math.pow(Math.max(0.2, lum / midSkin), 1.15); return o.skin.map((v) => v * k); };
      if (kind[i] === SKIN) {
        rgb = skinFrom(Math.max(toon[0] * 0.299 + toon[1] * 0.587 + toon[2] * 0.114, toon[1] >= toon[0] ? midSkin : 0));
        // the original tattoo design, as crisp blue-black ink over the clean skin
        const t = smooth(0.1, 0.68, inkSoft[i]);
        rgb = mix(rgb, o.tattoo, t * 0.9);
        part = [0, 255 * t, 255 * (1 - t)];
      } else if (kind[i] === FACE) {
        const l = TL[i];
        const nose = l < 125 && h[i] > 0.894 && h[i] < 0.922 && Math.abs(side[i] + 0.004) < 0.017; // stray black fleck in the source
        if (nose) rgb = skinFrom(midSkin * 0.92);
        else if (l < 75 && o.brow) rgb = o.brow.map((v) => v * (0.7 + l / 150));
        else if (toon[0] > 120 && toon[0] - toon[2] > 35) rgb = skinFrom(l);
        else rgb = toon;
      } else if (kind[i] === HAIR) {
        rgb = painted(i, o.hair);
      } else {
        rgb = painted(i, o.cloth);
        // the pink buckle stays loud
        if (O[i * 3] > 130 && O[i * 3] - O[i * 3 + 1] > 55 && O[i * 3 + 2] - O[i * 3 + 1] > 12) rgb = [245, 70, 155];
      }
      // cel light: one hard shadow shape and a touch of top light, following the body
      if (kind[i] !== FACE) {
        const shade = smooth(0.2, 0.12, lit[i]), top = smooth(0.74, 0.82, lit[i]);
        rgb = mix(rgb, [rgb[0] * 0.66, rgb[1] * 0.62, rgb[2] * 0.72], shade * o.cel);
        rgb = scale(rgb, 1 + top * 0.1 * o.cel);
      }
      out.data.set([...rgb.map((v) => Math.max(0, Math.min(255, v))), 255], i * 4);
      mask.data.set([...part, 255], i * 4);
      done[i] = 1;
    }
    for (let pass = 0; pass < 12; pass++) {
      const grown = [];
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = y * S + x;
        if (done[i]) continue;
        const j = x > 0 && done[i - 1] ? i - 1 : x < S - 1 && done[i + 1] ? i + 1 : y > 0 && done[i - S] ? i - S : y < S - 1 && done[i + S] ? i + S : -1;
        if (j >= 0) grown.push([i, j]);
      }
      for (const [i, j] of grown) {
        out.data.set(out.data.subarray(j * 4, j * 4 + 4), i * 4);
        mask.data.set(mask.data.subarray(j * 4, j * 4 + 4), i * 4);
        done[i] = 1;
      }
    }
    for (let i = 0; i < N; i++) if (!done[i]) { out.data.set([40, 32, 30, 255], i * 4); mask.data.set([0, 0, 0, 255], i * 4); }
    g.putImageData(out, 0, 0);
    maskG.putImageData(mask, 0, 0);
    return { colour: canvas.toDataURL("image/jpeg", 0.93), mask: maskCanvas.toDataURL("image/jpeg", 0.93) };
  };

  return make({
    skin: [208, 143, 108], tattoo: [32, 48, 70], brow: [96, 58, 32], cel: 1,
    cloth: { detail: 1.7, gamma: 0.84, step: 22, sat: 1.75, ink: 1 },
    hair: { detail: 1.7, gamma: 0.85, step: 22, sat: 1.8, ink: 1 },
  });
}

// the low mesh is a different cut of the same body: each texel takes the HD paint at the nearest HD surface point
async function bake({ painted, hd, low }) {
  const S = 1024, N = S * S, CELL = 0.04;
  const im = new Image(); im.src = painted; await im.decode();
  const c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(im, 0, 0, S, S);
  const src = g.getImageData(0, 0, S, S).data;
  const P = (m, i) => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const grid = new Map(), tris = [];
  for (let t = 0; t < hd.index.length; t += 3) {
    const v = [hd.index[t], hd.index[t + 1], hd.index[t + 2]], p = v.map((i) => P(hd, i));
    const n = [0, 1, 2].map((a) => v.reduce((s, i) => s + hd.normal[i * 3 + a], 0) / 3);
    const id = tris.push({ v, p, n }) - 1;
    const lo = [0, 1, 2].map((a) => Math.floor(Math.min(p[0][a], p[1][a], p[2][a]) / CELL));
    const hi = [0, 1, 2].map((a) => Math.floor(Math.max(p[0][a], p[1][a], p[2][a]) / CELL));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const key = `${x},${y},${z}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(id);
    }
  }
  // closest point on a triangle as barycentric weights (Ericson, Real-Time Collision Detection 5.1.5)
  const closest = (q, [a, b, d]) => {
    const ab = sub(b, a), ac = sub(d, a), ap = sub(q, a);
    const d1 = dot(ab, ap), d2 = dot(ac, ap);
    if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
    const bp = sub(q, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); return [1 - t, t, 0]; }
    const cp = sub(q, d), d5 = dot(ab, cp), d6 = dot(ac, cp);
    if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { const t = d2 / (d2 - d6); return [1 - t, 0, t]; }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const t = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [0, 1 - t, t]; }
    const k = 1 / (va + vb + vc);
    return [1 - (vb + vc) * k, vb * k, vc * k];
  };
  const nearest = (q, n) => {
    const at = q.map((v) => Math.floor(v / CELL));
    let best = null, score = Infinity;
    for (let reach = 1; reach <= 6 && !best; reach++) {
      for (let x = -reach; x <= reach; x++) for (let y = -reach; y <= reach; y++) for (let z = -reach; z <= reach; z++) {
        for (const id of grid.get(`${at[0] + x},${at[1] + y},${at[2] + z}`) ?? []) {
          const tri = tris[id], w = closest(q, tri.p);
          const hit = [0, 1, 2].map((a) => w[0] * tri.p[0][a] + w[1] * tri.p[1][a] + w[2] * tri.p[2][a]);
          let d = dot(sub(q, hit), sub(q, hit));
          if (dot(n, tri.n) < 0) d = d * 6 + 0.0004; // the far side of a thin part is the wrong paint
          if (d < score) { score = d; best = { tri, w }; }
        }
      }
    }
    return best;
  };
  const out = g.createImageData(S, S), done = new Uint8Array(N);
  let missed = 0;
  for (const slack of [0.001, 0.08]) {
    for (let t = 0; t < low.index.length; t += 3) {
      const v = [low.index[t], low.index[t + 1], low.index[t + 2]];
      const p = v.map((i) => [low.uv[i * 2] * S, low.uv[i * 2 + 1] * S]);
      const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
      if (!area) continue;
      const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0])) - 1), x1 = Math.min(S - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0])) + 1);
      const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1])) - 1), y1 = Math.min(S - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])) + 1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * S + x;
        if (done[i]) continue;
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((p[1][0] - px) * (p[2][1] - py) - (p[2][0] - px) * (p[1][1] - py)) / area;
        const w1 = ((p[2][0] - px) * (p[0][1] - py) - (p[0][0] - px) * (p[2][1] - py)) / area;
        const w = [w0, w1, 1 - w0 - w1];
        if (w[0] < -slack || w[1] < -slack || w[2] < -slack) continue;
        const mixed = (arr, a) => w[0] * arr[v[0] * 3 + a] + w[1] * arr[v[1] * 3 + a] + w[2] * arr[v[2] * 3 + a];
        const hit = nearest([0, 1, 2].map((a) => mixed(low.pos, a)), [0, 1, 2].map((a) => mixed(low.normal, a)));
        if (!hit) { missed++; continue; }
        const uv = [0, 1].map((a) => hit.w.reduce((s, k, j) => s + k * hd.uv[hit.tri.v[j] * 2 + a], 0));
        const fx = Math.max(0, Math.min(S - 2, uv[0] * S - 0.5)), fy = Math.max(0, Math.min(S - 2, uv[1] * S - 0.5));
        const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
        for (let ch = 0; ch < 3; ch++) {
          const s = (dx, dy) => src[((iy + dy) * S + ix + dx) * 4 + ch];
          out.data[i * 4 + ch] = (s(0, 0) * (1 - ax) + s(1, 0) * ax) * (1 - ay) + (s(0, 1) * (1 - ax) + s(1, 1) * ax) * ay;
        }
        out.data[i * 4 + 3] = 255;
        done[i] = 1;
      }
    }
  }
  if (missed) throw new Error(`${missed} low texels found no HD surface`);
  for (let pass = 0; pass < 12; pass++) {
    const grown = [];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (done[i]) continue;
      const j = x > 0 && done[i - 1] ? i - 1 : x < S - 1 && done[i + 1] ? i + 1 : y > 0 && done[i - S] ? i - S : y < S - 1 && done[i + S] ? i + S : -1;
      if (j >= 0) grown.push([i, j]);
    }
    for (const [i, j] of grown) { out.data.set(out.data.subarray(j * 4, j * 4 + 4), i * 4); done[i] = 1; }
  }
  for (let i = 0; i < N; i++) if (!done[i]) out.data.set([40, 32, 30, 255], i * 4);
  g.putImageData(out, 0, 0);
  return c.toDataURL("image/jpeg", 0.93);
}

const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(600000);
let paintedHd, paintedLow = {};
try {
  paintedHd = await page.evaluate(paint, { origSrc: hd.src, toonSrc: toon.src, mesh: hd.mesh, toonUv });
  for (const map of ["colour", "mask"])
    paintedLow[map] = await page.evaluate(bake, { painted: paintedHd[map], hd: hd.mesh, low: low.mesh });
} finally {
  await browser.close();
}

// ---- write each GLB back with one flat matte material -------------------------------
for (const [input, output, url] of [[origHd, outHd, paintedHd], [origLow, outLow, paintedLow]]) {
  const [jpg, maskJpg] = [url.colour, url.mask].map((u) => Buffer.from(u.split(",")[1], "base64"));
  const { json, views, image } = load(input);
  const material = json.materials[0];
  const base = material.pbrMetallicRoughness.baseColorTexture.index;
  const dropped = new Set(json.images.filter((i) => i.bufferView !== image.bufferView).map((i) => i.bufferView));
  views[image.bufferView] = jpg;
  image.mimeType = "image/jpeg";
  delete material.normalTexture;
  material.pbrMetallicRoughness = { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 };
  json.textures = [{ ...json.textures[base], source: 0 }];
  json.images = [image];
  material.occlusionTexture = { index: 1, strength: 0 };
  json.textures.push({ ...json.textures[0], source: 1 });
  const remap = new Map(), newViews = [], parts = [];
  let offset = 0;
  json.bufferViews.forEach((view, i) => {
    if (dropped.has(i)) return;
    remap.set(i, newViews.length);
    newViews.push({ ...view, byteOffset: offset, byteLength: views[i].length });
    const pad = (views[i].length + 3) & ~3;
    parts.push(views[i], Buffer.alloc(pad - views[i].length));
    offset += pad;
  });
  json.bufferViews = newViews;
  for (const a of json.accessors) a.bufferView = remap.get(a.bufferView);
  image.bufferView = remap.get(image.bufferView);
  json.images.push({ name: "kit_mask", mimeType: "image/jpeg", bufferView: newViews.length });
  newViews.push({ buffer: 0, byteOffset: offset, byteLength: maskJpg.length });
  parts.push(maskJpg, Buffer.alloc(((maskJpg.length + 3) & ~3) - maskJpg.length));
  const bin = Buffer.concat(parts);
  json.buffers = [{ byteLength: bin.length }];
  let j = Buffer.from(JSON.stringify(json));
  j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
  const head = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
  writeFileSync(output, Buffer.concat([head(0x46546c67, 2, 28 + j.length + bin.length), head(j.length, 0x4e4f534a), j, head(bin.length, 0x004e4942), bin]));
  console.log(`[viking_paint] ${output} (${((28 + j.length + bin.length) / 1e6).toFixed(2)} MB)`);
}
