# Community Level Builder: plan (draft, 2026-11-29; re-checked against origin/main 2085dac)

> Status: planned, not started. This is a Vertical-slice side track that Elaina asked for while the slice playtests wait.
> The tier stays Vertical slice. Workshop/upload/sharing (items 2 to 4 of the original idea) are in the ROADMAP Parking lot.
> Phase: **prototype first**. Ugly but working editor, then refine.

## Goal
Players build an arena inside the game: place pieces, spawns and pickups, test-play it right away, save it, and play it
offline vs bots, in couch play, or in a private online room. No server-side storage or sharing yet; a level travels
inside the room handshake.

## What exists today (grounding)
- `src/core/yeet/levels.ts`: a `Level` (arena boxes, spawn/spawns/spawnYaws, startWeapons, pickups, outdoor, water,
  decor, scenery, recommendedPlayers, infiniteHp, seed). `levelById(id)` builds a level from a hard-coded function, then
  adds scenery collision and post-processes pickups (it strips shotgun/health, adds a shield, rare supplies, and so on).
- `src/core/yeet/arena.ts`: `Box {min,max,kind,drawTop?,prop?,paint?}`, `moveBody`, `rayArena`. All collision is AABBs.
- `src/core/yeet/scenery.ts`: `SCENERY_ART` entries carry per-model `ColliderSpec`s; `place()`/`decor()` build a
  `SceneryPlacement`, `sceneryBoxes(p)` returns its colliders (several per model), `sceneryTop(p)` its standing height.
  Per-map placements live in `sceneryIndustrial/Junkyard/Island.ts`; `sceneryFor(id)` is now in `levels.ts`.
- `Level.designedSupplies` (2026-11-26 level pass): the map declares exactly one grenade, health pack and shield;
  `levelById` validates them (on clear ground, grenade/health > `RARE_SPAWN_CLEARANCE` from spawns) and throws
  otherwise. Older maps still get auto-placed supplies. Party maps (8 players) always get a weapon near each spawn.
- `Level.nav` + `botNav.ts` (`nextWaypoint`): authored ground waypoints bots route through; `botFooting.ts` checks
  solid ground for bots. Bots on custom maps need nav points.
- `LevelId` is a closed string union. Rooms send only `options.level` (a string id) in the `joined` message:
  `server/main.ts`, `src/game/net/peerLink.ts`, `duelLink.ts`. The client and server each rebuild the level from that id.
- `ArenaWorld.ts` / `YeetWorld.ts` draw a `Level` (room.ts painter, props.ts, scenery batches).

## Design decisions (proposed: confirm with Elaina before step 3)
1. **A LevelDoc is pure JSON data**, never code. It is converted into the existing `Level`, so the sim, bots, renderer and
   netcode stay unchanged.
2. **Pieces come from a fixed palette** of the existing building blocks (box with paint, ramp as stepped boxes for now,
   car/truck/tank/drum props, Vinish scenery ids, decor kinds). Users cannot import meshes. That keeps it safe and
   inside the art budget.
3. **Grid snap of 0.5 m, quarter-turn rotation only**, because collision is axis-aligned boxes. A free rotation would
   need OBB collision: park it.
4. **One validator in `src/core`**, used by the editor (live warnings), the loader and the server (reject on join).
5. **Storage: localStorage plus file export/import (.yeetlevel.json)** in the prototype. Sharing to a server is workshop work.
6. **Online: the host's LevelDoc is sent in the room handshake** (`options.customLevel`), validated and size-capped
   (for example 64 KB, 400 pieces). Quick Play public matchmaking excludes custom levels.

