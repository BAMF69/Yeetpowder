#!/usr/bin/env node
// ---------------------------------------------------------------------------
// optimize_assets.mjs
// Purpose : Shrinks the production build after `vite build`, touching only dist/ (public/ and src/ stay as the
//           artists' and tools' masters, so every prepare_*.py hash check still holds):
//             0. drops   : models production never loads (DROP_DEV_MODELS) and per-site ones (DROP_FOR_TARGET).
//             1. models  : every .glb under dist/assets/models: dedup, normals/UVs quantized, textures re-encoded
//                          as WebP (EXT_texture_webp), then meshopt compression (EXT_meshopt_compression). The game
//                          decodes it with three's MeshoptDecoder (src/game/gltf.ts). TEXTURE_CAPS shrinks the
//                          maps of the folders it names (the community scenery) while re-encoding them.
//             2. audio   : drops files listed in DROP_AUDIO (masters nothing references); lists any other audio file
//                          no bundle names, without deleting it (names could be built at runtime).
//             3. fonts   : the bundled .ttf files become .woff2; the CSS that names them is rewritten.
// Usage   : node tools/optimize_assets.mjs [--dist dist] [--quality 0.85] [--only models,audio,fonts] [--no-caps] [--debug]
//           (--no-caps: full-size textures everywhere, for a before/after look at TEXTURE_CAPS)
//           (python tools/dev.py build runs it after vite build; YEET_NO_OPTIMIZE=1 skips it there).
// Notes   : Positions, joints and weights are left exact on purpose: scenery.ts splits the crane by raw vertex
//           height and firstPersonSkin.ts reads skin weights, both in model units. A model whose optimized copy is
//           not smaller keeps its original bytes. Texture encoding uses the Playwright Chromium the smoke run
//           already installs (canvas WebP), like tools/slim_glb.mjs. Packages: ADR 0012.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, extname, basename } from "node:path";
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTTextureWebP, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, quantize, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { compress as woff2 } from "wawoff2";
import { chromium } from "playwright";

// ---- options -------------------------------------------------------------------------
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const DIST = opt("dist", "dist");
const QUALITY = Number(opt("quality", "0.85"));
const ONLY = new Set(opt("only", "models,audio,fonts").split(","));
const DEBUG = args.includes("--debug");
const NO_QUANTIZE = args.includes("--no-quantize");
/** Audio masters shipped in public/ that nothing plays (theme.wav was replaced by theme.mp3, 2026-12-01). */
const DROP_AUDIO = ["audio/music/theme.wav"];
/**
 * Models production never loads: the Quaternius SWAT preview (?operative, Animation Lab), the art-preview and Reload
 * Compare candidates (meshyArt.ts isArtPreview and src/lab/ run on the dev server only), the superseded Meshy gunblades,
 * and scenery no level places (rusty-staircase: a SCENERY_ART entry with no placement).
 */
const DROP_DEV_MODELS = [
  "models/quaternius", "models/meshy/rocket_axe.glb", "models/meshy/sakura_katana.glb",
  "models/approved/weapons/shotgun-existing.glb", "models/approved/weapons/minigun.glb", "models/approved/weapons/sniper.glb",
  "models/approved/weapons/glock-17.glb", "models/approved/weapons/at-2x-launcher.glb", "models/approved/weapons/ballistic-shield.glb",
  "models/scenery/community/rusty-staircase.glb",
];
/** Per-site drops (VITE_TARGET, set by dev.py build --target): the code leaves these out of that build too (buildTarget.ts). */
const TARGET = process.env.VITE_TARGET ?? "";
const DROP_FOR_TARGET = {
  opengame: [
    "models/scenery/community/roman-aqueduct.glb",
    // standard operators that have an HD model (operatorArt.ts wears HD on every tier there), Vanguard's standard
    // model, and the retired Camo Soldier and Field Survivor; Soldier and Robot have no HD model and stay
    ...["alien-t-pose", "ninja", "samurai-titan", "samurai-warrior", "shadow-vanguard", "tactical-operator",
      "tactical-shadow-4000", "camo-soldier", "field-survivor-4000"].map((id) => `models/operators/${id}.glb`),
    "models/meshy/operative.glb",
  ],
};
/**
 * Texture caps by folder (longest side, px): colour maps, then every other map. The community scenery is seen from
 * across a level, and at its 1024/512 px it was 14 MB of a 70 MB OpenGame build (2026-12-13 audit).
 */
