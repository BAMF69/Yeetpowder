# Announcer script

> Voice lines for the Yeetpowder announcer. Recording script for a voice actor or a TTS tool (`/gen-brief` writes the
> prompt; log takes in `docs/ASSET_LOG.md` and `docs/BRIEFS.md` Prompt Library).
> Status (2026-11-30): voiced with ElevenLabs (Rex Thunder, tools/audio/announcer_tts.py) and wired: section 1 (title card says "Welcome to... YEETPOWDER!"), section 3 and 4 except the countdown, sudden death and the generic bank; see data/dialogue.json for the ids. Lines marked **NOW** match something already in
> the game (a stamp, a screen); **LATER** lines are for features we may add.

## Voice brief
Arena-show announcer with a grungy edge: big, gravelly, a little unhinged, having the time of their life. Think
monster-truck rally meets a late-night wrestling broadcast, never a real person. Loud but clear: every line must read
in under 1.5 s over gunfire. Dry recording (no reverb, no music); the game adds a light arena reverb.

**Delivery tags:** `HYPE` shouted, `PUNCH` short and hard, `SMUG` low and amused, `DRAWL` stretched out, `DEADPAN`
flat, comic.
**Takes:** record 3 takes per line; files `ann_<id>_<take>.ogg`, e.g. `ann_yeet_1.ogg`. Trim tight, peak -1 dBFS.
**Variants:** lines with `/` alternatives are separate files (`ann_yeet_a`, `ann_yeet_b` ...); the game picks one at
random so repeats do not grate.

## 1. Title and menus
| ID | Line | Delivery | Trigger | Status |
|---|---|---|---|---|
| title | "YEETPOWDER!" | HYPE, hold the "EEE" | title screen appears | NOW |
| title_alt | "Yeet... POWDER!" | DRAWL into PUNCH | title, 1 in 4 | NOW |
| tagline | "Recoil. Launch. Repeat." | PUNCH, a beat between words | under the title, after `title` | NOW |
| menu_play | "Let's go!" / "Lock and load!" | HYPE | Play pressed | LATER |
| loading | "Loading the cannons..." / "Strap in." | SMUG | loading screen | LATER |

## 2. Stamps (one line per HUD stamp in the game today)
| ID | Line | Delivery | Trigger (code) | Status |
|---|---|---|---|---|
| yeet | "YEET!" / "YEEEET!" | HYPE | big launch, `hud.pop("YEET!")` | NOW |
| bonk | "BONK!" | PUNCH, cartoon | wall-bonk stun | NOW |
| kaboom | "KABOOM!" | HYPE | explosion knockout | NOW |
| whoa | "Whoa!" / "Whoa-ho-ho!" | DRAWL, amused | wild tumble | NOW |
| knockout | "KNOCKOUT!" | HYPE | knockout | NOW |
| overyeated | "Over-YEATED!" | DEADPAN then PUNCH | copter overheats | NOW |
| blam | "BLAM!" | PUNCH | Boomstick shot stamp | NOW (optional; may clutter) |
| krak | "KRAK!" | PUNCH | sniper / reaper shot stamp | NOW (optional) |
| shield_block | "Blocked!" / "Denied!" | SMUG | shield block | NOW |
| hero_landing | "Hero landing!" | DRAWL, mock-impressed | landing from a big height | NOW |
| shark | "Eaten by a shark!" / "Shark snack!" | DEADPAN | shark knockout, Shark Island | NOW |
| hooked | "HOOKED!" | PUNCH | reaper hook lands | NOW |
| reap | "REAP!" | PUNCH, low | reaper hit | NOW |
| yeetreap | "YEET-REAP!" | HYPE | reaper launch knockout | NOW |
| ultraslash | "ULTRA-SLASH!" | HYPE | Sakura ultra | NOW |
| grenade_slash | "Grenade slash!" | HYPE, impressed | slashing a grenade | NOW |
| finisher | "FINISHER!" | HYPE, low and heavy | finisher | NOW |
| combo_2 / _3 / _4 / _5 | "Two!" "Three!" "Four!" "FIVE!" | rising pitch each step | Sakura combo `x2..x5` | NOW |
| copter_yeat | "Copter YEAT!" | HYPE | first Gatling Copter launch of a life (HUD label) | LATER |

