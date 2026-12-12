# Level textures: delivered, and what to wire in

Written 2026-12-12 after the image pass for `docs/LEVEL_TEXTURE_BRIEF.md` sections A and B. Section C is not started.
Logged as **A-0058** in `docs/ASSET_LOG.md`.

## What is in `assets_src/textures/level/`
They live in a subfolder on purpose: `tools/art/prepare_surfaces.py` turns every `*.png` directly in
`assets_src/textures/` into a square room-surface JPEG and would choke on the decals.

| Files | What they are |
|---|---|
| `junkyard_dirt_*`, `coliseum_sand_*` | Tiling ground, 1024 px, `_color`, `_normal` (OpenGL, +Y up), `_roughness`. Colour matched to the brief (dirt mean `#ac7a55`, sand `#d9a85f`). Same painting in two tints, so they look alike up close. |
| `junkyard_fence_*` | Corrugated sheet, 22 vertical ridges per tile, so the tile edge falls between ridges. Even rust and flecks, no seams. |
| `coliseum_sandstone_*` | 4 courses, 2 blocks across, staggered, exactly periodic (4 m tile at 2 m x 1 m blocks). Eight stones that are flips of two painted blocks. |
| `decal_tire_tracks_arc.png` | 1024 square RGBA. Twin tracks curving from the left edge (about y 240) to the bottom edge (x about 340 to 560). |
| `decal_tire_tracks_loop.png` | A double ring (a donut), centre about (512, 512), outer radius about 465 px. |
| `decal_tire_tracks_straight.png` | The pair runs top to bottom, centred (x about 262 to 761). |
| `decal_tire_tracks_swerve.png` | Twin tracks in an S, top to bottom (top about x 190 to 350, bottom about x 640 to 900). |
| `decal_pink_stain.png` | 2048x1024 RGBA, a 3x2 grid of 682x512 cells at x = 0, 683, 1366 and y = 0, 512. Cells: 0 big burst, 1 lumpy mound, 2 soft pool, 3 rocky lump, 4 thin streaks, 5 the mound turned (a repeat). |

All decals are straight alpha, already keyed (no white or black left). The four track decals share one average colour
but not one line weight: `straight` is bold, `swerve` and `arc` are thin, so scale each to look right.
Normal strengths I used: dirt 2.5, sand 2.0, fence 3.0, stone 3.0. Tune `normalScale` in `TERRAIN`.

## Known weak spots (tell BAMF69, do not hide)
- Dirt and sand differ mostly by tint. Pink was painted out by code; there is no stain, track or footprint in any tile.
- The fence was redone once; an earlier take had big grey patches.
- Sandstone: mirrored crack patterns show if you look for them.
- Only five different stains; cell 5 repeats cell 1, turned.
- Tracks were generated top-down on white and keyed, so their ridges are light tan lines, not soft dirt.

## How it was made
`jobs.mjs` (prompts, Meshy API) and `finish_level.py` (everything after) live in `Yeetpowder/textures/level-look`
outside the repo, with the raw takes. Prompts are the brief's, except: tracks asked for "a flat map-style view looking
straight down ... exactly two parallel tracks ... everything else pure white" (the brief wording came out in
perspective, on dirt, or with four tracks); the arc's third take said "flat 2D map-style graphic, like a plan or
blueprint"; the fence added "small flecks only, no large bare patches, no seams or panel joins".
48 Meshy credits in total. Do not spend more without BAMF69's yes and a stated estimate.

## Prompt for the level agent

```
Wire BAMF69's new level textures into the game. Read docs/LEVEL_TEXTURE_HANDOFF.md and docs/LEVEL_TEXTURE_BRIEF.md
first. Start from the latest origin/main (git fetch; stop and tell BAMF69 if behind), one task per branch.

Sources are in assets_src/textures/level/ (logged as A-0058). Do not generate anything and do not spend Meshy credits.

1. Ask BAMF69 one question before deleting any code: should the new maps ship to everyone (512 px, replacing the code
   paint), or only the High textures setting with the code paint staying as Performance? Recommend everyone.

2. Ground and walls (TERRAIN in src/game/yeet/terrainMaterials.ts):
   - Add kinds junkyard_dirt (tile 8), junkyard_fence (tile 2.8, metal 0.45), coliseum_sand (tile 8) and
     coliseum_sandstone (tile 4), all tint "#ffffff" (the colours are already matched), with normal strengths from the
     handoff. Keep the existing kinds: other levels still use them.
   - Add a Pillow tool like tools/art/prepare_surfaces.py that writes 512 px q88 JPEGs to
     public/assets/textures/terrain/<kind>_<slot>.jpg. Do NOT route these through fetch_level_textures.py or
     docs/licenses/terrain-sources.json: those hold the Poly Haven CC0 maps.
   - room.ts PAINT: dirt -> junkyard_dirt, rustSheet -> junkyard_fence, the Coliseum "sand" floor -> coliseum_sand,
     sandstone -> coliseum_sandstone (make it a terrain material, TILE.sandstone stays 4). Check every use of the
     "sand" paint first: the island and others must keep the old sand.
   - surroundings.ts LOOK: junkyard -> junkyard_dirt and coliseum -> coliseum_sand, tint white, so the fence and
     the stadium stand on continuous ground.
   - If BAMF69 says everyone: delete the "sandstone" painter in paint.ts and its tests.

3. Decals (src/game/yeet/groundDecals.ts, src/core/yeet/groundMarks.ts): keep the placement logic and its seeds,
   but draw the decal images instead of the hand-drawn strokes onto the same world-metre canvas. Map arcs, donuts,
   straight passes and swerves to the four track decals (rotate and scale each along its path, and tile or
   stretch the straight one for long runs); draw each stain as a random cell of decal_pink_stain.png, randomly
   turned, 0.8 to 3 m across. Ship the decals as PNG or WebP with alpha, at most 1024 px (512 px on lowDetail).
   No tire tracks anywhere in the Coliseum (already fixed on main; keep it).

4. Update tests (groundMarks, terrain kinds, asset paths), then run python tools/dev.py check, test and smoke on a
   Junkyard and a Coliseum level. Take screenshots (CLAUDE.md "While building") of: the junkyard floor with a track
   and a stain, the fence, the Coliseum sand floor, and the sandstone tiers. Look for visible repeat blotches, seams
   at tile edges, a pink tint in any ground, and decals in the wrong colour or with white edges.

5. Update docs/ASSET_LOG.md (A-0058 "Notes": where each file now ships), docs/ROADMAP.md and docs/HANDOFF.md.
   Commit and push to your branch, never to main.

Report what you could not verify (phones, performance on a weak GPU, split-screen by eye).
```
