# Operator bark script

> Short voice reactions for the playable operators. The line text lives in `data/operator_barks.json`;
> `tools/audio/barks_tts.py` voices it with ElevenLabs. The announcer has his own script (`ANNOUNCER_SCRIPT.md`).
> Status 2026-12-08: draft; gruff soldier is being auditioned. Nothing is wired into the game yet.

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
| `launched` | Yeeted by recoil or a blast, long airtime | Shared scream |
| `landing` | Hard landing or wall bonk | Shared grunt |
| `ko` | You knock someone out | Per voice |
| `ko_out` | You are knocked out | Shared cry |
| `spawn` | Spawn, or taunt | Per voice |
| `jump` | Jump take-off (`grunt_jump` in the animation grid) | Shared grunt |
| `standup` | Getting up (`grunt_standup`) | Shared groan |

Two takes each (`_a`, `_b`): 14 clips per voice, 84 for all six. A voice may override a shared line with its own.

## Playback rules (for the wiring step)
- A bark plays from its own player's split-screen pane.
- The announcer always wins.
- One cooldown per operator; `jump` plays only some of the time, or it will wear thin fast.
- Barks follow the voice volume slider.
