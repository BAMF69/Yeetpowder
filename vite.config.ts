// ---------------------------------------------------------------------------
// vite.config.ts
// Purpose : Dev server and production build settings.
// Notes   : base "./" keeps every URL relative, so dist/ works from any folder:
//           itch.io HTML5 uploads, GitHub Pages project sites, a plain file server.
//           Files in public/ (public/assets/...) are copied to dist/ as-is.
//           The "ui-assets" plugin lists public/assets/ui/ at build time as `virtual:ui-assets`, so the
//           shell knows which glyph PNGs and theme files exist without requesting a missing one (a 404
//           fails smoke). Restart `dev.py run` after adding files there.
//           The "dotwork-manifests" plugin lists public/assets/dotwork/*.assets.json the same way, as
//           `virtual:dotwork-manifests` (URLs like "assets/dotwork/town.assets.json"; src/game/dotwork/boot.ts).
//           YEET_HTTPS=1 (set by `npm run duel`, ADR 0003): served over https with a self-signed certificate
//           (@vitejs/plugin-basic-ssl; browsers only give the gyro to secure pages), and /duel-ws passes the duel's
//           WebSocket through to the duel server on DUEL_PORT (a secure page may not open a plain ws:// socket).
//           Every other run (dev.py run, smoke, build) stays plain http, as before.
//           The "lan-hosts" plugin gives the dev server's private network addresses as `virtual:lan-hosts`
//           (empty in a build), so a TV page opened at localhost puts a reachable address in its join QR (ADR 0010).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
/// <reference types="node" />
import { createReadStream, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig, normalizePath, type Plugin } from "vite";
import { isReloadEditTrack, validReloadFrames } from "./src/game/yeet/reloadKeyframes";

/** `npm run duel` on the home network: https for the gyro, the duel socket through the page's own port. */
const HTTPS = process.env.YEET_HTTPS === "1";
const DUEL_PORT = 7357; // src/net/protocol.ts DUEL_PORT (the config does not import game code)

const UI_DIR = fileURLToPath(new URL("./public/assets/ui/", import.meta.url));
const VIRTUAL_ID = "virtual:ui-assets";
const DOTWORK_DIR = fileURLToPath(new URL("./public/assets/dotwork/", import.meta.url));
const DOTWORK_ID = "virtual:dotwork-manifests";
const DOTWORK_SUFFIX = ".assets.json";

/** Every file under public/assets/ui/, as paths relative to it ("glyphs/key_space.png"). */
function listUiAssets(dir = UI_DIR): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...listUiAssets(full));
    else out.push(relative(UI_DIR, full).split(/[\\/]/).join("/"));
  }
  return out.sort();
}

function uiAssets(): Plugin {
  const resolved = "\0" + VIRTUAL_ID;
  return {
    name: "ui-assets",
    resolveId: (id) => (id === VIRTUAL_ID ? resolved : null),
    load: (id) => (id === resolved ? `export default ${JSON.stringify(listUiAssets())};` : null),
  };
}

/** Dotwork's asset manifests (one per pack), as page-relative URLs, sorted. */
function dotworkManifests(): Plugin {
  const resolved = "\0" + DOTWORK_ID;
  const list = () =>
    existsSync(DOTWORK_DIR)
      ? readdirSync(DOTWORK_DIR).filter((f) => f.endsWith(DOTWORK_SUFFIX)).sort().map((f) => `assets/dotwork/${f}`)
      : [];
  return {
    name: "dotwork-manifests",
    resolveId: (id) => (id === DOTWORK_ID ? resolved : null),
    load: (id) => (id === resolved ? `export default ${JSON.stringify(list())};` : null),
  };
}

/**
 * Animation Lab (animation-lab.html, dev server only): serves the animation .glb files from a folder outside the
 * repo, so new Mixamo exports show up in the lab without being copied in. YEET_LAB_ANIMATIONS picks the folder
 * (default: ../animations, next to this checkout). GET /lab-animations/index.json lists them; GET
 * /lab-animations/<file>.glb sends one (only names from that listing: no paths).
 */
function labAnimations(): Plugin {
  const dir = resolve(process.env.YEET_LAB_ANIMATIONS ?? fileURLToPath(new URL("../animations/", import.meta.url)));
  const list = () => existsSync(dir)
    ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".glb")).sort()
      .map((f) => ({ file: f, size: statSync(join(dir, f)).size, modified: statSync(join(dir, f)).mtimeMs }))
    : [];
  return {
    name: "lab-animations",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/lab-animations/", (req, res, next) => {
        const name = decodeURIComponent((req.url ?? "").split("?")[0].replace(/^\/+/, ""));
        if (name === "index.json") {
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify({ folder: dir, files: list() }));
          return;
        }
        if (!list().some((f) => f.file === name)) return next();
        res.setHeader("Content-Type", "model/gltf-binary");
        createReadStream(join(dir, name)).pipe(res);
      });
    },
  };
}

