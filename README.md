# Yeetpowder

**A silly first-person party shooter where every gun's recoil throws you across the map.**
Play in a browser, no download and no account.

**[Play it now](https://bamf69.github.io/Yeetpowder/)**: press any key on the title and you drop straight into a live
Quick Play match as a spectator. Press **JOIN** when you are ready to fight.

![Pressing a key on the title drops you into a live match; JOIN takes a seat](docs/media/drop-in.gif)

| | |
|---|---|
| ![The join screen over a live match](docs/media/02-join-screen.png) | ![First person in the Junkyard](docs/media/03-playing.png) |
| ![Four-player couch split screen in the Yeet Coliseum](docs/media/04-couch.png) | ![The Junkyard Party map from above](docs/media/05-junkyard-overview.png) |

![Recoil is movement: the Boomstick launches you, the Gatling Copter lifts you](docs/media/gameplay-tour.gif)

## What it is

- **Every shot is a move.** Pistols nudge, the Boomstick launches you, the Spin Doctor spins you, the Gatling Copter
  flies you. Two gunblades (the Reaper's Kick scythe and the Six-Shot Sakura), the Rocket Axe, grenades and the Yeet
  Shield round out the arsenal.
- **Funny first.** Getting blasted into a wall by your own shotgun is a highlight. Wall bonks, tumbles, shark
  attacks and a slow-motion "Yeet of the match" replay.
- **Instant play.** The landing page loads the game and watches a match while you read the title, so the first key
  press puts you in the action. Eight-player Quick Play with bots filling empty seats, private rooms by code or QR,
  2 to 4 player couch split screen, and spectating.
- **Fifteen operators.** Pick one on the join screen or in the menu; your first-person hands and legs match it.

## Play

- **Online:** [bamf69.github.io/Yeetpowder](https://bamf69.github.io/Yeetpowder/). Without a match server the
  browser hosts the Quick Play room itself, and friends join it by its code or QR.
- **Controls:** WASD to move, mouse to aim, left click to fire, right click to aim down sights, Space to jump,
  1 to 0 for weapons, R to reload, F to slash, V to heal, Tab for scores. Gamepads and touch work too.

## Run it locally

Needs Node.js 22.12 or newer and Python 3.

```
python tools/dev.py setup     # install dependencies
python tools/dev.py run       # start the game
python tools/dev.py check     # type check and shader compile
python tools/dev.py test      # unit tests
npm run duel                  # the match server plus the game, for online rooms on your network
```

Engine notes and setup details: [`docs/ENGINE.md`](docs/ENGINE.md). Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

### Dev tools (dev server only)

- **Animation Lab** at `/animation-lab.html` or in `/workspace.html`: preview the game's first- and third-person
  moves on different operators and weapons. Use **In game** for playable moves and **Needs animation** to review
  gaps, candidate clips, and game fallbacks. **Imported** loads local `.glb` exports for preview and fitting.
  [Fit review and Meshy briefs](docs/ANIMATION_LAB_AUDIT.md)
- **Grip editors:** `?play&art-preview=approved&grip-editor=first-person` (or `third-person`).
- **Reticle Editor** at `/workspace.html#reticle` or `/reticle-editor.html` previews per-weapon hip-fire and scoped
  reticles. Scope frames have their own position, size, and rotation. Edits apply to the dev game in the same
  browser, and can be backed up or transferred as JSON.

## Game details

- **Quick Play** always uses eight combatants. Vacant seats are easy/medium bots; humans replace bots when they
  join and bots return when humans leave. If online matchmaking is unavailable, it starts an explicitly labelled
  offline match with seven bots.
- **Make a Room** selects arena, 2–8 combatants, bot fill and visibility. Modes: kill-target Deathmatch, limited
  lives (last player standing), Timed (highest score, ties allowed), and Ring Out (unlimited HP, water knockouts).
  Ring Out uses Shark Island. Public Quick Play rooms need eight seats with bot fill; elimination rooms are private.
- **Join a Room** accepts a code; the in-game **Invite** button provides a link and QR code. The authority's map
  and rules are loaded before joining play. The owner can start a rematch after results.
- **Voice chat** is available to seated players in public and private online rooms. From the room lobby, match, or pause menu,
  open **Voice Chat** and choose **Enable voice**. Hold **T** or the on-screen **Hold to talk** button, which stays
  available during touch play. **Microphone live** appears while transmitting. Change the key or choose an optional
  thumb button in **Settings → Controls**. If your browser handles the thumb button as Back, map it to your
  push-to-talk key in your mouse software. Microphone access requires HTTPS or localhost.
- **Make** offers Same device, Local network, and Online rooms. For LAN play, run `npm run duel` on the host and open the address it prints. Enable **Host a shared screen** to show up to four room seats locally.
- **Join** offers Player, Phone controller, and Spectator. Use the invite link or enter the room code on the host's LAN page. Players can update their controls and screen destination during play.
- **Sandbox** and **Tutorial** can be hosted from Make. Sandbox offers an invincibility toggle.
- A static web build alone cannot discover public
  rooms; the backend and secure `/duel-ws` route must also be hosted for internet matchmaking. Private invitations
  retain the browser-hosted fallback.

Developer checks: `?quick&offline` starts the deterministic offline fallback; `?make-room` opens setup.
After a production build, `node tools/test_party_network.mjs` and `node tools/test_party_browser.mjs` exercise a
running room server. See `docs/adr/0005-party-matchmaking-and-room-rules.md`.

**Couch Mode** supports 2–4 split-screen players: keyboard/mouse for Player 1 and gamepads for the others, or
gamepads for everyone. Choose a map, rules and bot fill. Standard gamepads use left stick to move, right stick
to look, RT to fire, LT to aim, A to jump, X to reload, Y to slash, bumpers to change weapon and left-stick click
to sprint. Two players split horizontally; three/four use a four-quadrant layout.

**The Yeet Coliseum** is a large circular, open-air arena with three raised perimeter rings and stairways.
**Spectate a Room** watches by code without taking a combatant seat, with player switching and an overview.
At the end of configured room and couch matches, **Yeet of the match** replays the highest-speed moment;
skip it or watch again from the results. Speed now reads **yeters per second** (same numerical scale).
Developer entry points: `?couch`, `?play&couch=2` (also 3/4), `?play&level=coliseum&mapview`,
`?online=1&room=ABCD&spectate`. Design and limits: `docs/adr/0006-couch-spectators-and-highlights.md`.

Playtest improvements: **Player & Operator** saves your name and one of four operator color variants, shared with
the room. **Arenas → Choose opponent count & rules** starts a local match against 1–7 bots. Hold **Tab** for scores.
Public Quick Play results count down 30 seconds to a new map, or use **Next match · new map** immediately.
Highlights now need a credited knockout in the recorded moment and begin with a two-second frozen winner orbit,
showing the winner's name and score.

Green health packs refill three carried uses. **V**, touch **HEAL**, or gamepad **D-pad Up** applies one use for
three seconds, restoring full health; damage does not interrupt it, and a ten-second cooldown follows. Map packs
return after 12 seconds. Death restores starter gear with no dropped equipment. Weapon pickups return after six
seconds. The **Yeet Shield** (slot **0**) sits in the left hand with a hip-fired Pea Pistol. It blocks frontal bullets
and halves frontal knockback and blast damage. Aim holds the shield in both hands, holsters the pistol and prevents
all frontal explosion damage while you look through its viewport. Rear attacks remain dangerous. Aimed grenades show a static-world
trajectory and predicted blast area. Grenade blasts and the shotgun cone are wider. Shark attacks have a two-second
visible approach before the victim disappears. Respawns choose varied, unoccupied starting points.

## For contributors and testers
1. Read `docs/ENGINE.md` for setup.
2. Run `python tools/dev.py doctor` (or `python tools/doctor.py`) to verify your environment.
3. Known problems and fixes: `docs/TROUBLESHOOTING.md`.
4. How we work: `docs/sop/`.

## Working with Claude Code
This repo is set up for Claude Code. Open it in the repo root and run `claude`.
- `CLAUDE.md` is loaded automatically. Skills in `.claude/skills/`, subagents in `.claude/agents/`.
- Start with `/start-session`, end with `/end-session`.
- Full guide: `docs/sop/SOP-07-claude-code-hygiene.md`.

## Layout
See `docs/ARCHITECTURE.md` and `docs/ENGINE.md`.

## License

The game's **source code** is licensed under the **GNU General Public License v3.0 or later**: see [`LICENSE`](LICENSE).

**Art, models, sounds and fonts are not covered by the GPL.** Each keeps its own license, listed in
[`docs/ASSET_LOG.md`](docs/ASSET_LOG.md) with full texts in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md)
and credits in [`CREDITS.md`](CREDITS.md) (for example CC0 and CC BY 4.0 models and textures, and OFL fonts).
Code libraries keep their own licenses too (Three.js and PeerJS are MIT).

<sub>Set up with the Claude Code Game Kit.</sub>