## 2b. Killstreaks (src/core/killStreak.ts)
Knockouts in a row without being knocked out. Each count has two alternates, picked at random; Rex says what the
stamp says.
| ID | Line | Delivery | Trigger | Status |
|---|---|---|---|---|
| streak_2_a / _b | "Two in a row!" / "Double yeet!" | HYPE | 2 in a row | NOW |
| streak_3_a / _b | "Hat trick!" / "On a roll!" | HYPE | 3 in a row | NOW |
| streak_4_a / _b | "Quad KO!" / "Four on the floor!" | HYPE | 4 in a row | NOW |
| streak_5_a / _b | "RAMPAGE!" / "FRENZY!" | HYPE | 5 in a row | NOW |
| streak_7_a / _b | "UNSTOPPABLE!" / "CARNAGE!" | HYPE | 7 in a row | NOW |
| streak_10_a / _b | "YEET MASTER!" / "YEET GOD!" | HYPE | 10 in a row, then every 5 | NOW |

## 3. Match flow
| ID | Line | Delivery | Trigger | Status |
|---|---|---|---|---|
| ready | "Get ready..." | SMUG, building | round countdown | LATER |
| count_3 / _2 / _1 | "Three." "Two." "One." | PUNCH | countdown | LATER |
| fight | "YEET!" / "FIGHT!" | HYPE | round start | LATER |
| respawn_ready | "Back in!" / "Spawn ready." | PUNCH | SPAWN unlocks (10 s) | NOW |
| one_minute | "One minute left!" | HYPE | timer 60 s | LATER |
| ten_seconds | "Ten seconds!" | HYPE | timer 10 s | LATER |
| last_life | "Last life!" | SMUG | player on final life (limited lives) | LATER |
| sudden_death | "Sudden death!" | HYPE | tie at timer end | LATER |
| match_point | "Match point!" | HYPE | one kill from the target | LATER |
| time | "TIME!" | PUNCH | timer runs out | LATER |

## 4b. Couch party: the shared screen (voiced 2026-12-04, Rex Thunder via announcer_tts.py)
Couch and TV split views share one speaker, so Rex names the **seat** ("Player two ..."), never a personal stamp
nobody can place. Wired in `ArenaWorld.sharedVoice()` from `sharedCues()` (src/core/announcerCues.ts): every id below
has a trigger and is voiced. One line at a time; lead calls at most every 8 s; a
queued line older than 3 s is dropped. Results stay with the replay (`player_wins_N`).

Already voiced and now also spoken on the shared screen: `fight`, `one_minute`, `ten_seconds`, `match_point`.

| ID | Line | Delivery | Trigger | Status |
|---|---|---|---|---|
| lead_1 .. lead_8 | "Player one takes the lead!" ... "Player eight takes the lead!" | HYPE | a new sole leader on knockouts (kills, ring-out) | NOW |
| comeback | "COMEBACK!" / "Never count them out!" | HYPE | the new leader was once 3+ knockouts behind | NOW |
| bot_lead | "A BOT is winning. Let that sink in." / "Beaten by a toaster!" / "The robots are taking over!" / "Humans? Anyone?" / "Unplug it! UNPLUG IT!" | SMUG (the last one HYPE) | a bot becomes the sole leader (replaces the seat call and the comeback) | NOW |
| last_life_1 .. last_life_8 | "Player one, last life!" ... | SMUG | a seat down to its last life (limited lives) | NOW |
| player_joined | "New challenger!" / "Fresh meat on the couch!" | HYPE | a phone or pad joins mid-match | NOW |
| player_left | "Rage quit!" / "And they're gone." | SMUG | a seat leaves mid-match | NOW |

16 seat files + 11 variants = 27 lines. Variants are `_a` / `_b` files (comeback_a, comeback_b ...).
Questions for BAMF69: the wording; "fresh meat" tone; whether bots leaving should ever trigger `player_left`
(today it follows any seat leaving, bots included).

