# Operator bark script

> Short voice reactions for the playable operators. The line text lives in `data/operator_barks.json`;
> `tools/audio/barks_tts.py` voices it with ElevenLabs. The announcer has his own script (`ANNOUNCER_SCRIPT.md`).
> Status 2026-12-08: tactical (voice "Vane") is in the game for a listening trial; no other voice is generated yet.
> Its trial takes are the gruff soldier lines it was auditioned with: before release, redo `ko_a ko_b spawn_a
> spawn_b landing_b ko_out_b standup_b`, plus the lighter `launched_a launched_b ko_out_a` and the new
> `tumble_a tumble_b` (jump grunts stand in for those until then) with the tactical lines (`barks_tts.py --voice tactical --only ... --force`).

## Voices

Similar operators share one recording set. `pitch` in the data file is the playback rate that tells them apart
(keep it within about 10%: it changes the length too).

| Voice | Operators | Voice design brief |
|---|---|---|
| `tactical` | Vanguard, Ember, Riptide, Spectre, Tactical Operator | Adult, 30s, neutral American, crisp and composed, clipped radio-trained delivery |
| `gruff` | Soldier, Camo Soldier, Field Survivor, Black Ops | Man, 40s to 50s, gravelly, tired sergeant, dry and grumbling, big chesty grunts |
| `widow` | Black Widow | Woman, 30s, low and cool, unhurried, dry amusement, sharp effort sounds |
| `viking` | Viking | Man, huge booming chest voice, Nordic colour, laughs mid-fight |
| `martial` | Ninja, Samurai | Quiet, controlled, short breathy efforts (Ninja pitched up, Samurai down) |
| `oddball` | Alien, Robot | Neutral, precise, oddly polite; Alien gets a warble, Robot a metallic filter in code |

## Bark types

| Id | When it plays | Words |
|---|---|---|
| `launched` | Yeeted by recoil or a blast | Shared yelp, light and amused, never a real scream |
| `tumble` | Every half second or so while flung or tumbling | Shared comic grunt |
| `landing` | Hard landing or wall bonk | Shared grunt |
| `ko` | You knock someone out | Per voice |
| `ko_out` | You are knocked out | Shared cry |
| `spawn` | Spawn, or taunt | Per voice |
| `jump` | Jump take-off (`grunt_jump` in the animation grid) | Shared grunt |
| `standup` | Getting up (`grunt_standup`) | Shared groan |

Two takes each (`_a`, `_b`): 16 clips per voice, 96 for all six. A voice may override a shared line with its own.

## Playback rules
How often they play is `playback` in `data/operator_barks.json`. `?barks=off` mutes them; `?barks=all` lifts every
limit to hear each one. After adding takes: `python tools/audio/barks_import.py <voice>`, then set `recorded`.

- One bark at a time, with a pause after it; a more important one may cut in. Each player has a cooldown.
- Your own players: every kind, most only some of the time. Others: launches and knockouts, quieter with distance.
- The announcer goes first. Knockout and spawn lines wait for him; your own knockout cry does not.
- Barks follow the voice volume slider and do not duck the music.
