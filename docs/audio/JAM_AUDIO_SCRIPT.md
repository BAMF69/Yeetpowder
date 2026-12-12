# Jam audio script: ElevenLabs batch before the close

> Written 2026-12-12 for the OpenGame jam entry (closes 2026-12-18; sounds on main by 2026-12-15). Nothing here is
> generated yet: BAMF69 approves the credit estimate first, then each part is generated, imported and auditioned.
> Everything is ElevenLabs output (paid plan, commercial use), logged in docs/ASSET_LOG.md when it lands.

| Part | What | Files | Machine-readable briefs |
|---|---|---|---|
| 1 | Sound effects: the shopping-list slots + explosions | 29 slots, 71 takes, ~70 s | `assets_src/audio/sfx/elevenlabs-jam/prompts.json` |
| 2 | Arena ambience loops | 5 loops, 2 takes each | section 2 below |
| 3 | Announcer: arena intros, mode intros, Yeet of the Match calls | 22 lines | section 3 below |
| 4 | Music stings and loops | 4 cues | section 4 below |

## 1. Sound effects

Briefs, take counts and target lengths are in `prompts.json`. They cover every slot of
[SOUND_SHOPPING_LIST.md](SOUND_SHOPPING_LIST.md) (S01 to S13, G01 to G07) as a generated alternative to the library
search, plus four the list does not have: the barrel and truck explosions (`kaboom`), the grenade blast and the
knockout sting (`ko`), which today are vinish.dev clips or code-made.

Rules carried over from the shopping list: punchy, clean, a bit playful, **never staticy**; prompts ask for real
foley and recordings, not synth sweeps or noise hisses. Two to four takes per slot so the best one can be picked by
ear and repeated sounds don't machine-gun.

Notes:
- `holster`, `draw`, `pump`, `standup`, `jump`, `land_heavy`, `wind_fall`, `splash` and `shark_bite` are new events:
  each needs an entry in `data/audio_events.json` and a play call in the game. `splash` and `shark_bite` are for Shark
  Island, where falling in and being eaten have no water sound today.
- Library candidates from the shopping list and generated takes can be auditioned side by side; whichever wins goes in.

## 2. Arena ambience loops

The `ambience` bus already exists (under SFX in the mixer) and nothing plays on it. One quiet bed per arena, looped,
low under the action. Target 20 s seamless loops, stereo, two takes each.

| Arena | Loop id | Prompt |
|---|---|---|
| The Yeet Coliseum | `amb_coliseum` | Seamless loop of a large open-air stone arena between rounds: a few hundred spectators murmuring and shuffling, occasional distant clap, a light breeze and crackling torch braziers. No speech you can understand, no announcer, no music. |
| Shark Island | `amb_island` | Seamless loop of a tropical island shore: gentle waves rolling onto sand, seagulls calling now and then, palm leaves rustling in a warm breeze, a wooden boat creaking at its mooring. No music, no voices. |
| Industrial Yard | `amb_industrial` | Seamless loop of a working industrial yard: low machinery hum, distant generators, an occasional metal clank and hiss of steam, wind through a chain-link fence. No alarms, no voices, no music. |
| Junkyard | `amb_junkyard` | Seamless loop of a scrap junkyard on a windy afternoon: creaking stacked metal, loose sheet metal rattling in gusts, a distant crow, faint far-off traffic. No voices, no music. |
| Sandbox (tutorial) | `amb_sandbox` | Seamless loop of a calm indoor training warehouse: soft air-conditioning hum, faint fluorescent light buzz, an occasional distant footstep echo. Quiet and neutral. No voices, no music. |

Wiring: start the arena's loop when the world loads, fade it in over 2 s, duck it under dialogue like music
(audioDirector already ducks the ambience bus), stop it on quit.

## 3. Announcer lines (Rex Thunder)

Same voice, model and chain as the existing 125 lines (`tools/audio/announcer_tts.py`, `announcer.py --pa --echo`).
Ids join `data/dialogue.json` as `announcer.<id>`; `_a`/`_b` variants are picked at random (pickVariant). Delivery
is HYPE unless marked.

### 3a. Arena intros: when a match loads, after "New map!" or in place of it

