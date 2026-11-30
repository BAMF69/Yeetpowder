# Reload animations: handoff brief

> Written 2026-11-29 for an agent picking up reload animation work. Paste the prompt below into the new session;
> the rest of this file is the context it points to.

## Prompt to paste

```
You are working on Yeetpowder (Three.js r186 + TypeScript + Vite; repo root grip-editor-test/). Read CLAUDE.md,
docs/ENGINE.md and docs/RELOAD_HANDOFF.md before anything else, then work on branch feat/operator-animations (or a
branch cut from it; it is not merged to main yet).

Goal: real reload animations for every weapon, in first person (most important) and third person, driven by one
reload description per gun, so the gun's moving parts and both hands move together and stay in sync with the sim's
reload timer.

Build, in this order, checking in with me after step 2:
1. A reload data format: per gun, a timeline over 0..1 of the reload (the sim's TUNING.weapons[gun].reload seconds)
   with keys for each moving part (move/turn about a pivot, show/hide) and for both hand targets, where a hand can
   "hold" a part for a span (the part follows the hand: the magazine travels with the left hand). One JSON file per
   gun under data/yeet/reloads/. Seed each gun's part keys from the blocking timelines in src/lab/reloadCompare.ts.
2. A reload editor in the Animation Lab (animation-lab.html): pick a gun, scrub the timeline, drag/numeric-edit
   part and hand keys, preview in first and third person on the chosen operator, save the JSON (download, like the
   lab's other panels; no dev-server writes). Show me this before going further.
3. Playback in the game: first person in src/game/yeet/viewmodel.ts (replace the placeholder dip-and-roll driven by
   setReload), third person in src/game/yeet/operative.ts (the code figure's hand targets, which the operator skins
   already follow). Parts come from the gun models' named nodes (see "Gun parts" below).
4. Reload sounds keyed on the timeline (mag out, mag in, bolt, shell in...): the events already exist in
   data/audio_events.json.

Rules: tests and `python tools/dev.py check` must pass; keep the code style and file headers; log any asset in
docs/ASSET_LOG.md; never commit Arsenal 128 files (license: only embedded in the shipped game, and this repo is
public); verify in the browser (lab and game) and send me GIFs of each finished reload.
```

## Where things stand

