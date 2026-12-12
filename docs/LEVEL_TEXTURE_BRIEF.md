# Level texture brief: Junkyard and Coliseum

Written 2026-12-12 for an image-generation agent. BAMF69 rejected the code-painted textures from the first level pass
(`paint.ts` "sandstone", `groundDecals.ts`); these are the art slots to fill instead. Style references (attach all three):

- `docs/concept/level-moodboards/01-junkyard-scene.webp`: the target junkyard (dirt ground, tire tracks, pink stain at the crusher's foot, rusty stacks, yellow crane)
- `docs/concept/level-moodboards/02-coliseum-pieces-and-sand.webp`: sandstone blocks, stairs, curved bleachers, wall panel with arched niche and rusted plates, red banner, and bottom right the sand floor (scratched rings, pink stains)
- `docs/concept/level-moodboards/03-junkyard-pieces.webp`: press, crane, car stacks, skip, drum, container

## Setup (paste once, attach the three images)
```
I need game textures in the style of the attached images: stylised-realistic, painted, warm late-afternoon desert
palette, rust and dust, crisp detail. Each is a flat square seen exactly head on, filling the image edge to edge,
1024x1024. Even flat lighting: no cast shadows, no light direction, no glare, no perspective, no vignette. No text,
logos, characters or surrounding scene. Paint only the one surface I name each time.
```

## Rules for every texture
- **Tiling ones must tile seamlessly** (edges meet) and have no single obvious feature (a big crack, a lone stain) that
  shows up as a pattern when repeated. Image tools rarely manage this; on intake we offset-and-blend, so avoid a strong
  gradient across the image.
- **No tire tracks or pink stains baked into a tiling ground texture.** Those are separate decals (below), so they can
  be placed once, not repeated every few metres.
- **No tire tracks anywhere in the Coliseum.**
- Deliver `<name>_color` as 1024 px PNG. The game ships 512 px JPEG; keep sources in `assets_src/textures/`.
- Ground and fence also want `_normal` (OpenGL, +Y up) and `_roughness` (grey: white = rough) at the same size. If the
  tool cannot make them, say so: we derive them from the colour map (what the CC0 Poly Haven maps do today).

## A. Tiling surfaces

| Name | Level | Used for (today's code) | Repeats every | Maps |
|---|---|---|---|---|
| `junkyard_dirt` | Junkyard, Junkyard Party | The floor (`paint: "dirt"`, room.ts) and the land beyond the fence (surroundings.ts). Today: Poly Haven `sand` tinted `DIRT_TINT` | 8 m | color, normal, roughness |
| `junkyard_fence` | Junkyard, Junkyard Party | The 5 m perimeter fence (`paint: "rustSheet"`). Today: Poly Haven `corrugated` tinted rust | 2.8 m | color, normal, roughness |
| `coliseum_sand` | Coliseum | The arena floor, a 32 m radius disc (`paint: "sand"`) and the land outside the stadium (surroundings.ts) | 8 m | color, normal, roughness |
| `coliseum_sandstone` | Coliseum | The three tiers, four stairways, outer wall and eight cover blocks (`paint: "sandstone"`). Today: code-painted | 4 m | color, normal, roughness |

Prompts (paste one at a time):

`junkyard_dirt`
```
A seamlessly tiling patch of dry packed dirt, rusty tan-brown (#b08560 to #a8704a), seen from directly above: fine
grit, small pebbles, faint dry cracks, a few darker damp patches. Even all over. No tire tracks, footprints, stains,
plants or debris.
```
`junkyard_fence`
```
A seamlessly tiling patch of old corrugated metal sheet, vertical ridges, paint gone to rust: red-brown (#8a4a35)
with flaking dull-red and grey paint and orange rust streaks running downward. Even all over, no bolts, no edges, no
holes.
```
`coliseum_sand`
```
A seamlessly tiling patch of arena sand, warm golden-orange (#d9a85f), seen from directly above: fine grains, small
pebbles, soft wind ripples, a few darker patches. Even all over. No footprints, rings, tracks, stains or debris.
```
`coliseum_sandstone`
```
A seamlessly tiling wall of cut sandstone blocks in warm cream-yellow (#d8bd86): staggered courses, blocks about 2:1,
thin dark mortar lines, chipped corners, pitted surface, subtle cracks, slight grime in the joints. Four courses and
two blocks across. Blocks vary a little in tone. No arch, rivets, metal, text or banners.
```

## B. Decals (placed on the ground once; the game composites them over the dirt or sand)
Transparent backgrounds are hard for image tools, so we key them: ask for the background shown, and we convert it to
alpha on intake.

| Name | Level | What the game does with it | Sheet |
|---|---|---|---|
| `decal_tire_tracks` | Junkyard only | Placed as long strips: arcs, a donut round the crusher, straight truck passes | 4 sheets of 1024: a gentle arc, a tight drift loop, a straight twin-tyre run, a straight twin-tyre run with a swerve. Dark marks on **pure white** |
| `decal_pink_stain` | Both | One by each weapon pickup and a few scattered; the Coliseum has these but no tracks | 6 different splats on one 2048x1024 sheet (3x2), 0.8 to 3 m across in game. Pink on **pure black** |

`decal_tire_tracks` (repeat with "arc", "tight drift loop", "straight run", "straight run with a swerve")
```
Top-down view of two parallel truck tyre tracks pressed into dirt, running <arc / loop / straight / swerve> across
the image, dark brown (#3a2214) with a tread pattern and a soft lighter ridge of pushed-up dirt on both sides, worn
and broken in places. The track is seen from directly above on a pure white background. Nothing else in the image.
```
`decal_pink_stain`
```
Six separate top-down splats of bright pink powder (#ff5fa8) dusted over a surface: a soft glowing pool, a lumpy
core, thin streaks thrown outward and scattered droplets. Different shape each. Pure black background, nothing
else, no ground texture.
```

## C. Not textures yet: need new geometry in the game first
Only generate these once BAMF69 says to build the pieces. They are in the Coliseum mood board.

| Name | Level | Needs |
|---|---|---|
| `coliseum_rust_plate` | Coliseum | Riveted rust-steel trim along the foot of each tier (new strip geometry). Tiling, 2 m |
| `coliseum_brass_trim` | Coliseum | Worn brass edge on each tier lip (new geometry). Tiling, 1 m |
| `coliseum_wall_panel` | Coliseum | The sandstone wall with an arched niche and rust plates, as a non-tiling 2:1 panel hung on the outer wall |
| `coliseum_banner` | Coliseum | Red banner with the three-pillar mark, on a brass bar; a non-tiling 1:3 panel on a plane. Check it is BAMF69's own mark, not a real emblem |
| `junkyard_crusher_panel` | Junkyard | The central crusher block (today a plain corrugated box; the board shows a yellow hydraulic press). Better as a model than a texture |

## Reject if
Perspective or a visible side face; shadow or glare from one side; photo realism far from the boards; text; a border
or margin; colours far from the hex; a repeat-blotch on a tiling one; tire tracks or footprints in the Coliseum;
pink or tracks baked into any tiling surface.

## On intake (not the agent's job)
Make section A seamless, derive missing normal/roughness maps, downscale, key the decals to alpha, run `/asset-intake`
(tool, plan, date, prompt; AI disclosure SOP-04), then delete the `sandstone` painter in `paint.ts`, point
`terrainMaterials.ts` at the new names, and make `groundDecals.ts` place the decal sheets instead of drawing strokes.
Section A needs the Display > Textures High/Performance split decided first (the code paint stays as the Performance set
today; BAMF69 may prefer the shipped 512 px for everyone).
