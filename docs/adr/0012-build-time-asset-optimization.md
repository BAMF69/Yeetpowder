# ADR 0012: Build-time asset optimization

- **Status:** Accepted (BAMF69, 2026-12-04: asked for a build-time compression script and approved the packages).

## Context
The production build was 53 MB: uncompressed glTF geometry, JPEG textures, TTF fonts and one unused 1.5 MB WAV.
A Fire TV Stick or a phone on mobile data pays for every byte. The masters in `public/` must stay as they are:
`prepare_scenery.py`, `prepare_release_art.py` and the scenery tests check their exact hashes.

## Decision
- `tools/optimize_assets.mjs` runs after `vite build` (from `python tools/dev.py build`; `YEET_NO_OPTIMIZE=1` skips it)
  and changes **only `dist/`**:
  - models: dedup, normals/UVs quantized (positions, joints and weights stay exact because the crane split and the
    first-person skin read them in model units), textures re-encoded to WebP (`EXT_texture_webp`) with the Playwright
    Chromium already used by smoke, then meshopt (`EXT_meshopt_compression`). A model that does not shrink is kept.
  - audio: drops listed unused masters (`music/theme.wav`); reports other unnamed files but never deletes them,
    because the tutorial builds voice paths at runtime.
  - fonts: `.ttf` to `.woff2`, CSS references rewritten.
- The game decodes with three's own `MeshoptDecoder` (`src/game/modelLoader.ts`); every loader goes through
  `modelLoader()`. Nothing new ships to players.
- Dev dependencies (build only): `@gltf-transform/core`, `/extensions`, `/functions` 4.5.1 (MIT), `meshoptimizer`
  1.3.0 (MIT), `wawoff2` 2.0.1 (MIT).
- Sound effects stay WAV (mono 16-bit, ~2 MB total): MP3 adds ~25 ms of leading padding to each file, which would
  delay gunshots (playtest 4 already flagged late shots). `lamejs` was tried and removed.

## Consequences
- 53 MB to 38 MB on 2026-12-04 (models 31 MB to 17.7 MB, fonts 693 KB to 224 KB, theme.wav dropped).
- The dev server serves the plain masters, so a compression bug only shows in a build: check a build in a browser
  (`vite preview`) after changing the script.
- Build takes ~14 s longer.