## Data format (pseudocode)
```
LevelDoc {
  format: "yeetlevel", version: 1,
  name (<=32 chars, sanitized), author (profile name),
  theme: "indoor" | "outdoor" | "island",   // sky/sun, water, default paint
  bounds: { halfX, halfZ, height },          // generated walls/floor + hidden far bounds
  water?: { y }, infiniteHp?: bool,
  pieces: [{ kind: PieceKind, x, y, z, quarter: 0..3, size?: {x,y,z}, paint? }],
  spawns: [{ x, y, z, yaw }],                // 2..8
  pickups: [{ weapon: WeaponId | "health", x, y, z }],   // must include 1 grenade, 1 health, 1 shield
  nav: [{ x, y, z }],                        // optional bot waypoints (doorways, lane mouths), <= 24
  startWeapons: WeaponId[]
}
PIECE_CATALOG: kind -> { footprint/size limits, toBoxes(piece): Box[], toScenery?/toDecor?, solid }
```
`docToLevel(doc): Level` is a pure function: catalog -> boxes, plus generated floor/walls from bounds, spawns ->
spawns/spawnYaws, `id: "custom"` (extend `LevelId`), deterministic `seed` from a hash of the doc.
Custom levels set `designedSupplies: true`: the author must place exactly one grenade, one health pack and one
shield, and the validator enforces the same rules as `levelById` (reuse `RARE_SPAWN_CLEARANCE` and the same clear-ground
test: extract that check from `levelById` into a shared exported function, don't copy it). Note `recommendedPlayers: 8`
triggers the per-spawn weapon auto-fill; decide whether custom levels opt out.

## Validator (`src/core/yeet/levelDoc.ts`, unit tested)
```
validateLevelDoc(json) -> { ok, doc?, errors[], warnings[] }
  schema/type checks, clamp+round to grid, reject unknown kinds/weapons/paints
  limits: pieces <= 400, spawns 2..8, pickups <= 40, bounds <= coliseum size, JSON <= 64 KB
  errors: spawn inside a solid / not standing on a floor / below water / outside bounds; pickup inside a solid
  warnings: spawn not reachable from spawn 0 (grid flood fill over walkable top surfaces with step/jump height
            from TUNING), spawns closer than 6 m, no pickups, too many boxes for the batching budget
```
The reachability check reuses the jump/step numbers from `tuning.ts`. Do not add new literals.

## Editor (`src/game/editor/`, new world)
```
EditorWorld (registered like ArenaWorld, entered via ?edit or main menu "Level Builder")
  fly camera (WASD + mouse, Q/E down/up; touch is out of scope for the prototype)
  ghost piece under the crosshair: ray vs arena (rayArena) + ground plane, snapped to grid
  palette panel (HTML shell screen): pieces / spawns / pickups / settings tabs
  actions: place (LMB), delete (RMB), rotate (R), raise/lower (wheel), pick piece under cursor (MMB),
           undo/redo (Ctrl+Z/Y, command stack), size handles for boxes (+/- keys per axis in prototype)
  live validator panel: errors red, warnings yellow, click to fly to the problem
  Test Play (T): docToLevel -> start ArenaWorld offline with the doc, Esc returns to the editor at the same camera
  Save/Load/Export/Import/New from template (copy an existing level: a docFromLevel(level) converter)
  debug toggle: ?editdebug shows box outlines + reachability heatmap; log channel "editor"
```
Files to keep small: `editorWorld.ts`, `editorCamera.ts`, `editorTools.ts` (place/delete/rotate commands),
`editorHistory.ts` (undo, pure: can live in core and be tested), `editorPanel.ts` (shell HTML), `levelStore.ts`.

## Wiring into play
- `matchSetup`/`levels.ts`: `levelById("custom:<localId>")` loads from levelStore -> docToLevel.
- Arenas menu: "My Levels" list (play vs bots, couch, host private room, edit, delete, export).
- Rooms: add optional `customLevel: LevelDoc` to room options; server/peer host validates on create, sends it in
  `joined`; the client calls docToLevel. Size cap enforced before parsing. Public directory rejects it.
- i18n strings in `data/i18n/en.json` and `fr.json`.

## Build order (each step ends with check + test passing)
0. Note the ROADMAP Parking-lot line "Level designer: browser editor, test-as-you-build, share by link, featured levels
   join Quick Play": this plan is its first part (sharing/featuring stay parked).
1. `levelDoc.ts`: types, catalog, `validateLevelDoc`, `docToLevel`, `docFromLevel`. Tests: round-trip every built-in
   level through docFromLevel -> docToLevel and compare the collision boxes; there is a golden invalid-doc list.
2. `editorHistory` (pure) + tests.
3. EditorWorld skeleton: camera, grid, place/delete boxes, Test Play. Smoke + screenshot `captures/progress/NN-editor-*.png`.
4. Full palette, spawns, pickups, validator panel, save/load/export/import.
5. My Levels menu + offline bots + couch.
6. Private online rooms with the doc in the handshake + a socket test (extend tools/test_quick_rotation.mjs style).
7. Docs: ARCHITECTURE.md (editor + LevelDoc), ADR "LevelDoc format and handshake transfer", ROADMAP, HANDOFF.

## Risks / open questions for Elaina
- Ramps: a stepped-box staircase now, or real slopes (needs slope collision in moveBody)? Proposal: steps now.
- Automatic supplies: resolved by upstream `designedSupplies` (author places them, validator checks). Open: opt custom
  8-player levels out of the per-spawn weapon auto-fill?
- Bots on custom maps: route with `Level.nav` + `botNav.ts`. The editor gets a nav-point tool; optionally auto-suggest
  points at doorways. Allow bots only when reachability passes.
- Performance: the box count limit needs measuring on the target GPU (only software rendering is verified so far).
- Touch editing: out of scope for the prototype.