/**
 * The Scope Editor's save (scope-editor.html, dev server only): POST /__scope-mounts with the whole mounts object
 * writes data/yeet/scope-mounts.json (src/game/yeet/scopeMount.ts reads it). Only that one file, only well-formed
 * mounts ({ id: { position: [x,y,z], rotation: [x,y,z] } }), written to a temp file and renamed into place.
 */
function scopeMounts(): Plugin {
  const file = fileURLToPath(new URL("./data/yeet/scope-mounts.json", import.meta.url));
  const v3 = (a: unknown) => Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === "number" && Number.isFinite(n));
  return {
    name: "scope-mounts",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__scope-mounts", (req, res, next) => {
        if (req.method !== "POST") return next();
        let body = "";
        req.on("data", (c) => { body += c; if (body.length > 100_000) req.destroy(); });
        req.on("end", () => {
          try {
            const data = JSON.parse(body) as Record<string, { position?: unknown; rotation?: unknown }>;
            const ok = data && typeof data === "object" && !Array.isArray(data) && Object.entries(data).every(
              ([id, m]) => /^[a-z]+$/.test(id) && !!m && v3(m.position) && v3(m.rotation));
            if (!ok) throw new Error("expected { id: { position: [x,y,z], rotation: [x,y,z] } }");
            writeFileSync(file + ".tmp", JSON.stringify(data, null, 2) + "\n");
            renameSync(file + ".tmp", file);
            server.config.logger.info(`scope-mounts: saved ${Object.keys(data).join(", ")}`);
            res.end("saved");
          } catch (err) {
            res.statusCode = 400;
            res.end(String(err));
          }
        });
      });
    },
  };
}

/** Persists the editor's validated keyframes for one track at a time. */
function reloadKeyframes(): Plugin {
  const file = fileURLToPath(new URL("./data/yeet/reload-keyframes.json", import.meta.url));
  return {
    name: "reload-keyframes",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__reload-keyframes", (req, res, next) => {
        if (req.method !== "POST") return next();
        if (!req.headers["content-type"]?.startsWith("application/json")) {
          res.statusCode = 415;
          res.end("Expected JSON");
          return;
        }
        let body = "";
        req.on("data", (chunk) => { body += chunk; if (body.length > 32_000) req.destroy(); });
        req.on("end", () => {
          try {
            const { id, frames } = JSON.parse(body);
            if (!isReloadEditTrack(id) || !validReloadFrames(frames, id.endsWith("-left"))) {
              res.statusCode = 400;
              res.end("Invalid reload track or keyframes");
              return;
            }
            const tracks = JSON.parse(readFileSync(file, "utf8"));
            tracks[id] = frames;
            writeFileSync(file + ".tmp", JSON.stringify(tracks, null, 2) + "\n");
            renameSync(file + ".tmp", file);
            server.ws.send({ type: "custom", event: "yeet:reload-keyframes", data: { id, frames } });
            res.end("saved");
          } catch (err) {
            res.statusCode = 500;
            res.end(String(err));
          }
        });
      });
    },
    handleHotUpdate(ctx) {
      // The save route refreshes the live preview without discarding open editor work.
      if (ctx.file === normalizePath(file)) return [];
    },
  };
}

/** This computer's private IPv4 addresses, for the TV page's join QR. */
function lanHosts(): Plugin {
  const ID = "virtual:lan-hosts", resolved = "\0" + ID;
  let serving = false;
  const list = () => Object.values(networkInterfaces()).flat()
    .filter((a) => !!a && a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
    .map((a) => a!.address);
  return {
    name: "lan-hosts",
    configResolved: (c) => { serving = c.command === "serve"; },
    resolveId: (id) => (id === ID ? resolved : null),
    load: (id) => (id === resolved ? `export default ${JSON.stringify(serving ? list() : [])};` : null),
  };
}

export default defineConfig({
  base: "./",
  plugins: [uiAssets(), dotworkManifests(), labAnimations(), scopeMounts(), reloadKeyframes(), lanHosts(), ...(HTTPS ? [basicSsl({ name: "yeetpowder-duel" })] : [])],
  build: {
    outDir: "dist",
    assetsInlineLimit: 0, // keep game assets as files (easier to cache and to audit)
    chunkSizeWarningLimit: 2000, // Three.js alone is over the 500 kB default
  },
  server: {
    port: 5173,
    open: false,
    proxy: HTTPS ? { "/duel-ws": { target: `ws://localhost:${DUEL_PORT}`, ws: true } } : undefined,
    // behind duel.mjs's front door the page is on another port than Vite: hot reload connects to the page's port
    hmr: process.env.YEET_PUBLIC_PORT ? { clientPort: Number(process.env.YEET_PUBLIC_PORT) } : undefined,
  },
});
