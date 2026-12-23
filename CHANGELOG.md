# Changelog

Patch notes for players, newest first (SOP-06 "After launch"). Versions follow `package.json`; each has a git tag
`vX.Y.Z`.

## 0.3.3 (2026-12-22)

### Changed
- Knockouts look like what caused them: a blast sends you flailing, a bullet folds you up, a blade spins you, and a
  wall leaves you stiff as a board. Then the body rolls away, stiff as a star, until a wall or something solid
  stops it, and spins there until the respawn, now above the floor instead of through it, so a knockout is never mistaken for a knockdown (which lies still and gets up).
- Operators bend their knees on landing (deeper after a longer fall), jolt away from a hit, lean into a start and a
  stop, and kick their legs on a long way down.

### Fixed
- Kill cams and Yeet of the match show tumbles, knockouts, get-ups and hits the way they happened. Bodies used to stay
  upright.
- Opponents lie on the ground before they get up, online and against bots.

## 0.3.1 (2026-12-17)

### Changed
- The first match shows up faster: the game downloads what it needs during the title animation, and the music no
  longer holds up the start (it begins when it arrives).
- Two operators have new names: Black Ops is now Night Ops and Black Widow is now Nightshade. Saved profiles keep their operator.
- The gun-barrel loading screen is no longer shown.

## 0.2.14 (2026-12-17)

### Fixed
- Getting up after being knocked down (a Spin Doctor fall on your back, a blast) plays the whole get-up again. It used
  to flicker between the get-up and standing every other frame, so on a slow frame rate you seemed to squirm on the
  ground and then pop up standing.

## 0.2.13 (2026-12-17)

### Fixed
- The Tutorial no longer crashes on load with "audio file vo/tutorial/pistol.pad.mp3 is not loaded".
- In the Tutorial, being knocked out (by the truck, a tank, your own Spin Doctor) no longer stands you straight up
  from lying down: you get up from where you fell.

### Changed
- The first click off the title screen says "Checking you're human" while the check runs.
- The King Explosion bot goes for anyone flying a Gatling Copter first, with homing rockets.

## 0.2.12 (2026-12-17)

No changes for players: two automated tests that failed at random are fixed.

## 0.2.11 (2026-12-17)

### Fixed
- Reaper's Kick flips now show in the kill cam and the Yeet of the match: the figure flips, and the killer's view
  turns with it, as in live play. Before, replays did not record flips at all.
- Bots no longer fire Reaper's Kick faster than a person can. A player's view spins through every flip and then has
  to find the target again; bots now wait out the flip and a re-aim too (about 0.9 s between shots on hard, 1.1 s on
  medium, 1.35 s on easy, where they fired every 0.7 s).

## 0.2.10 (2026-12-17)

### Changed
- Rocket Launcher rockets home in on players who are high in the air, so you can shoot down a Gatling Copter.

### Fixed
- In the Yeet of the match, Rex waits until you have seen the knockout before his quip about the distance or the orbit.

## 0.2.9 (2026-12-17)

### Fixed
- Getting knocked down by a sprinting shield bash no longer leaves your character standing still in third person. You
  tumble through the air, land on your back and get up from there.

## 0.2.8 (2026-12-17)

### Changed
- A match has at most one of each persona bot (one Sniper King, one King Explosion, one Sword to a Gunfight). The
  other bot seats are ordinary bots named for their skill, like "Medium bot 5".
- The Sniper King stops roaming once it has the Spin Doctor. It Boomstick-launches up to a roof, catwalk or ledge,
  or hides in a corner, and holds still there until you come close.
- During the Yeet of the match, Rex waits two seconds before his quip about the orbit or the launch.

### Fixed
- Knockouts from a wall bonk now go to whoever hit you only if the hit was in the last 4 seconds (it was 8), and
  never if you launched yourself with the Boomstick after it. The same rule applies to falls into the water.
- The SHIELD BLOCK stamp no longer appears without a shield: the Sakura finisher's knock (which does no damage)
  was being read as a block.