| Id | Line | Delivery |
|---|---|---|
| `map_coliseum_a` | Welcome to the Yeet Coliseum! The crowd wants blood. Mostly yours! | HYPE |
| `map_coliseum_b` | The Coliseum! Where legends are made, and launched! | HYPE |
| `map_island_a` | Shark Island! Mind the water. The sharks are hungry! | HYPE |
| `map_island_b` | Welcome to Shark Island! Fall in, and you're lunch! | SMUG |
| `map_industrial_a` | The Industrial Yard! Barrels, trucks, and bad decisions! | HYPE |
| `map_industrial_b` | Industrial Yard! Everything here explodes. Everything! | HYPE |
| `map_junkyard_a` | The Junkyard! One person's trash is another person's launch pad! | SMUG |
| `map_junkyard_b` | Welcome to the Junkyard! Watch your step, and your back! | HYPE |

### 3b. Mode intros: right before "Fight!" (one per match, skipped in the tutorial)

| Id | Line | Delivery |
|---|---|---|
| `mode_kills` | First to the score limit wins. Start yeeting! | HYPE |
| `mode_lives` | Lives on the line! Last one standing takes it all! | HYPE |
| `mode_timed` | The clock is ticking! Most knockouts wins! | HYPE |
| `mode_ringout` | Ring out! Knock them off the map! | HYPE |

### 3c. Yeet of the Match: over the final replay, between `yotm` and `yotm_outro`

Picked by what the replay shows (the replay already knows the flight distance and how the knockout happened).

| Id | Line | When | Delivery |
|---|---|---|---|
| `yotm_far_a` | Look at that distance! Somebody call air traffic control! | a long flight | HYPE |
| `yotm_far_b` | Is that a player or a satellite?! | a long flight | HYPE |
| `yotm_high_a` | That's not a jump, that's an orbit! | big height | HYPE |
| `yotm_blast_a` | Explosive! Absolutely explosive! | a barrel, truck or grenade | HYPE |
| `yotm_blast_b` | That's what we call a controlled demolition! | a barrel, truck or grenade | SMUG |
| `yotm_shark_a` | And the shark gets dinner! | eaten on Shark Island | SMUG |
| `yotm_bot_a` | Yeeted by a bot. We'll never speak of this again. | the victim was knocked out by a bot | SMUG |
| `yotm_any_a` | Frame it! Hang it in a museum! | any (fallback) | HYPE |
| `yotm_any_b` | Slow it down. Savor it. | any (fallback) | SMUG |
| `yotm_any_c` | That one's going in the highlight reel! | any (fallback) | HYPE |

Shared-screen rule still holds: these name no seat, so they are safe on couch and TV split views.

## 4. Music stings and loops (Eleven Music)

Same style as the shipped soundtrack (A-0031): surf-rock / spy-action with punchy drums, bright guitar and brass
stabs, 168 bpm family. Instrumental only.

| Cue | Id | Length | Brief |
|---|---|---|---|
| Victory fanfare | `sting_win` | 4 to 6 s | Triumphant surf-rock spy fanfare: snare roll into a big brass and twangy guitar hit, a quick rising lick and a final held chord. Instrumental, ends cleanly. |
| Defeat sting | `sting_lose` | 3 to 4 s | Comedic deflating spy-surf sting: a descending wah-wah brass line over a lazy guitar slide, ending on a muted bass note. Funny, not sad. Instrumental. |
| Results screen loop | `results_loop` | 30 s loop | Laid-back surf-spy groove for a scoreboard screen: walking bass, brushed drums, reverb guitar licks, light brass hits. Mid tempo, loops seamlessly, leaves room for the announcer. Instrumental. |
| Lobby loop | `lobby_loop` | 45 s loop | Upbeat but restrained surf-rock lobby music while players join: driving bass and drums, palm-muted guitar, occasional brass swell, building anticipation without peaking. Loops seamlessly. Instrumental. |

Wiring: `sting_win` / `sting_lose` on the result (per view on a personal screen; on a shared screen only the win sting),
`results_loop` under the results and Yeet of the Match, `lobby_loop` in the party lobby instead of the arena track.

## Budget and order

Download budget: the build is 48 MB against the 50 MB guideline. Effects are short MP3s (most replace WAVs, so the
effects folder may shrink). Five 20 s ambience loops at 96 kbps are about 1.2 MB; the two music loops about 0.9 MB;
the 22 lines about 0.4 MB. Losing takes are not shipped. If the total crosses 50 MB, the music loops go first.

Order (most heard first): part 1 priority 1 and 2 slots, part 2, part 3, part 1 priority 3 and 4, part 4.
