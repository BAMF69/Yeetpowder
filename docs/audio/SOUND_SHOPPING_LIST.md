# Sound shopping list

> For an agent to go and find sounds. Written 2026-12-12 from BAMF69's notes on branch `sound/gaps`. Nothing here is
> bought or generated yet. The game is a cartoon party first-person shooter ("yeet": you knock people flying), so the
> sounds should be **punchy, clean and a bit playful, never staticy**. BAMF69 dislikes filtered-noise "static sweeps"
> (our own synthesized jump, get-up, holster, draw and pump were rejected for that). Prefer **real recordings**.

## The brief (read this first)

**Job:** for each slot below, find **3 to 5 candidate sounds** BAMF69 can audition. Do not wire anything into the game.

**Where to look, in order:** itch.io free sound packs whose page states commercial use is allowed (like the footsteps
pack already used, A-0056), Freesound.org (filter: **CC0** first, then CC-BY), OpenGameArt.org (CC0), Kenney.nl (CC0),
Sonniss GDC game audio bundles (their royalty-free licence), Pixabay sound effects (read their licence page).

**Licence rules (the game ships commercially):**
- Allowed: CC0, public domain, CC-BY (needs a credit line), or an author's written statement allowing commercial use.
- Not allowed: CC-BY-NC, "personal use only", no licence stated, ripped from a game or film, AI-voice or music-library
  clips with unclear terms. **Unknown licence means it does not go in.**
- For every candidate record: title, author, URL, licence (quote the words), whether credit is required, duration, and
  whether the download needs a login or payment (do not pay or sign up: list it and stop).

**Format wanted:** the shortest clean version of the sound, mono is fine, Ogg or WAV. Say if a clip is stereo, over 2 s
(unless the slot says it is long), or has silence, music, voices or room noise baked in. Give 2 to 4 variations per slot
where the slot says "variants" (so a repeated sound does not machine-gun).

