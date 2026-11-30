# Handoff prompt: campaign mockups (bosses, enemies, level design)

> Copy everything below the line into a new agent session on the Yeetpowder repo.

---

You are designing **mockups only** for Yeetpowder's story/tutorial campaign: bosses, enemies and level
layouts. Do not change game code in `src/`. The goal is a set of clickable pages Elaina can review,
mark up and approve before anything gets built.

## Read first
1. `CLAUDE.md`, `docs/HANDOFF.md` (top entries), `docs/GDD.md` (pillars, weapons, lore).
2. **`docs/STORY_CAMPAIGN.md`**. This is the design you are mocking up. Treat it as the source of truth.
3. Past mockups Elaina approved, for format and tone: `docs/mockups/menu-redesign.html`,
   `docs/mockups/hud/index.html`, `docs/mockups/grunge-styles.html`.
4. Weapon behaviour so attacks and counters stay true to the game: `src/core/yeet/tuning.ts`
   (Pea Pistol, Boomstick, Spin Doctor, Gatling Copter, grenades, Yeet Shield, healing, and the gunblades
   **Sakura** (slash-fire combos, dash slash), **Reaper** (flips, hook and drag, Yeetreap) and
   **Kaboomerax**, formerly the Rocket Axe (rocket jumps, grenade slash)).

## The campaign in brief
- **Tone:** post-apocalyptic steampunk, funny first. Brass, boilers, rivets and patched leather on old
  ruins, all lit by hot-pink yeetpowder glow. Grungy, not cartoony, to match the menus and HUD
  (worn stencils, cream text with pink only for danger). There is no dialogue: one narrator speaks
  short captions. It has to read for a 12-year-old. No gore.
- **Lore:** yeetpowder caused the fall of the old world. It was cheap and easy to make, so it spread
  everywhere, until everything kicked at once. **Smiths** (good) tamed it and forged the gunblades.
  **Stuffers** are raiders who cram it into taped-up scrap guns.
- **Player:** the Smith who invented the gunblades. Raiders stole the blueprints and threw the player
  down the deepest pit. The player climbs **up** to a Smith airship on the volcano summit, salvaging
  raider guns on the way.
- **Chapters (bottom to top):** 1 Frozen Vault (ice dungeon) → Sakura. 2 Magma Mines (lava caverns)
  → Reaper. 3 Jungle Ruins (jungle mountainside) → Kaboomerax. 4 Volcano → armour plus everything.
  The **mini boss** carries a raider copy of the chapter's gunblade and drops it. The rooms after the
  mini boss teach the blade, and the **chapter boss** can't be beaten without its moves.
- **Levels** are purpose-built, linear, platformer-style rooms. Each one teaches one move, and you pass
  it by doing the move, not by reading. Each room has a safe route and a faster skill route, and there
  is a checkpoint every room.
- **Biomes** must be reusable later as arena maps (ice rink, cavern, jungle ruins, volcano crater).

## Deliverables (in `docs/mockups/campaign/`)
1. **`index.html`**: a hub linking every page, with a status chip on each one (draft / needs Elaina / approved).
2. **Biome boards**, one per chapter: palette as swatches with hex codes, materials, 6–10 signature
   props and hazards, a mood sketch (SVG or CSS shapes are fine), and an "as an arena later" note.
   Check colour contrast with `python tools/access/colour_check.py pairs`.
3. **Enemy sheet**: 4–6 raider grunt types that grow across the chapters (e.g. pistol scav, shotgun
   bruiser, sniper on a perch, shield raider, steam-bike chaser, armoured heavy in ch. 4). For each one:
   silhouette, a three-line look brief, weapon, behaviour, how the player beats it with that chapter's
   skills, and its readable tell.
4. **Boss sheets**: the 4 mini bosses and the 4 chapter bosses plus the final boss, per
   `STORY_CAMPAIGN.md` (rename them if a better name fits the new setting, and list renames clearly).
   For each one: silhouette and look brief, arena sketch, phase list (attacks, 0.6 s pink tell, the
   counter, which taught move it tests), why the chapter's blade is required, and the funniest failure.
5. **Level layouts**: a side-view (and a top view where it helps) diagram of every room in Chapter 1,
   plus room lists for Chapters 2–4. Mark the safe route, the skill route (pink arrow), checkpoints,
   collectibles, hazards, and the jump/recoil distances the gap assumes. Check those distances against
   the real tuning numbers (jump peak, recoil per gun) and write down the numbers you used.
6. **Narrator script**: every caption line, in order, each 2 lines or fewer.

## Rules
- Original designs only, never another game's characters, maps or art.
- **Placeholders on purpose:** shapes, SVG, CSS, labelled boxes. Don't generate, buy or download art
  or audio unless Elaina asks after you've told her the mockups are deliberately crude. Log anything
  that enters the repo in `docs/ASSET_LOG.md`.
- Mockups must work at phone width (no sideways scrolling) and in both light and dark.
- Gameplay ideas that go beyond the doc go in a clearly marked "Ideas, not yet approved" section, not
  silently into the designs. Armour is a new system and needs an ADR before it gets built.
- Commit and push to your working branch in small commits (`docs/sop/SOP-05-git.md`). Don't push to `main`.
- **Stop for review** after the biome boards and Chapter 1 (enemies, mini boss, boss and room
  layouts). Show Elaina, take her notes, then do Chapters 2–4.
- End with a short note in `docs/HANDOFF.md`: what you made, what Elaina approved, and what's open.

Open questions to raise with Elaina: does the narrator need a name or voice, how scary can raiders
get, and is armour campaign-only or in Party mode too?