const TEXTURE_CAPS = args.includes("--no-caps") ? [] : [{ prefix: "assets/models/scenery/community/", color: 512, other: 256 }];
/** Normals, UVs, tangents and colours only (see Notes). */
const QUANTIZE_PATTERN = /^(NORMAL|TANGENT|TEXCOORD_\d+|COLOR_\d+)$/;

const log = (...a) => console.log("[optimize]", ...a);
const debug = (...a) => { if (DEBUG) console.log("[optimize:debug]", ...a); };
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

if (!existsSync(join(DIST, "index.html"))) {
  console.error(`[optimize] FAIL: ${DIST}/index.html missing: run vite build first`);
  process.exit(1);
}
const files = walk(DIST);
const totals = { before: files.reduce((s, f) => s + statSync(f).size, 0) };

// ---- 1. models -----------------------------------------------------------------------
/** Re-encodes images to WebP in one browser page; returns null for any image the browser could not shrink. */
async function makeWebpEncoder() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const encode = async (bytes, mime, cap = 0) => {
    const b64 = await page.evaluate(async ({ data, mime, quality, cap }) => {
      const blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mime });
      const bitmap = await createImageBitmap(blob);
      const k = cap ? Math.min(1, cap / Math.max(bitmap.width, bitmap.height)) : 1;
      const w = Math.max(1, Math.round(bitmap.width * k)), h = Math.max(1, Math.round(bitmap.height * k));
      const canvas = new OffscreenCanvas(w, h);
      const g = canvas.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(bitmap, 0, 0, w, h);
      const out = await canvas.convertToBlob({ type: "image/webp", quality });
      if (out.type !== "image/webp") return null; // this browser cannot encode WebP: keep the original
      const buf = new Uint8Array(await out.arrayBuffer());
      let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, { data: Buffer.from(bytes).toString("base64"), mime, quality: QUALITY, cap });
    return b64 ? new Uint8Array(Buffer.from(b64, "base64")) : null;
  };
  return { encode, close: () => browser.close() };
}

async function optimizeModels() {
  await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  const io = new NodeIO().setLogger(new Logger(DEBUG ? Logger.Verbosity.WARN : Logger.Verbosity.ERROR))
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  const webp = await makeWebpEncoder();
  const models = files.filter((f) => existsSync(f) && extname(f) === ".glb" && f.includes(join("assets", "models")));
  let before = 0, after = 0;
  try {
    for (const file of models) {
      const original = readFileSync(file);
      before += original.length;
      const doc = await io.readBinary(original);
      doc.setLogger(io.getLogger?.() ?? new Logger(Logger.Verbosity.ERROR));
      await doc.transform(dedup(), ...(NO_QUANTIZE ? [] : [quantize({ pattern: QUANTIZE_PATTERN })]));
      let webpCount = 0;
      const caps = TEXTURE_CAPS.find((c) => relative(DIST, file).replaceAll("\\", "/").startsWith(c.prefix));
      const colour = new Set(doc.getRoot().listMaterials().flatMap((m) => [m.getBaseColorTexture(), m.getEmissiveTexture()]));
      for (const tex of doc.getRoot().listTextures()) {
        const mime = tex.getMimeType();
        const cap = caps ? (colour.has(tex) ? caps.color : caps.other) : 0;
        const size = tex.getSize();
        const shrink = cap > 0 && size && Math.max(...size) > cap;
        if (mime !== "image/jpeg" && mime !== "image/png" && !(shrink && mime === "image/webp")) continue;
        const image = tex.getImage();
        const out = await webp.encode(image, mime, shrink ? cap : 0);
        if (!out || (!shrink && out.length >= image.length)) continue;
        tex.setImage(out).setMimeType("image/webp");
        if (tex.getURI()) tex.setURI(tex.getURI().replace(/\.(png|jpe?g)$/i, ".webp"));
        webpCount++;
      }
      if (webpCount) doc.createExtension(EXTTextureWebP).setRequired(true);
      await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
      const result = await io.writeBinary(doc);
      if (result.length < original.length) { writeFileSync(file, result); after += result.length; }
      else after += original.length;
      debug(`${relative(DIST, file)} ${kb(original.length)} -> ${kb(Math.min(result.length, original.length))} (${webpCount} WebP)`);
    }
  } finally {
    await webp.close();
  }
  log(`models: ${models.length} files ${mb(before)} -> ${mb(after)}`);
}