**Deliver as:** a table per slot (candidate, URL, author, licence, duration, notes on why it fits or not) in
`docs/audio/SOUND_CANDIDATES.md`, and the downloaded files in a **new, empty folder outside the repo**
(`C:\Users\Shane\Documents\Yeetpowder backups\Candidates\<slot-id>\`). Do not put them in `public/`. BAMF69 picks, then we
import with `tools/audio/` scripts and log them in `docs/ASSET_LOG.md`.

**Do not touch:** announcer lines (Rex), operator barks, music, and the sounds BAMF69 has not flagged.

**How the mix works (so candidates fit):** guns lead; body sounds sit well under them. The player's own footsteps play
about 7 dB under their file level, other players' by distance. So a candidate should be **clear but not loud**, with
no big peak spikes. Sounds used many times a second (Gatling, footsteps) need a very short, tight sound with
**3+ variants**.

---

## Part 1: sounds BAMF69 does not like (replace)

### S01 `krak`: Spin Doctor (sniper rifle) shot
- **Used for:** every shot of the scoped sniper rifle. It plays together with a real sniper recording (SnakeF8
  `gun_sniper`) under it, so the cartoon layer is the "krak" crack on top.
- **Wanted:** a sharp, dry rifle crack with a short tail; a little cartoon punch is fine, but not a synth zap.
- **Search terms:** `sniper rifle shot single`, `bolt action rifle shot close`, `rifle crack dry short tail`,
  `cartoon sniper shot`, `.308 rifle shot isolated`. **Avoid:** long outdoor echo, reload sounds, laser.
- **Variants:** 2. **Length:** under 1.2 s.

### S02 `brrt`: Gatling Copter, one bullet
- **Used for:** each round of the Gatling (about 10 per second, so it is retriggered constantly), layered over a real
  Gatling recording (`gun_copter`).
- **Wanted:** a tiny, tight "tk" shot that stacks into a rattle without turning to mush; or a **loop** of a minigun
  firing that can replace the stack (note it as a loop, with the loop point if clean).
- **Search terms:** `minigun single shot`, `machine gun single shot short`, `gatling gun burst loop`, `rotary cannon
  firing loop`, `automatic rifle single shot dry`. **Avoid:** long tails, echo, explosions.
- **Variants:** 3 singles, or 1 to 2 loops.  **Length:** singles under 0.15 s.

### S03 `thud`: body hits the ground
- **Used for:** a player or dummy falling, a knockout landing, a tumble ending, and now **every landing** (soft ones
  play it 12 dB down). Today it is a vinish.dev clip (`body_fall.ogg`, 1 s).
- **Wanted:** a heavy, dull body-on-ground thump with a quick decay (no gunshot or explosion character, no cloth
  swish). Soft and hard versions are welcome: a gentle "oof" landing and a big "WHUMP".
- **Search terms:** `body fall thud`, `person falling on ground impact`, `body drop dirt`, `landing impact heavy
  thump`, `hero landing impact`, `jump land thud foley`. **Avoid:** anything that sounds like a gunshot or a door slam.
- **Variants:** 3 soft + 3 hard.  **Length:** soft under 0.4 s, hard under 0.9 s.

### S04 `casing`: spent shell casing hits the floor
- **Used for:** after your own pistol or Spin Doctor shot, about a quarter second later, very quiet.
- **Search terms:** `bullet casing drop`, `shell casing bounce concrete`, `brass casing falling`, `9mm casing floor`.
- **Variants:** 3.  **Length:** under 0.5 s. A few bounces is good; a long metal ring is not.

### S05 `pin_pull`: grenade pin
- **Used for:** the moment you start cooking a grenade (Kaboomerax's launcher and the thrown grenade).
- **Search terms:** `grenade pin pull`, `grenade pin ring`, `pull pin click metal small`, `grenade arm`.
- **Variants:** 2 to 3.  **Length:** under 0.5 s. A small metallic "ting-click"; no spoon-fly-off needed.

### S06 `spin_up` and S07 `spin_down`: Gatling barrels
- **Used for:** the Gatling winding up before the first burst, and winding down after the last (one each per burst).
- **Wanted:** a mechanical motor or rotating-barrel whirr that rises or falls in pitch. Not a synth sweep.
- **Search terms:** `minigun spin up`, `minigun spin down`, `gatling gun wind up`, `rotary cannon spool up`,
  `electric motor start up whir`, `turbine spool up short`.
- **Length:** spin up 0.4 to 0.8 s, spin down 0.6 to 1.0 s. Should start and end clean (they play on their own).

### S08 `shield_block`: bullet hits the Yeet Shield
- **Used for:** whenever a bullet hits a player who is blocking with the shield. Everyone nearby hears it.
- **Wanted:** a short metal or plastic "tang" or "clank" (riot shield or car door feel), satisfying, not harsh.
- **Search terms:** `bullet impact metal shield`, `riot shield hit`, `bullet ricochet short`, `metal ping impact
  small`, `cartoon boing metal hit`. **Avoid:** long ringing, whine ricochets.
- **Variants:** 3.  **Length:** under 0.5 s.

### S09 `step_metal`: footsteps on metal (catwalks, scrap)
- **Used for:** running on the metal catwalks of the Industrial Yard and the scrap stacks of the Junkyard. Today the
  Tiles clips from Dryoma's pack stand in (the pack has no metal).
- **Search terms:** `footsteps metal catwalk`, `footstep metal grate single`, `footstep metal stairs`, `boots on
  metal floor single step`, `steel plate footstep`. **Want single steps**, not walking loops (a loop can be cut up if
  that is all there is: say so).
- **Variants:** 4 or more, all similar loudness.  **Length:** under 0.4 s each.

### S10 `crowd_*`: arena crowd reactions (three sounds)
- **Used for:** the coliseum-style crowd: `crowd_aww` when you get knocked out, `crowd_cheer` for kills and big
  moments, `crowd_ooh` for a big airborne yeet. Today they are code-made placeholders.
- **Wanted:** real stadium or sports-arena crowd, medium size (a few hundred, not a full stadium roar), with no
  speech, no announcer, no music, no whistle. Each should be a clean one-shot.
  - **cheer:** short burst of cheering and clapping, 1.5 to 3 s, ends naturally.
  - **ooh:** a rising "oooooh" of a crowd watching something impressive, 1 to 2 s.
  - **aww:** a sympathetic crowd "awwww" or groan, 1 to 2 s.
- **Search terms:** `crowd cheer short`, `crowd applause burst`, `stadium crowd ooh`, `crowd oooh reaction`, `crowd
  aww disappointed`, `crowd groan`, `sports crowd reaction`, `audience reaction pack`.
- **Variants:** 2 each.

### S11 `fizz`: the pink "yeetpowder" puff on every shot
- **Used for:** under every gunshot, a soft magical powder burst (the game's bullets are pink powder). Quiet, short,
  heard dozens of times a minute, so it must not be annoying.
- **Wanted:** a soft "pff" / "poof" / sparkly puff of powder or compressed air; cartoon-friendly, not a hiss of static.
- **Search terms:** `powder puff`, `poof magic dust`, `flour puff impact`, `cartoon poof smoke`, `air puff short`,
  `confetti cannon pop`, `spray burst short`, `fairy dust whoosh short`. **Avoid:** white-noise hiss, long tails.
- **Variants:** 4 or more.  **Length:** under 0.4 s.

### S12 `low_health`: low health warning
- **Used for:** repeating while your health is critical.
- **Wanted:** a clear but not irritating warning pulse, a heartbeat or a soft two-tone alert; it repeats every second
  or so for a long time, so it must not grate. Not a harsh beep.
- **Search terms:** `heartbeat single beat`, `low health warning heartbeat`, `alarm soft pulse`, `warning beep
  gentle game`, `heartbeat thump pair`.
- **Length:** one pulse under 1 s (we repeat it); say if it is a loop.

### S13 weapon switch: `holster` and `draw` (currently the old `click`)
- **Used for:** changing weapon. One sound as the old gun goes away and one as the new one comes up, a beat apart
  (or one combined sound under 0.4 s). Covers pistol, shotgun, sniper, Gatling, rocket launcher, blades, shield.
- **Wanted:** **real gear foley**: leather holster slide, gun being slung, a rifle being shouldered, a weapon
  being picked up. A light "shk-clack", not a noise swoosh.
- **Search terms:** `holster gun leather`, `gun draw holster`, `pistol holster click`, `rifle sling shoulder`, `weapon
  equip`, `weapon switch foley`, `gun pick up handle`, `swap weapon sound game`.
- **Variants:** 3 each. **Length:** under 0.4 s each.

---

## Part 2: gaps (nothing good plays today)

### G01 `pump`: shotgun pump / rack
- **Used for:** about 0.4 s after you fire the Boomstick, one real pump-action "ka-chk".
- **Search terms:** `shotgun pump`, `pump action shotgun rack`, `shotgun cock`, `12 gauge pump chambering`.
- **Variants:** 2.  **Length:** under 0.8 s. A real recording (our synthesized one was rejected).

### G02 `standup`: getting up after a tumble
- **Used for:** the moment a player gets up from lying on the ground. Cloth and gear shuffling, a little effort.
  The operator voices already grunt, so this is the body: **real fabric and gear movement**, no breath or voice.
- **Search terms:** `cloth rustle movement`, `clothing movement foley`, `get up from ground foley`, `fabric
  shuffle`, `gear rustle tactical`, `stand up cloth`. **Avoid:** voices, breathing.
- **Variants:** 2 to 3.  **Length:** 0.3 to 0.8 s.

### G03 `jump`: take-off scuff (optional)
- **Used for:** the jump. The operator already grunts, so this is the foot push-off. Only worth having if it is a
  **real** short shoe-on-ground push or cloth snap; skip it if the candidates are not clearly good.
- **Search terms:** `jump take off foley`, `jump foot push off ground`, `shoe scuff short`, `jump up foley`.
- **Variants:** 2.  **Length:** under 0.3 s.

### G04 `land`: soft landing and `land_heavy`: hero landing
- **Used for:** a normal landing after a hop (soft), and a big fall or the superhero-style hero landing (heavy).
  Today both reuse the body-fall `thud` (see S03). If S03 finds a good soft/hard set, this is covered; otherwise:
- **Search terms:** `jump land foley`, `land on dirt boots`, `superhero landing impact`, `hard landing thump`.
- **Variants:** 3 soft, 2 heavy.  **Length:** soft under 0.4 s, heavy under 1 s.

### G05 `step_*`: more footstep surfaces
- **Used for:** the arenas: Shark Island (sand), Coliseum (sand), Industrial Yard (concrete, metal catwalks),
  Junkyard (dirt and scrap). Dryoma's pack covers dirt, concrete (Floor) and a stand-in for metal. If a better
  **sand** (beach sand, soft crunch) or **scrap metal** (junk, rubble) set exists, list it.
- **Search terms:** `footsteps sand beach single`, `footstep sand`, `footsteps gravel scrap`, `footsteps rubble`,
  `footstep dirt dry`. Same format as S09: single steps, 4+ variants.

### G06 `wind_fall`: wind while falling or flying far (optional)
- **Used for:** a long fall or a long launch (the existing `whistle` covers the "flying through the air" cartoon
  sound; this would add rushing air for big drops).
- **Search terms:** `wind rushing past loop`, `falling wind whoosh`, `skydive wind loop`, `wind gust close`.
- **Length:** 2 to 4 s, loopable. Low priority.

### G07 water and shark sounds (not audited, check first)
- **Used for:** Shark Island has swimming and a shark that bites (`swimT`, `sharkApproach` in the sim). Nobody has
  checked whether those have sounds. Before searching, an agent should grep `data/audio_events.json` and the world
  code for splash or shark sounds. If missing: `splash into water`, `swimming paddling`, `shark attack bite cartoon`.

---

## Priority

1. **S09 metal footsteps, S03 thud / landings, S13 holster and draw, G01 pump, G02 stand-up** (movement and weapon
   feel, the things players hear constantly).
2. **S01 krak, S02 brrt, S06 and S07 spin, S08 shield block, S11 fizz** (the gun mix).
3. **S10 crowd, S12 low health** (placeholders, heard less often).
4. **S04 casing, S05 pin pull, G03 to G07** (small details).

Close date: BAMF69's jam entry closes **2026-12-18**, and sounds should be on main by **2026-12-15**, so candidates are
needed by about **2026-12-13**.