## 0.2.7 (2026-12-16)

### Added
- Bots talk in the chat: "glhf" when a match starts, "gg" at the end, and trash talk after they knock you out
  ("pwned", "git gud"), typos included. Offline matches now show the chat feed too, so you can read the bots there.

## 0.2.6 (2026-12-16)

### Added
- Bots now play like real players, each with a silly name that hints at how it plays. Sniper King scopes in with the
  Spin Doctor and pulls Reaper's Kick when you get close. King Explosion lobs grenades, fires rockets at your feet and
  swings the Kaboomerax. Sword to a Gunfight runs at you behind the Yeet Shield and cuts with the Six-Shot Sakura.
  They fill bot seats in every room on easy, medium and hard.
- These bots go and get their favourite weapons and health packs, and Boomstick-launch themselves across the map to
  reach them.

## 0.2.5 (2026-12-16)

### Added
- Text chat in online rooms: press Enter to type, Enter to send, Esc to cancel. Obscenities are masked (`f***`), and
  phone numbers, emails, links and street addresses are hidden as `[hidden]`, so nobody gives theirs away by accident.
  Spectators can read but not write. Turn it off any time in the pause menu ("Chat: On/Off").

## 0.2.4 (2026-12-15)

### Changed
- New launch sounds: a boing and whoosh, with a bigger set for big yeets (builds that include the private audio).
- Other players' yeet wooshes, bonks, slashes and crashes get quieter with distance instead of playing at full volume across the map.

## 0.2.3 (2026-12-14)

### Added
- Streamer protection for phone controllers: a phone that scans a TV or split-screen code now waits until the host
  allows it ("Player wants to join: Allow / Deny"). The host can lock the room (new phones hear "This room is
  locked") and kick a phone, which then cannot get back in with its old seat while the room is locked.

### Fixed
- The room no longer times out while you are still answering the "are you a person" check.
- When the privacy relay refuses a room, the message says why.
- The room code box joins with the button or Enter even where web forms are blocked (embedded pages).

## 0.2.2 (2026-12-14)

### Fixed
- Making an online room on yeetpowder.com no longer fails with "Couldn't confirm you're a person".

## 0.2.1 (2026-12-14)

### Changed
- Online rooms go only through a relay, so players can't see each other's IP addresses.
- A "are you a person" check runs before an online room opens.
- Idle players are removed after a minute, with a warning first; idle spectators after 30 minutes.
- Rooms use much less data.

## 0.2.0 (2026-12-13): first official release

The first tagged build of Yeetpowder: a party shooter where every shot throws you as hard as it hits.

### Added
- **Modes:** Quick Play against seven others or bots, Make a room (private code, bots or dummies, rules), duels, Fight
  Back, Sandbox, and the Quick Tutorial with Rex Thunder narrating every station.
- **Maps:** Shark Island, Industrial Yard, Junkyard and the Coliseum, each with a duel layout and an eight-player Party
  layout, landmarks and distant scenery.
- **Weapons:** Pea Pistol, Boomstick, Spin Doctor, Gatling Copter, Rocket Launcher, grenades, the Yeet Shield and three
  gunblades (Six-Shot Sakura, Reaper's Kick, Kaboomerax), with real reloads and HD models.
- **Operators:** a lineup of rigged operators in HD with four kit colours, each with its own voice.
- **Couch and TV:** 2–4 player split screen on one screen, phones as controllers by QR code, spectators and drop-in.
- **Voice chat:** push-to-talk in rooms, lobbies and Quick Play, on phones too.
- **Show-offs:** killstreaks, the Yeet of the Match replay, kill cams, Rex Thunder's announcing.
- **Settings:** quality tiers with Auto (including a TV tier), High or Performance textures, operator detail, remapping,
  subtitles and accessibility options.

### Known issues
- Not yet tested on every phone and TV; frame rate on low-end devices is not measured with HD operators.
- Some sounds are still the original synthesized set (approved for this release).