## 4. Results and Yeet of the match
| ID | Line | Delivery | Trigger | Status |
|---|---|---|---|---|
| you_win | "YOU WIN!" / "Winner winner!" | HYPE | results, local player first | NOW |
| you_lose | "You lose." / "Better luck next yeet." | DEADPAN / SMUG | results, not first | NOW |
| draw | "It's a draw!" | DEADPAN | tied result | LATER |
| player_wins | "Player one wins!" ... "Player eight wins!" | HYPE | couch / TV results (8 files) | NOW |
| flawless | "FLAWLESS!" | HYPE | won without being knocked out | LATER |
| yotm | "Yeet of the match!" | HYPE, drawn out | replay starts | NOW |
| yotm_alt | "And now... the YEET of the MATCH!" | DRAWL into HYPE | replay, 1 in 3 | NOW |
| yotm_outro | "Beautiful. Just beautiful." / "Look at 'em fly!" | SMUG | replay ends | NOW |
| rematch | "Rematch!" / "Again!" | HYPE | rematch pressed | NOW |
| new_map | "New map!" | PUNCH | quick-play rotation | NOW |

## 5. Generic FPS (bank for later)
### Multi-kills (knockouts within ~4 s)
| ID | Line | Delivery |
|---|---|---|
| double | "Double yeet!" | HYPE |
| triple | "Triple yeet!" | HYPE, higher |
| quad | "Quad yeet!" | HYPE, higher |
| multi | "MULTI-YEET!" | HYPE |
| mega | "MEGA-YEET!" | HYPE, peak |
| ultra | "ULTRA... YEEEET!" | DRAWL into HYPE |

### Streaks (knockouts without being knocked out)
| ID | Line | Delivery |
|---|---|---|
| streak_3 | "Killing spree!" / "On a roll!" | HYPE |
| streak_5 | "Rampage!" | HYPE |
| streak_7 | "Dominating!" | HYPE |
| streak_10 | "Unstoppable!" | HYPE |
| streak_15 | "Godlike!" | HYPE, peak |
| streak_20 | "Somebody stop them!" | HYPE, panicked |
| streak_end | "Streak ended!" / "Shut down!" | SMUG |

### Moments
| ID | Line | Delivery |
|---|---|---|
| first_blood | "First blood!" / "First yeet!" | HYPE |
| headshot | "Headshot!" | PUNCH |
| airshot | "Air shot!" / "Out of the sky!" | HYPE |
| revenge | "Revenge!" / "Payback!" | SMUG |
| comeback | "What a comeback!" | HYPE |
| ring_out | "Ring out!" / "Out of the arena!" | HYPE |
| self_yeet | "Self-yeet!" / "Oops." | DEADPAN |
| environmental | "Watch your step!" | SMUG |
| long_shot | "Long shot!" | impressed |
| lead_taken | "You've taken the lead!" | HYPE |
| lead_lost | "You've lost the lead!" | DEADPAN |
| tied | "Tied for the lead!" | PUNCH |

### Pickups and gear
| ID | Line | Delivery |
|---|---|---|
| pick_boomstick | "Boomstick!" | PUNCH |
| pick_spin_doctor | "Spin Doctor!" | SMUG |
| pick_gatling | "Gatling Copter!" | HYPE |
| pick_grenade | "Grenade!" | PUNCH |
| pick_health | "Patched up!" | SMUG |
| pick_shield | "Shield up!" | PUNCH |
| reload_taunt | "Reload, reload!" | DEADPAN |

### Party and couch
| ID | Line | Delivery |
|---|---|---|
| player_joined | "New challenger!" | HYPE |
| player_left | "Rage quit!" / "And they're gone." | SMUG |
| all_ready | "Everybody's in!" | HYPE |
| bots_in | "Bots deployed." | DEADPAN |

## Notes for wiring (later)
- Priority (built 2026-12-08; ranks and timings in `data/announcer_priority.json`): match flow and results >
  killstreaks > signature moves > headshot and bashed > knockouts > flavour and couch commentary. One line at a time;
  events of the same moment get only the highest. A higher line cuts a lower one (match lines wait instead).
- Captions: every line needs a caption entry (SOP-20); the IDs above are the caption keys (`ann.<id>`).
- Settings: an "Announcer" volume slider and an on/off toggle (SOP-19).
- Split views (couch/TV): only results, match-flow and seat lines (section 4b) are spoken; personal stamps are skipped.
