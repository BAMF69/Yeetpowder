#!/usr/bin/env node
// ---------------------------------------------------------------------------
// optimize_assets.mjs
// Purpose : Shrinks the production build after `vite build`, touching only dist/ (public/ and src/ stay as the
//           artists' and tools' masters, so every prepare_*.py hash check still holds):
//             1. models  : every .glb under dist/assets/models: dedup, normals/UVs quantized, textures re-encoded
//                          as WebP (EXT_texture_webp), then meshopt compression (EXT_meshopt_compression). The game
//                          decodes it with three's MeshoptDecoder (src/game/gltf.ts).
//             2. audio   : drops files listed in DROP_AUDIO (masters nothing references); lists any other audio file
//                          no bundle names, without deleting it (names could be built at runtime).
//             3. fonts   : the bundled .ttf files become .woff2; the CSS that names them is rewritten.
// Usage   : node tools/optimize_assets.mjs [--dist dist] [--quality 0.85] [--only models,audio,fonts] [--debug]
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
/** Dev-only model folders: the Quaternius SWAT preview (?operative, Animation Lab) loads only on the dev server. */
const DROP_DEV_MODELS = ["models/quaternius"];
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
  const encode = async (bytes, mime) => {
    const b64 = await page.evaluate(async ({ data, mime, quality }) => {
      const blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mime });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      const out = await canvas.convertToBlob({ type: "image/webp", quality });
      if (out.type !== "image/webp") return null; // this browser cannot encode WebP: keep the original
      const buf = new Uint8Array(await out.arrayBuffer());
      let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, { data: Buffer.from(bytes).toString("base64"), mime, quality: QUALITY });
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
  const models = files.filter((f) => extname(f) === ".glb" && f.includes(join("assets", "models")));
  let before = 0, after = 0;
  try {
    for (const file of models) {
      const original = readFileSync(file);
      before += original.length;
      const doc = await io.readBinary(original);
      doc.setLogger(io.getLogger?.() ?? new Logger(Logger.Verbosity.ERROR));
      await doc.transform(dedup(), ...(NO_QUANTIZE ? [] : [quantize({ pattern: QUANTIZE_PATTERN })]));
      let webpCount = 0;
      for (const tex of doc.getRoot().listTextures()) {
        const mime = tex.getMimeType();
        if (mime !== "image/jpeg" && mime !== "image/png") continue;
        const image = tex.getImage();
        const out = await webp.encode(image, mime);
        if (!out || out.length >= image.length) continue;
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
  for (const rel of DROP_DEV_MODELS) {
    const p = join(root, rel);
    if (!existsSync(p)) continue;
    rmSync(p, { recursive: true, force: true });
    log(`dev-only: removed ${rel}`);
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

// ---- run -----------------------------------------------------------------------------
const started = Date.now();
if (ONLY.has("models")) await optimizeModels();
if (ONLY.has("audio")) pruneAudio();
if (ONLY.has("fonts")) await convertFonts();
const afterAll = walk(DIST).reduce((s, f) => s + statSync(f).size, 0);
log(`OPTIMIZE_DONE ${mb(totals.before)} -> ${mb(afterAll)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);

// ---------------------------------------------------------------------------
// End of optimize_assets.mjs
// ---------------------------------------------------------------------------