- **Decisions made by the owner (BAMF69):**
  - The repo stays public; a private repo is out.
  - The Arsenal 128 guns look right, but may only be used as local, dev-only stand-ins. They must never be committed or
    shipped from this repo.
  - Option B (the current models cut into parts in Blender) is acceptable to ship for now.
  - New gun models with proper separate parts may be made later. The reload data should not care which model it
    plays on, as long as the part names match.
  - The three gunblades (Reaper's Kick, Six-Shot Sakura, Kaboomerax) are Meshy models
    (`public/assets/models/meshy/*.glb`), not code-built, and can be rebuilt as needed.
- **Today's reload is a placeholder:** `Viewmodel.setReload(p)` dips and rolls the whole gun (`viewmodel.ts` ~line 464).
  The third-person operative has no reload pose. The sim counts `PlayerState.reloading` down from the gun's reload
  time (`src/core/yeet/sim.ts` ~line 1056); switching guns cancels it.
- **Reload times (`TUNING.weapons`):**

  | Gun | Reload |
  |---|---|
  | pistol / shield | 1.0 s |
  | shotgun | 1.4 s |
  | sniper | 1.8 s |
  | copter | 3.0 s |
  | rocket | 1.6 s |
  | reaper | 1.8 s |
  | sakura | 1.2 s (a spin-reload) |
  | axe | 1.6 s, plus its own grenade launcher reload (`TUNING.axe`) |
  | grenade | 0.9 s |

## The reload comparison (blocking, already built)

- `reload-compare.html?gun=pistol|shotgun|sniper|copter|rocket|reaper|sakura|axe` (dev server only), code
  `src/lab/reloadCompare.ts`.
- Each gun's reload is a data-driven list of part moves on 0..1, shared by option B and option C:
  - **B:** the current model cut into parts.
  - **C:** the Arsenal equivalent.

  Use these timelines as the starting keys.
- They have no hands and plain easing: they are timing and part paths, not finished animation.
- GIFs of each are in `captures/reloads/` (gitignored, local).

## Gun parts

**Option B cuts** are made by `tools/blender/split_gun.py`, which takes box-shaped flat cuts with filled caps. The output
goes to `assets_src/reload-trial/` (gitignored: these are prototypes, so regenerate them). Blender 5.3 is at
`C:/Program Files/Blender Foundation/Blender 5.3/blender.exe`.

```
B="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"; T=assets_src/reload-trial; W=public/assets/models
"$B" -b --factory-startup --python tools/blender/split_gun.py -- $W/approved/weapons/glock-17.glb $T/glock-cut.glb "slide:y>0.29" "magazine:y<-0.55"
"$B" -b --factory-startup --python tools/blender/split_gun.py -- $W/approved/weapons/shotgun-existing.glb $T/shotgun-cut.glb "barrels:x<0.15"
"$B" -b --factory-startup --python tools/blender/split_gun.py -- $W/approved/weapons/sniper.glb $T/sniper-cut.glb "lever:x>0.33&x<0.62&y<-0.07"
"$B" -b --factory-startup --python tools/blender/split_gun.py -- $W/approved/weapons/minigun.glb $T/minigun-cut.glb "barrels:x<0.05"
"$B" -b --factory-startup --python tools/blender/split_gun.py -- $W/meshy/reaper_scythe.glb $T/reaper-cut.glb "magazine:x>0.12&x<0.34&y<-0.1"
"$B" -b --factory-startup --python tools/blender/split_gun.py -- $W/meshy/sakura_katana.glb $T/sakura-cut.glb "cylinder:x>0.245&x<0.335"
"$B" -b --factory-startup --python tools/blender/split_gun.py -- $W/meshy/rocket_axe.glb $T/axe-cut.glb "nose:x<-0.86" "drum:x>0.5&x<0.78&y>0.13"
```

Notes on the cuts:
- The Boomstick is a double-barrel break action. The Spin Doctor is a lever action, so a bolt would not match the model.
- The Glock's "magazine" is only the grip's base ring. The Glock slide carries the barrel, so nothing shows under it.
- The rocket needs no cut: `at-2x-rocket.glb` is already separate.
- The minigun model has no ammo box.

Before any of these ship, the cuts need an asset log entry and a `prepare_*` step.

**Option C (dev-only stand-ins)** is the Arsenal 128 256 px pack at
`../modular guns/arsenal-128-free-3d-guns-gameready-256-retro.zip` (outside the repo). The Glock 17, coach sawed-off,
AWM, M134 and RPG-7 are already extracted to `assets_src/reload-trial/models/lod1/` and `textures/`.
- Node names follow `<gun_id>_<Part>_LOD1`, e.g. `gun_pistol_glock_17_Slide_LOD1`.
- Each part pivots at its own origin.
- Sockets: `Socket_Grip`, `Socket_Muzzle`, `Socket_Eject`, `Socket_Handguard`.
- `<id>_Ammo_Visible` rides in the magazine.
- the manifest JSON at the top of the zip lists every gun's parts and its `reload_archetype`.
- The license (its license text, at the top of the zip) allows the files only embedded inside a game, never redistributed as files.

**Recommendation:** define a game-side part contract (`slide`, `magazine`, `bolt`, `barrels`, `cylinder`, `lever`,
`ammo_box`, `warhead`, plus grip and muzzle points) and map both B and C names onto it. A future custom model then drops
in.

## Hands and grips (what reloads must work with)

- **First person:**
  - `viewmodel.ts` places the gun.
  - The arms come from the chosen operator's own model, two-bone IK onto the code gloves (`firstPersonSkin.ts`).
  - First-person grips are edited at `/?play&art-preview=approved&grip-editor=first-person`. They are saved only in browser
    localStorage under `yeetpowder.first-person-grips.v1`; there is no repo file yet.
- **Third person:**
  - The hidden code figure (`operative.ts`, poses in `operativePose.ts`) holds the gun using
    `data/yeet/third-person-grips.json` (`thirdPersonGrips.ts`).
  - Each operator's skin follows it (`operativeSkin.ts`).
  - Since 2026-11-29 the code arms are fitted to each operator's shoulders and arm length (`gripFit` in
    `operative.ts`), so hand targets you add are reached on every operator.
  - `src/game/yeet/clipLayer.ts` adds clip leg motion and upper-body sway, then re-solves the arms onto the gun.
    Reload hand targets must stay compatible with that: the sway re-solves to wherever the code put the hands.
- **No finger bones:** the operators have 24 bones and hands end at the wrist, so hand poses are wrist position and
  turn only. The Mixamo pipeline keeps fingers (`tools/blender/mixamo_to_glb.py`) for when operators are re-rigged.

## Useful references on disk

- **Mixamo reload clips** (body and hand timing, not gun parts): `Reload`, `Reload (1)`, `Reloading`, `reloading2`,
  converted into `../animations/mixamo_clips.glb`. The Animation Lab lists them.
- **Meshy clips:** `Standing_Reload`, `Slow_Walk_Reload`, `Running_Reload_inplace` in the Meshy export in
  `../animations/`.
- **Reload sounds:** already in the game, in `data/audio_events.json`:
  - `reload`, `loaded`, `dry`
  - `reload_shotgun`, `reload_sniper`, `reload_copter`, `reload_revolver`
  - `loaded_shotgun`, `loaded_sniper`, `loaded_copter`, `loaded_revolver`

  The files are in `public/assets/audio/sfx/snake/`.
- **Animation sound grid:** `docs/ANIMATION_GRID.md` (`data/animation_grid.json`) lists per-gun reload sounds still
  wanted (`mag_out`, `mag_in`, `bolt`, `break_open`, `shell_in`, ...).

## Known gaps and traps

- **Hot-reloaded modules:** the dev server serves edited modules with `?t=` URLs. A dynamic `import()` from the console
  can get a separate copy of a module: import the URL listed in `performance.getEntriesByType('resource')`.
- **Timeouts:** `javascript_tool` calls time out at 45 s. Split long browser loops.
- **Cut texture:** option B caps take stretched texture, and the cuts pass through whatever crosses the plane. Inspect
  each part closely before relying on it.
- **Two-player reloads:** reloads must read on other players too. The third-person path plays from replicated
  `PlayerState.reloading`, and an older build may lack new fields.