// ---- 2. audio ------------------------------------------------------------------------
function bundleText() {
  return files.filter((f) => existsSync(f) && /\.(js|css|html|json|webmanifest)$/.test(f))
    .map((f) => readFileSync(f, "utf8")).join("\n");
}

function pruneAudio() {
  const root = join(DIST, "assets");
  let dropped = 0;
  for (const rel of DROP_AUDIO) {
    const p = join(root, rel);
    if (!existsSync(p)) { debug(`drop list: ${rel} already absent`); continue; }
    dropped += statSync(p).size; unlinkSync(p);
  }
  const text = bundleText();
  const audio = files.filter((f) => existsSync(f) && f.includes(join("assets", "audio")) && /\.(wav|mp3|ogg)$/.test(f));
  const unnamed = audio.filter((f) => !text.includes(relative(join(root, "audio"), f).replaceAll("\\", "/")));
  log(`audio: dropped ${DROP_AUDIO.length} unused master(s), ${kb(dropped)}; ${unnamed.length} other file(s) not named in the bundle (kept)`);
  for (const f of unnamed) debug(`  not named: ${relative(DIST, f)}`);
}

// ---- 3. fonts ------------------------------------------------------------------------
async function convertFonts() {
  const fonts = files.filter((f) => existsSync(f) && extname(f) === ".ttf");
  const sheets = files.filter((f) => existsSync(f) && /\.(css|js|html)$/.test(f));
  let before = 0, after = 0;
  for (const ttf of fonts) {
    const out = Buffer.from(await woff2(readFileSync(ttf)));
    const name = basename(ttf), woffName = name.replace(/\.ttf$/, ".woff2");
    before += statSync(ttf).size; after += out.length;
    writeFileSync(ttf.replace(/\.ttf$/, ".woff2"), out);
    let refs = 0;
    for (const sheet of sheets) {
      const src = readFileSync(sheet, "utf8");
      if (!src.includes(name)) continue;
      // each @font-face src: url(".../Name.ttf") format("truetype")  ->  url(".../Name.woff2") format("woff2")
      const next = src.split(name).join(woffName).replace(new RegExp(`(${woffName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']?\\)\\s*)format\\(["']truetype["']\\)`, "g"), '$1format("woff2")');
      refs += src.split(name).length - 1;
      writeFileSync(sheet, next);
    }
    if (!refs) throw new Error(`fonts: ${name} is not named in any stylesheet or script; refusing to drop it`);
    unlinkSync(ttf);
  }
  log(`fonts: ${fonts.length} files ${kb(before)} -> ${kb(after)} (WOFF2)`);
}

// ---- 0. models production never loads ------------------------------------------------
function dropModels() {
  const drops = [...DROP_DEV_MODELS, ...(DROP_FOR_TARGET[TARGET] ?? [])];
  let bytes = 0, count = 0;
  for (const rel of drops) {
    const p = join(DIST, "assets", rel);
    if (!existsSync(p)) { debug(`drop list: ${rel} already absent`); continue; }
    for (const f of statSync(p).isDirectory() ? walk(p) : [p]) bytes += statSync(f).size;
    rmSync(p, { recursive: true, force: true });
    count++;
  }
  log(`models: dropped ${count} never-loaded path(s)${TARGET ? ` (target ${TARGET})` : ""}, ${mb(bytes)}`);
}

// ---- run -----------------------------------------------------------------------------
const started = Date.now();
if (ONLY.has("models")) { dropModels(); await optimizeModels(); }
if (ONLY.has("audio")) pruneAudio();
if (ONLY.has("fonts")) await convertFonts();
const afterAll = walk(DIST).reduce((s, f) => s + statSync(f).size, 0);
log(`OPTIMIZE_DONE ${mb(totals.before)} -> ${mb(afterAll)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);

// ---------------------------------------------------------------------------
// End of optimize_assets.mjs
// ---------------------------------------------------------------------------
