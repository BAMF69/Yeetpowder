# Handoff

> Rewritten at the end of every session by `/end-session`. Read first by `/start-session`.
> Keep under ~60 lines. It is a baton, not a diary.

**Last updated:** 2026-12-16 (text chat)
**Branch:** claude/eloquent-planck-buknnq (from main 206a4ce)
**Engine version:** see `docs/ENGINE.md`

## 2026-12-22: third-person animation, branch feature/third-person-animation (0.3.3, PR #128)
- Knockouts by cause, then a stiff spin over the floor until the respawn, landing squash, air poses, directional flinch, start and stop lean; one path
  (`figureMotion.ts`) for every world and replays. Numbers: `BODY_MOTION` in `src/core/yeet/bodyMotion.ts`. `koRoll.ts` is gone.
- BAMF69, 2026-12-23: keep the stiff spin, it is how players tell a knockout from a knockdown. Never let a knocked out body lie still.
  It rolls backwards (forwards if thrown forwards) until something solid stops it: `sim.rollAway`, `TUNING.player.koRoll`; off in the Tutorial (revives in place).
- Review with `/motion-bench.html` (ARCHITECTURE "Debug tooling"). Grips are unchanged. Next: BAMF69 watches a match and its kill cams, then tunes `BODY_MOTION`.
- Not verified: online play between two machines, phones, real pads, frame time.

## 2026-12-16: text chat, branch claude/eloquent-planck-buknnq (ADR 0014)
- Enter opens chat (T is push-to-talk), Esc cancels; lines fade after 10 s; pause menu has Chat: On/Off. Filter and limits are
  the room's (`Room.say`, `src/net/chatFilter.ts`, `data/chat_filter.json`): obscenities masked `f***`, phone numbers, emails,
  links, addresses and "my snap is..." hidden as `[hidden]`, 3-line burst then 1 per 1.5 s. Runs in the match server and in
  `PeerHost`; receivers filter again. UI: `src/game/net/chatPanel.ts`, owned by `DuelLink`.
- Verified: check, 1185 tests (chatFilter, chatRoom new), smoke, `node tools/test_chat_network.mjs` (real server, two players and a
  spectator) and `node tools/test_chat_browser.mjs` (real browser against the server, with screenshots).
- Not verified: chat between two browsers over PeerJS (the broker is blocked here; the PeerHost path is typed and reviewed only),
  phones (the Chat chip, soft keyboard, layout under the touch buttons), a gamepad player (no way to open chat), real pointer lock
  handoff (headless cannot lock the mouse), Fire TV.
- Not done: spectators do not see the feed; no mute-one-player or report; names not run through the word list (BLOCKED_WORDS is
  still empty); BAMF69 must review `data/chat_filter.json`. Local ones: `tools/test_chat_*.mjs` need the server with
  `YEET_SOCKETS_PER_IP=100 YEET_ROOMS_PER_IP=50`; the browser test starts Vite itself (dev build is what tries the match server).

## 2026-12-14: phone controller protection for streamers, branch net/couch-guard (0.2.3)
- A phone joining by a TV or split-screen controller code waits for the host's Allow / Deny (overlay card, pause menu,
  code lobby); Lock refuses new phones; Kick (TV pause menu; split screen's Remove) frees the seat and voids its token.
  Rules: `src/net/couchGuard.ts` (tests/couchGuard.test.ts), applied in `TvHost`. Code-room players (PeerHost) are not gated.
- Also ported from the OpenGame build: room clock after the human check, relay refusal words, room code box without forms.
- Verified: check, tests (two load-timing flakes, wireZip also on main), smoke, `node tools/test_tv_browser.mjs` (allow,
  deny, lock via pause menu, kick, reclaim while locked). Not verified: real phones over PeerJS, a pad answering by eye.

## 2026-12-14: relay-only WebRTC (ADR 0013), branch claude/voice-relay-only
- Players no longer see each other's IPs: browser-hosted rooms (codes, static Quick Play, TV couch, pads) and
  match-server voice go through Cloudflare TURN only (`peerRelay.ts`, `voiceRelay.ts`). On the public site no relay
  means no room (offline play still works). **Before the next Pages release, deploy the TURN Worker**
  (`docs/DEPLOY_SERVER.md` "Do this first"), or online code rooms are refused.
- Match server can run behind a Cloudflare Tunnel (`YEET_TRUST_PROXY=cloudflare`); guide in DEPLOY_SERVER.md.
- Verified: check, tests (peerRelay, peerRelayLink, voiceRelay new), smoke, test_party_network with a relay set,
  and a production preview with the relay down (no PeerJS contact, offline fallback). Not verified: the Worker
  and Cloudflare's TURN API for real, a relayed room between two real devices, relay bandwidth per match.
- Room traffic is compressed (wireZip.ts, ~15 KB -> ~1.6 KB per snapshot; server: permessage-deflate) and the TURN
  Worker has a monthly cutoff (turnBudget.ts). Its analytics names are unverified: check /api/turn/usage on deploy.
- Not verified: compression between two real browsers over PeerJS (the broker is blocked here; unit tests and the
  socket test only), older Safari without CompressionStream (falls back to plain text by design).
- Idle safeguards (idlePolicy.ts): remote players idle 1 min in play are warned at 0:45 then removed (bot takes the
  seat), spectators dropped after 30 min. Tunables in `IDLE`. Needs playtest: is 1 min right for couch phones?
- Human check: Cloudflare Turnstile gates relay credentials (humanCheck.ts, server/turnstile.ts). Verified with a
  stand-in for Cloudflare's script (blocked here): token reaches the Worker; a failed check refuses the room. Not
  verified: the real widget, how often it shows a box on phones and Fire TV.
- Still open: release builds never try the match server (`MATCH_SERVER` in partySession.ts); the match server has
  no human check yet (add the same Turnstile token to its join when it is deployed).

## 2026-12-13: Industrial Yard landmarks, branch art/industrial-scenery (from main 8ddbf83)
- BAMF69's 12 industrial models (A-0063) are all placed as decor in `industrialBackdrop()` (`sceneryLandmarks.ts`): factory (replaces the east
  brick factory), blast furnace, foundry, kiln and acid plants, brick kilns, brewery tank farms, outpost platform, watchtower and a pipe rack beyond
  the walls; 12 m truss gateways stand inside the hall and two hoists hang under its roof (duel gets a smaller set). BAMF69's round 2: brewery tank
  farms and brick kilns are solid, 5 m tall, against the yard fence and in its corners. Round 4: the 12 m-class gateways are 21.9 m wide (scale 11.5,
  10.2 m high) so their legs touch over the three doorways, and the legs are solid posts (the end gateways keep only their outer leg, entries
  `trussGatewayPlusLeg`/`MinusLeg`); the acid roaster plant is scale 7.5 in the Party hall's south-west corner (the south catwalk starts at x -57, the
  south-west spawn moved from (-56, 30) to (-51, 30)) and 6.5 on duel (Reaper pickup moved to (-24, 16.5)); joined walkways (scale 4.6: deck 3.4 m, a 1 m
  hop below the 4.4 m catwalks, four per wall on the Party north and south walls, two on the duel south wall) are solid on the deck only. The west-wall
  scaffolds and crates are back. Hopping walkway to catwalk is by the numbers (3.4 -> 4.4 m vs a 1.28 m jump), not tried by hand.
- Verified: check, 1050 tests, smoke (both maps), overview and yard shots by eye. Not verified: hall interior with the roof on (mapview cuts the roof),
  crowding of the backdrop in play, five 7k-triangle models on weak GPUs or phones, a bots routing around the new solid pieces, whether reaching the walkway deck is practical.

## 2026-12-12: Coliseum scenery, branch art/coliseum-scenery (stacked on art/junkyard-scenery, PR #93)
- BAMF69's Coliseum assets (A-0061): four stone statues go on top of the 12 m outer wall (8 placed, facing the arena), plus columns
  flanking the stairways, banners under the braziers and bronze torches on the inner face (`coliseumScenery()` in `sceneryLandmarks.ts`).
  New `yaw` on decor placements (radians, renderer only) for azimuths that are not quarter turns. Every model's front is +z.
- The drawn wall's inner face is stepped (1 m chords), up to ~1 m inside r = 50 on the diagonals: hang things 1.2 m out there.
- Verified: check, 1050 tests, smoke, looked at by eye. Not verified: couch and spectator cameras, phones, frame time, the torches' look in daylight (dark bronze, near-black from some angles).

## 2026-12-12: junkyard scenery import, branch art/junkyard-scenery (from main 8a4a74b)
- BAMF69 picked 15 of the 20 Meshy models staged on codex/junkyard-assets (8cabcb3), A-0060: landmarks (car crusher, lattice tower,
  fenced substation, grinder station, rock crusher, gantry crane), 2-3-use pieces (sunken and yellow containers, recycling shredder,
  transformer box) and BAMF69's remeshes (junk container, dumpster, staircase, rubble heap, metal debris). The gantry crane was
  decimated 9,986 -> 5,000 triangles in Blender (the one thing BAMF69 could not remesh). Staged by `tools/prepare_scenery.py`
  (JUNKYARD table), catalog in `scenery.ts`, placements in `sceneryJunkyard.ts` (`machinery()` for the Party yard) and `sceneryLandmarks.ts`.
- The duel yard is full (1.9 m lanes): it only got two dumpsters, two debris decals and skyline pieces beyond the fence. A real landmark
  pass on the duel yard needs a layout decision (BAMF69's call).
- Debug: `?mapview&viewat=px,py,pz,lx,ly,lz` looks from p at l, for art review shots.
- Verified: check, 1048 tests, smoke on both junkyards, looked at the Party yard by eye. Not verified: bots on the Party layout in long
  matches, colliders by walking them (fit boxes, not hand-traced), the staircase (unplaced), phones, weak-GPU frame time.

## 2026-12-12: level textures wired in, branch art/level-look (merged main 8cfcc2a)
- BAMF69's Junkyard and Coliseum art (A-0058) is in the game. Ground, fence and sandstone maps show only when Textures is
  High (their call; Performance keeps the old look): `terrainHighSwap` in `terrainMaterials.ts` swaps a material's maps
  when `highSurfaces()` says so, loads them on demand, and puts the old ones back. Used by `room.ts` (paints `dirt`,
  `rustSheet`, `sandstone`, new `arenaSand` for the Coliseum floor only; the island keeps `sand`) and `surroundings.ts`
  (`textures(views)`, called beside `room.textures` in both worlds). On weak GPUs only the colour map swaps.
- Decals are High-only too (BAMF69's call): `groundDecals.ts` `show(high)` fetches and draws on first High, hidden otherwise. `groundMarks.ts` places whole track images (`Skid`: loop, arc, swerve, straight) and stain
  cells. No tracks in the Coliseum. Prep tool:
  `python tools/art/prepare_level_textures.py` (sources in `assets_src/textures/level/`; A-0058 ids renumbered from
  A-0055/6 after main took those for sound). The code-painted sandstone stays as the Performance look.
- Verified: check, tests, smoke on Junkyard, Junkyard Party and Coliseum at High and Performance (software renderer, which
  is the weak-GPU path: it caught a black-sandstone bug, fixed and tested), plus a real-GPU browser look at both levels.
- Not verified: phones, TVs, split screen by eye, frame time with the extra High maps and decal canvas (1.5 M-pixel limit
  kept; no GPU measurement), Textures = Auto on each device tier.
- Open: the Coliseum's rings are 1 m collision strips, so they look stepped from above (a smooth shell would change what
  you collide with: BAMF69's call). Brief section C (rust plate, brass, wall panel, banner) is not started. Known art limits
  are in A-0058's notes. Normal strengths (`HIGH_TERRAIN`) were set by eye, not measured.

## 2026-12-12: sound gaps, branch sound/gaps (from main 7e300e3)
- Footsteps are Dryoma's free pack (A-0056: sand <- Dirt, concrete <- Floor, metal <- Tiles; `tools/audio/prepare_freesteps.py`).
  Synthesized (A-0055, 0 credits): shield block, Gatling spin up and down, grenade pin, casing, rocket launch whoosh. Landings play the body-fall thud
  (soft is 12 dB down). BAMF69 hated the synthesized noise sweeps, so jump, get-up, holster, draw and pump
  are gone (the rocket whoosh stays: BAMF69 said it is the one place that sound makes sense); weapon switch is the old click. Do not bring noise-sweep sounds back.
- Cadence and cues: `src/core/movementSounds.ts` (tests), numbers `data/movement_sounds.json`; played by
  `src/game/yeet/movementSounds.ts` and `gunSounds.ts` in YeetWorld and ArenaWorld. `?moves=off` mutes body sounds.
- Not needed: jump and get-up grunts (operator barks), reload parts (every gun has a real recording).
- Listening page: captures/sound-gaps/index.html (gitignored), with all 8 pack surfaces to swap.
- Verified: check, tests, smoke. Not verified: anyone listening to the new footsteps, a real couch match, phones.
- Not done: wind_fall, other players' weapon switch, placeholder A-0001/A-0009 replacements.

## 2026-12-10: simpler menus, branch feat/simple-menus (from main a761dfd)
- Home Make goes straight to Make a room (no make menu, no LAN choice). Maps include Sandbox and Tutorial (Tutorial starts
  the solo Quick Tutorial); Sandbox and Tutorial sit small at the bottom right. Make a room takes bots or dummies, not both; "Fight back" appears once dummies are on
  (`RoomOptions.dummies`, drawn by `yeet/dummyViews.ts`). Bots show Easy / Medium / Hard / Mix boxes (`RoomOptions.botMix`).
- Join is code, Join, Spectate, Scan. A split screen's controller code makes you a controller. Role links (?spectate, ?controller) still work.
- Lobby (`shell/roomLobby.ts`): QR in the middle, a name/operator card per device on this screen, Add player, Phone controller.
- LAN is only a silent fallback (`connectParty`). Loading heading cycles `loading.fun1..12`.
- Verified: check, tests, smoke menus and pseudo drives, headless lobby with two virtual pads through a three-way split.
- Not verified: real controllers, a real phone as controller, a second device joining, `tools/test_*_browser.mjs`.
- Open: the Solo hub (Bots, Duel, Fight Back) is now reached only after leaving the Quick Tutorial.

## 2026-12-09: healing to free practice, playtest pass
- Found in screenshots: after healing, the player can be facing a wall with no pickup in view, and the one hint fades.
- Free practice now shows an arrow to the nearest gunblade not yet found, with a found count; once all three are
  found it points to the menu. Any found gunblade in hand offers its lesson (E, D-pad Right, tap), with no timeout.
  The desktop offer reads "Press E". Prompt and offer are stacked so they cannot overlap.
- BAMF69's playtest: the old recorded opening plays again over the new sign; ledge landings on the lip or from an
  aimed shot now count; their edits to three Rex drafts are in.
- All Rex lines are recorded, with keyboard, Xbox, PlayStation and touch wording (A-0054, 72 takes, 2,613 credits,
  `docs/audio/TUTORIAL_SCRIPT.md`). Next: BAMF69 listens and says which takes to redo. Not heard by anyone yet.
- Verified: check, 997 tests, smoke (optimizer ran), `node tools/test_tutorial_browser.mjs`; screenshots at
  1280x720, 844x390 and 667x375 (touch emulation); Quick Play visible in the phone pause menu with 3 lessons.
- Not verified, needs a phone: shake permission, denial and button fallback, Sakura release timing, whether the
  top-centre offer is easy to tap mid-play. Needs players: do they follow the arrow, notice the offer, find lessons
  again in the menu, understand they can keep exploring. Needs a pad: D-pad Right in real play.
- Watch: Rex captions queue, so quick pickups can leave a gunblade intro a few seconds late.

## 2026-12-09: Quick Tutorial discovery
- Healing opens Sandbox practice after three seconds. First-time gunblade pickups offer an optional lesson, and discovered lessons remain available in the pause menu. Finishing or skipping returns to practice.
- Rex's lore and three gunblade intros are captioned drafts in `data/dialogue/tutorial.json`. They can use the existing tutorial voice manifest when recordings are available. The previous intro recording directs players to shoot a sign, so it is retired from this flow.

## 2026-12-08: split screen, bots and reload playtest, branch fix/playtest-dec8 (from main 52bfd88)
- Seven notes, causes and fixes in PLAYTEST_LOG "Split screen, bots and reload". Phones fell out at match end because the
  finished snapshot (about 314 KB, 300 KB of it the replay) broke the WebRTC link; phones no longer get the replay.
- Verified: check, 982 tests (tests/playtestDec8.test.ts new), smoke quick&offline and play&couch=2; in Chromium an
  offline Quick Play split with a phone (iframe, ?local-link) through match end, lobby rename and operator, countdown and
  the next map; split pause menu in P1's half; mouse badge spawn, auto and operator clicks; the rocket reload by eye.
- Also here (PR #82): kill cam skip (button, Space / A) and the staged operator picker (bullet-hole divider, Confirm).
- Not verified: real phones over PeerJS, the copter camera over the Coliseum by eye, local couch with a phone, the
  split-screen kill cam skip by eye, pad navigation through the new picker.

## 2026-12-08: replay over PeerJS, branch fix/peer-replay-chunks (from main 30e0eb4)
- Private rooms sent the match-end snapshot (replay, ~315 KB) as one WebRTC message, over Chrome's 256 KB limit. The
  host now sends large snapshots in 16K-character pieces (`src/net/wireChunks.ts`); `MAX_SERVER_WIRE_BYTES` is 2 MB.
- Verified: check, 988 tests (tests/peerReplay.test.ts new), smoke, and real PeerHost -> PeerGuest over WebRTC in
  headless Chromium. Not verified: iPhone Safari, two devices over the internet, a replay earned by real play.
- Host and players need the same build. Phone controllers skip the replay entirely (`phoneJson`, fix/playtest-dec8).

## 2026-12-08: Viking repaint B, branch feature/viking-cel-2
- The flat cel Viking was too simple. BAMF69 picked option B: face and skin from their Meshy cartoon retexture, original
  shoes, wraps, trousers, tattoos and hair repainted bolder (`tools/art/viking_paint.mjs`). Kit colours now read a mask
  in the model instead of the old paint's colours.
- Open: a tiny dark fleck under the nose comes from the mesh (also in the cartoon file). Not verified: phones.

## 2026-12-08: operator barks trial, branch audio/operator-barks
- Every operator has a voice (A-0053), in solo, rooms and couch; picking one in the menu plays a spawn line; script docs/audio/BARK_SCRIPT.md, limits in
  data/operator_barks.json "playback". `?barks=off` / `?barks=all`.
- Next: BAMF69 listens in play (too much? too quiet? yeets light enough? any bad takes?). Not judged in game by ear yet.
- Rex now has one voice with priorities (`src/core/announcerDesk.ts`). Not yet judged by ear.

## 2026-12-08: killstreaks, branch feature/killstreaks (from main a097fe6)
- Playtest note: counter, stamp and voice line. Rules and tiers (2, 3, 4, 5, 7, 10, then every 5; two alternates
  each) in `src/core/killStreak.ts`. Player and bot knockouts count; tutorial and Fight Back dummies do not.
- Rex's 12 lines are voiced (A-0052). Next: BAMF69 listens and says which takes to redo.
- Not verified: split screen by eye, a streak earned by real play, phones.

## 2026-12-08: High room textures, branch art/textures
- Settings > Display > Textures (Auto / High / Performance; `?textures=` overrides). All six High surfaces are in (A-0051).
- Next: BAMF69 looks at them in play; the High ceiling and wall band are nearly plain colour.
- Not done: 1024 px outdoor terrain for High. Not verified: phones, TVs, split screen by eye.

## 2026-12-07: Viking cel repaint, branch feature/viking-cel (from main 24039b6)
- The photo-real Viking is repainted as flat cel paint (`tools/art/cel_texture.mjs`): three hard tones per material,
  ink lines, blue-black tattoos, drawn eyes and brows, no normal or metal maps. Low and HD.
- Not verified: BAMF69's eye on it, phones. Merging to main deploys to GitHub Pages.

## 2026-12-08: loading bar and phones on a split screen, branch fix/phone-party-loading (from main a097fe6)
- Details in PLAYTEST_LOG "Split screen phones and loading". A shared screen's code typed into Join now makes the phone
  its controller; "Show my view on" has Apply; a split screen shows remote players who choose it.
- Verified: check, 945 tests, smoke, and in Chromium a host split screen plus a controller (same-browser link) through
  a match end and a new map. Not verified: real phones, the typed-code switch over PeerJS (unit test only), the
  controller's "My device" move, a remote player's view appearing on the host.
- Separate branch from feature/killstreaks; merge both.

## 2026-12-07: breakable doors and flight flail, branch feature/breakable-doors (from main ca5fff3)
- Brought over from marketing/yeeton-trailer (the trailer's opening shot shows them) without the film tooling. Breakable
  doors in the Industrial Yard doorway and all three Party doorways; third-person limbs flail when a shot throws you.
  Door crash sound renumbered to A-0050 (A-0048 is the Viking).
- Verified: check, 937 tests, production smoke of both yard maps, running through a door in Chromium, and two socket
  clients on a local match server (both see the leaf break and swing back, on both maps).
- Not verified: the public site after deploy, phones. Merging to main deploys to GitHub Pages.

## 2026-12-07: greenlight to MVP / Release
- Scope now comes from `docs/PRODUCTION.md`. ROADMAP Now: animations, level design and polish, sound.
- BAMF69 confirmed the Viking (A-0048) is their own generation.
- Next: pick one of the three Now items; for animations, settle the clip source first.

## 2026-12-07: animated title card, branch feature/title-intro (from main 182f990)
- `src/shell/titleIntro/`: 5 s pink blast, ragdoll letters, barrel and muzzle flash. On the title screen it plays
  silently once per boot; a press or click finishes it; reduced motion and drives skip it. The warm start now begins
  after it (together they made it a slideshow). Loading shows the bare metal (index.html, boot screen).
- Promo video with sound and Rex's welcome: `node tools/render_title_intro.mjs`. Preview page: `intro.html`.
  Art pieces: `python tools/art/make_title_intro.py` (rerun if title_metal.webp changes).
- Verified: check, 928 tests, boot smoke, ~57 fps in headless Chromium on an RTX 3060 Ti. Not verified: phones, TVs.

## 2026-12-07: new Viking operator, branch feature/viking-operator (from main 182f990)
- The "Tattooed Viking Warrior" replaces the removed Viking (id `samurai-titan`, so saved profiles carry over), low and
  HD, back in the picker with a new icon. Rig details: HD_OPERATOR_HANDOFF "new Viking"; asset log A-0048.
- Flat-handed operators (Viking, Ninja, Alien, Black Widow: `FLAT_HANDS`) now curl the first-person left hand round
  the gun (`fingerCurl.ts`) and sit it closer (`FLAT_HAND_SHIFT`).
- Verified: check, tests, smoke quick&offline; screenshots of picker, third-person poses and first person.
- Open: The rocket launcher's
  left hand floats beside it for every operator (saved grip, `data/yeet/first-person-grips.json`). The Reaper grip
  pinches the left wrist on bare-armed models. Not checked with real players.

## 2026-12-06: Quick Play split-screen fixes, branch claude/playtest-couch-fixes (from main fed67e2)
- Six playtest notes fixed. Details and causes are in PLAYTEST_LOG "Quick Play split-screen playtest". Guns stayed
  invisible after a world change (`retainSharedArt` was never called), add-player now swaps in place, A joins on any
  pad, SELECT toggles the join card, split KOs spin, and replays pose with the recorded aim and moves.
- Verified: check, 916 tests (padJoin, koRoll and replayPose are new), smoke `quick&offline` and `play&couch=2`.
  In Chromium with fake gamepads, solo then A on pad 2 gives 2 views and A on pad 3 gives 3 views, with guns in hand
  and no pause. SELECT toggles the card and a split kill cam plays after a KO.
- Next: BAMF69 retests with real controllers. Edge case: when player 1 is on pad 2 and pad 1 joins, the devices may
  map swapped (CouchControls maps device n to pad n).

## 2026-12-04: security hardening (docs/SECURITY_AUDIT.md), branch claude/laughing-lamport-i1li6d
- Audit plus fixes: server per-IP and global limits, message rate, ping timeout, Origin check, join throttle, crypto
  codes, look cap (anti-snap, `TUNING.maxLookPerStep`), name hardening and rename throttle, KO log rotation.
  Verified: check, 850 tests (tests/security.test.ts new), smoke, live attack re-probe, test_party_network OK.
- Network test rigs need `YEET_SOCKETS_PER_IP=100 YEET_ROOMS_PER_IP=50` on the server (many sockets from one address).
- test_quick_rotation.mjs: its bot now aims under the cap and reloads. It still fails at line 27 (replay.name is 'Player 2',
  expected 'Alpha'), and so does main without these changes. This is a pre-existing replay expectation, not looked into.
- Anti-cheat evidence logging: `src/net/cheatWatch.ts` (Room.watch, set by the server), `cheat-watch.jsonl`, review with
  `python tools/cheat_report.py`. Flags: input-rate, look-over-cap (hard), snap-hits and hidden-aim (statistical). Bots
  are the baseline. Verified: 856 tests (tests/cheatWatch.test.ts new) and a live run in which a fake cheater (2x
  input rate plus snaps) was flagged while the honest client from the same address was not.
- App icon: concept c7 ships (A-0011 no longer a placeholder). Art in tools/icon_art.mjs; `node tools/make_icons.mjs`
  writes public/icons/, `node tools/make_icon_concepts.mjs` the review sheet. Release check still flags A-0008 and A-0009.
- Next: BAMF69 fills `BLOCKED_WORDS` (src/net/profile.ts), checks that mouse flicks feel unchanged under the 0.5 rad
  cap, and sets the release env vars (audit doc, "Release deployment").

## 2026-12-01: Quick Tutorial
- The opening spectate screen links straight to Tutorial alongside Join. Solo → Tutorial is also available. The first two pink signs are visible at spawn. The Boomstick sign explains the yellow ring and white aim dot, then shatters when the ledge dummy is cleared. The route still guides players back to the pad. Weapons unlock into inventory for manual selection, and the tutorial HUD has a fullscreen chip.
- The ledge lesson covers bonks, settled feet and knockdown recovery. Stand in the pink ring to experience the get-up. Targets and ammo can be reset in place. A knockout revives the player in place with their loadout. The big-air voice line is capped at once per 15 seconds.
- Pullback cameras ease out after rounding obstacles. The tutorial regression follows a grenade slash past the crate stack, where clearing the corner used to jump the camera nearly 3 m in one step.
- The tutorial spreads large vertical mouse batches across frames. Normal pitch adjustments apply immediately, and reversing direction clears pending movement.
- Sakura teaches lunge, two chained lunges, the last-round finisher, two chained dashes and Ultraslash. Reaper teaches the backflip Reap-slash, Yeetreap and cartwheels. Kaboomerax teaches the rocket jump and grenade slash. Touch runs include shake signs with a button fallback. Menu offers Skip station and Retry this stage.
- After the gunblades, picking up the health pack detonates the truck and leaves the player at 15 HP. The completion menu waits at least three seconds after healing and ten seconds after the last grenade slash. Self-knockouts show BONK or EXPLOSION for five seconds. Spawn is ready when the tutorial respawn screen opens, and the player stays down until they press it.
- Continue practicing adds stationary dummies and places remaining weapons as pickups. Walking over a weapon adds it to inventory and equips it. The ending also offers Quick Play, Retry tutorial and Back to Solo.
- The game-wide crash handler now skips page errors attributed to browser extensions by their source filename or first stack frame. Game errors still produce a crash report. Regression coverage includes the MetaMask trace from LAN playtesting.
- Verification uses the repo check, test and smoke commands and `node tools/test_tutorial_browser.mjs`. Simulation assertions check that progress never changes position or weapon selection. Chromium covers the opening walk, wheel switching, the marked launch and ledge shots, free-practice collection, Sandbox and the Quick Play handoff.
- Still to playtest on hardware: physical phone shake, Sakura release timing on touch, controller feel, and how first-time players navigate the full route. Captures in `captures/progress/` show the opening signs and launch instructions.

## 2026-11-29: real gun sounds (A-0027), branch claude/inspiring-brown-k5lu51
- SnakeF8's two free gun packs: 19 trimmed OGGs in public/assets/audio/sfx/snake (tools/audio/prepare_snake.py
  --src <unzipped packs>; packs not in the repo). Real shots play UNDER the cartoon shots via data/audio_layers.json
  (sound.ts); per-gun reload/reloaded sounds (RELOAD_SOUND / LOADED_SOUND in YeetWorld); pistol dry fire; heal now
  plays "heal_done" (the old loaded.wav). Verified: check, 720 tests, smoke play&autoplay (73 files decode).
- Next: BAMF69 listens in play: is the real/cartoon balance right? Tune gun_* volume_db in data/audio_events.json.
- Still open: free FPS SFX / music listings on itch.io sit behind a bot check; BAMF69 pastes picks to vet.

## 2026-11-29: TV couch field test (Fire TV + iPhones + tablet): phones never connected
- Phones sat on "Joining TV" forever. The TV had registered its code, so the broker worked; the direct WebRTC link to
  the TV most likely never opened (same symptom as the 2026-11-24 iPhone-on-Wi-Fi report that worked on mobile data).
- Added evidence: the phone shows each join stage and gives up after 20 s with advice and Try again
  (joinStatus.ts); the TV's join card says "A phone is connecting (link: ...)" or why it failed (TvHost.linkNote).
- Retest result: Wi-Fi "could not reach the TV", mobile data joined. Then: ~2 s lag that cleared after a lock
  (input backlog), a ghost P1 after closing the tab, rejoin as P2. Fixed (ADR 0010 addendum): TV seats fold inputs
  past 0.1 s, silent phones are dropped after 6 s, seat tokens reclaim a seat, phones reconnect on return.
- Second test: 2.4 GHz was a guest network; on 5 GHz phones join directly. Then built (ADR 0010 addendum 2): bot count
  and difficulty for TV and couch, Small/Large for 2-player couch, the captain's MENU (switch map/rules without
  dropping phones), shake moves on phones, Couch -> Join with code or camera Scan (jsQR 1.4.0). 717 tests; TV browser
  test covers shake, captain switch, silent drop and reload; smoke and pseudo menu drive pass.
- Third test fixes (ADR 0010 addendum 3): scanner pinch zooms the camera (not the page), Join loads a fresh page (no
  iOS "Undo Typing" on shake), split views render at lower resolution and low-tier terrain is cheaper (Fire TV
  frame rate: drawing, 1.5 M tris on Industrial/Junkyard with 4 views), loading tips at the top, auto-spawn toggle
  on phones and couch seats (X / R). `?fps` on the TV shows FPS, triangles and scale.
- Next: BAMF69 retests the Fire TV with `?tv&fps` on Industrial and Coliseum and reports the FPS numbers.

## 2026-11-28: TV couch, phones as controllers (ADR 0010), branch claude/friendly-davinci-0fe9nl
- BAMF69 asked for couch on mobile: put the game on a TV, join by QR code, and split 2/3/4 views automatically as
  players join. She chose controller-only phones, with the TV page hosting the room.
- Built: Couch -> TV tile -> room setup. A desktop or TV browser becomes the TV (big join QR, orbiting arena). A phone
  casts `?tv&o=` where the browser has the Presentation API, otherwise it shows "open <host>/?tv on the TV". Phones
  (`?pad=CODE`) are touch controllers with their own HUD, a seat card and START/REMATCH/SPAWN buttons. The captain is
  the first seat (`Room.begin`). At most 4 phones; views re-split as phones join or leave. Split views (local couch
  too) now carry the Blast Zone HUD with per-view stamps, hit marker, damage wedge, aim zoom and name chips.
- Verified: check; 679 tests (tests/tvCouch.test.ts new); smoke boot and the TV page; `node tools/test_tv_browser.mjs`
  passes (TV plus 5 phone pages over ?local-link: lobby, 1/2/3/4 views, START, input isolation, hits per view,
  full TV, leave and re-split, SPAWN). `tools/test_couch_browser.mjs` local couch sections pass (its spectator part
  needs `npm run duel`). Stills: captures/progress/tv-01..06, pad-01..03.
- Not verified: real phones, a real TV or Chromecast (casting is feature-detected only), PeerJS from the container
  (the broker is blocked here, so tests use ?local-link), Wi-Fi latency, TV-browser frame rate with 4 views.

## This session: icon menus and the respawn screen (ADR 0008)
- BAMF69 approved the clickable mockup `docs/mockups/menu-redesign.html`, then set the rules: SPAWN unlocks 10 s
  after a knockout, auto-respawn at 30 s, name and operator changeable any time (online too), one word per icon.
- Menus: `src/shell/iconMenus.ts` (Home: Play, Party, Solo, Couch, Settings, Operator; no screen over six choices),
  `menuKit.ts` (GridMenu + spatial d-pad nav), `icons.ts`, `roomSetup.ts` rules, `launch.ts`. Old dropdown form and
  profile form deleted; deep links (?quick, ?online&room, ?couch, ?make-room) open the new screens.
- Respawn: `TUNING.player.respawnUnlock/respawnAuto`, `YeetInput.spawn`, `{t:"profile"}` -> `Room.setProfile`;
  overlay `src/game/respawnScreen.ts` (YeetWorld) and per-player couch badges (ArenaWorld).
- Verified: check (types + 11 shaders); 573/574 tests; smoke boot and drives menus, content, display, pseudo
  (--locale pseudo --timeout 120: 35 screens, nothing truncated); pseudo-plant fails only on its planted label (as
  designed). Browser helpers updated and passing: operator, couch, solo playtest; party passed 2 of 4 runs.
  Own checks: phone-landscape/portrait stills of every menu, a full respawn flow (early press ignored, operator
  change reaches the room roster, spawn after unlock, no pause) and couch pad flow (RB operator, A spawn).
- Known failing: `tests/soloPlaytest.test.ts` island-edge bot test. The bot already walked into the water before this
  session; the old 2.2 s respawn hid it. A separate task was suggested for the bot fix.
- Intermittent: `tools/test_party_browser.mjs`. Suspected: a bot knocks out the joining client and the respawn screen
  hides the room card's Players button (by design while down). Not confirmed.
- Not verified: feel with humans (is 10 s too long?), real phone touch on the new menus and the respawn screen, real
  gamepads, GPU frame time. Map tiles are drawn SVG stand-ins, not renders of the maps.
- Cloud container notes: Git LFS assets needed `git lfs pull`; Playwright wanted browser build 1248, linked to the
  installed 1243 under /opt/pw-browsers (container only, nothing in the repo).

## 2026-11-27 follow-up
- Merged the Shark Island bot fix (claude/nifty-carson-za2ptt); the island test now starts on the shore. 588/588 tests.
- Operator icons (`src/shell/operatorIcons.ts`) and renames (Viking, Samurai, Black Ops, Black Widow).
- Grunge pass with BAMF69's new art (A-0023): title_burst title, metal menu backdrops, flames/barrel loading screens.
  Verified: check, 588 tests, smoke boot plus the menus and pseudo drives on the production build. Stills:
  captures/progress/mk-00-title, mk-01-home, mk-03-make, mk-06-bots, mk-11-loading-1, rs-02-ready.
- Title is title_metal (BAMF69's pick); title_burst joined the loading rotation. Art made with Codex imagegen (A-0023).
  load_barrel stays as a 007 homage (BAMF69's call). Map tiles are still drawn stand-ins.

## 2026-11-28: Blast Zone
- Menus, respawn and loading now use Blast Zone with the worn-edge stencil (ADR 0008 addendum). Riveted diamond plate
  and engraved gunmetal lettering are kept behind ?menu-type= (src/shell/menuType.ts). Fonts OFL, bundled (A-0024).
  Stills: captures/progress/mk-01-home, mk-03-make, rs-02-ready, mk-11-loading-0, mk-type-riveted, mk-type-engraved.

## 2026-11-28: Blast Zone HUD (ADR 0009)
- BAMF69 approved the HUD concept (docs/mockups/hud/index.html v2, real captures behind sample values) with changes:
  cascading stamps, bullet-hole touch buttons, phone weapon chip -> picker plus a swipeable bottom-right strip.
- Built: src/game/yeet/hud.ts (rewritten, two layers), hudLayout.ts, weaponIcons.ts, bulletHole.ts; touchControls.ts
  restyled (same controls); YeetWorld routes messages: stamps, feed (pickups, knockouts), notices. Fixed: the scope
  mask hid the touch buttons (it now sits below them). Level name and score moved to the notice line and Tab.
- Verified: check, 607 tests (tests/hudLook.test.ts new), smoke (play&touch&level=fightback), node
  tools/test_hud_browser.mjs (scope under buttons, picker and strip switching, small phone landscape and portrait,
  150 % text). Stills: captures/progress/hud-01..06 and hud-qa-*.
- Not verified: a real phone (touch feel, the strip swipe vs look drag), real GPU frame time, ArenaWorld (couch and
  spectators keep their old overlay). Commit and push now happen without asking (CLAUDE.md, BAMF69's call).

## 2026-11-28: tablet playtest follow-up (PLAYTEST_LOG "Tablet playtest", outcomes listed there)
- Done on menu-remaster: online PLAY fallback, auto quality and adaptive resolution, grenade first-landing guide,
  Spin Doctor leaves aim, softer touch Gatling, FIRE pressed state, easier shakes, Kaboomerax grenade flip, bonk
  damage, Industrial bots outdoors, Blast Zone panels, respawn operator picker. 602 tests; smoke and pseudo pass.
- Merged main (PR #11/#12: Blast Zone HUD, scenery, machine blasts, swimming, Kaboomerax) into menu-remaster.
  Earlier screenshots on this branch predate that merge (old HUD and props); retaken with real art afterwards.
  Fixed after merging: scenery wrecks never swapped in room matches (stale explosive objects). 681 tests; smoke
  menus and pseudo drives pass. Run `git lfs pull` after checkout: the new scenery models are LFS.
- Waiting on BAMF69: Junkyard glitch recheck, PLAY code/QR on real internet, whether the tablet runs smoothly.

## 2026-12-01: couch/spectator polish and PC fullscreen (ADR 0009 addendum)
- Split HUD plates smaller, seat tags restrained (stripe chips), spectator bar compact with icon chips.
- PC fullscreen: a chip beside "Esc · Pause" in play (that prompt now in the Blast Zone look) and a pause menu item.
- Verified: check, 757 tests, couch 2/4 and spectator stills (captures/couch/), fullscreen chip enters and leaves
  fullscreen in Chromium, pause item present. Not verified: a real TV across the room, real browsers' fullscreen prompts.

## Next step (specific, first action)
- BAMF69 plays the new menus on a phone and a laptop and dies a few times: is the respawn wait right, are any
  icons unclear? Then `/playtest-report` and tune `TUNING.player.respawnUnlock` / the icons one change at a time.

## Next step (specific, first action)
- TV couch: BAMF69 opens `?tv` on a laptop plugged into the TV (or casts from Chrome on Android), scans with 2+ phones
  and plays a match. Notes: does joining work first time, which view is whose, input lag, is the phone HUD enough.
- BAMF69 plays on her phone and laptop: does the HUD read at a glance, do the strip and picker switch guns reliably,
  are the stamps too many or too few? Also the earlier menu question: is the respawn wait right, are any icons unclear? Then `/playtest-report` and tune `TUNING.player.respawnUnlock` / the icons one change at a time.

**Last updated:** 2026-11-26
**Branch / commit:** codex/level-design (worktree build/level-design) from origin/main 862f84e; work uncommitted
**Engine version:** see `docs/ENGINE.md`

## Current: scenery and level-design pass (2026-11-26)
- All 31 approved scenic models ship and are placed on Industrial Yard, Junkyard and Shark Island, duel and Party
  (design record: `docs/LEVEL_DESIGN.md`). 17 vinish.dev originals unchanged (A-0019); 14 community remeshes
  (A-0026) verified first: each Meshy listing's JSON-LD licence is CC0 with a named creator, download names match,
  11 face counts match exactly; the container retry carries the vinish.dev credit. `python tools/prepare_scenery.py
  [--check]` stages/verifies (1024 px base colour, 512 px other maps; originals kept in assets_src).
- Core: `scenery.ts` catalog with multi-box colliders; layouts in `scenery{Industrial,Junkyard,Island}.ts`;
  levels declare their grenade/health/shield (`designedSupplies`, validated loudly in `levelById`); Party maps still
  get one weapon by each spawn. Concrete stairs to the catwalks, closed 1 m wall slots, model-height car stacks,
  boulder stairs, Gatling back on the ground in the Industrial duel. Bots: hop probe at the real jump peak,
  waypoint routing (`botNav.ts`, level `nav`), near-vertical ledge launch, 12 s Gatling patience.
- Renderer: `game/yeet/scenery.ts` instances static models, clones animated/explosive ones (Box Truck burns into the
  Burned Out Truck), hides props.ts stand-ins, ?noart draws colliders.
- Verified: see the latest entry in the session report (check, test, build, prepare_* --check, production art test,
  `node tools/test_level_design_browser.mjs`). Captures: captures/progress/level-*.png.
- Needs a human: route feel at speed, perch sightlines, eight-player crowding, bot behaviour in real matches,
  target-GPU/phone performance (Industrial Party ~330k scenery triangles; software rendering proves loading only).

## Previous art/gameplay continuation (historical)
- Work in `<your checkout>/build/art-integration`. BAMF69 confirmed the parent checkout as his gameplay checkout; its tracked files and untracked art/shopping work are preserved. The main merge is prepared without a commit; props.ts import conflict was resolved keeping projectile previews and static batching. Do not reset this worktree to clear the pending merge.
- ADR 0007 records BAMF69's confirmed rules: slot 0 left-hand shield + shared hip Pea Pistol, frontal bullet block, half frontal knockback and hip blast damage, aimed two-handed viewport/holstered pistol and no frontal blast damage. V / touch HEAL / D-pad Up spends one of three carried health uses, 3 s full recovery, 10 s cooldown afterward; damage/movement do not interrupt, death cancels and resets to starter gear with no drops. Map pickups retain 6 s weapon / 12 s health timers and refill without stacking. Shared HUD, prediction, snapshots and bots use the same state.
- The accepted weapons/Tactical operative and first-person fits are retained. Source GLBs are preserved. Ten DEV-only texture exports total 5,310,428 bytes instead of 78,885,652, with mesh/node/accessor/material/metadata identity tests. Shield's baked opaque viewport has a runtime cutout aligned to its existing window; health uses the reviewed preview in development and a procedural fallback in release/noart. No grip-editor JSON has arrived: final third-person grip application remains pending.
- A-0019 enables eight verified original Vinish props (2,173,944 bytes total), with embedded metadata/clips retained, hashes and visible credits. Industrial: mixer/conveyor/toilet/skip. Junkyard: skip, jumpable crate step, drums. Island: nonblocking wildlife. Layout/collision data is shared by client/server; primary lanes, spawns, supplies, launch platforms and current shark are preserved. Scenery batches load only needed files. Unmatched Meshy scenery/equipment source chains remain release-blocked and DEV-only (A-0020); no paid generation or new dependency.
- Verified so far: 530 tests / 52 files, types and 11 shader recipes. Real keyboard/touch healing and shield controls; all three rendered scenery batches; noart collision; two real WebSocket clients agree on shield/pistol/health/cooldown. Junkyard step was lowered after its initial height slightly exceeded the actual jump peak, and the grounded-approach jump/recoil route now passes. Production Industrial smoke with an art-preview URL flag passed without fetching gated source art (16,103 KB build before the final crate-scale adjustment); final recheck recorded below.
- Human review still needed: final scenery composition/sightlines/traversal, shield/healing balance, touch/controller feel and target-GPU performance. Browser checks used software rendering; no frame-budget claim. Captures: captures/progress/{approved-shield-pistol-preview,approved-shield-viewport-preview,shield-third-person-hip,shield-third-person-braced,approved-health-pack-application,scenery-industrial-review,scenery-junkyard-review,scenery-island-review,equipment-scenery-production}.png. Source/audit details: ART_GAMEPLAY_REVIEW.md; prepare with tools/prepare_scenery.py and tools/prepare_art_previews.py. The updated local server is run with npm run duel from this art worktree at https://localhost:5180/?art-preview=approved. Work remains uncommitted.

## Earlier project notes (historical)
Final continuation validation: 530 tests / 52 files passed after the jump-route adjustment; final type check and 11 shader recipes passed. tools/test_equipment_scenery_browser.mjs passed keyboard/touch equipment and all three scenery/noart collision cases; its --art-only pass verified accepted shield hip/braced/third-person poses and health-pack application, including the runtime viewport shader without console errors. tools/test_equipment_network.mjs passed again against the restarted final server, and https://localhost:5180/ returned HTTP 200. Production Industrial smoke with art-preview=approved passed without errors; final rebuilt package is 16,103 KB. The treatment HUD now explicitly says equipment is holstered. CREDITS and THIRD_PARTY_LICENSES generation checks and both staged/unstaged diff checks pass. No target-GPU frame-time claim, paid work, commit or push. Server session runs from this art worktree; parent main remains 6983335 with only its original three untracked entries.


## Where we are
The toy is playable (Toy tier, nothing committed yet for it). One gray-box room: Pea Pistol, Boomstick, Spin Doctor and a Gatling Copter prototype, five target dummies that get knocked flying and respawn, wall-bonk stun with stars, comic pops, kill feed. After playtest 1: recoil raised (Boomstick and copter x2), first-person arms and legs with per-gun recoil poses. After playtest 2: right-click aim (braced fire vs full-yeet hip fire, Spin Doctor scope), Pea Pistol hop + visible blowback, copter turns right and wobbles. After playtest 3: levels (Sandbox; Fight Back with shooting dummies, pickups and a Boomstick-only Gatling tower), twist-based aiming with zoom knock-out, run-and-gun tumbles with a third-person camera, arm glitch fixed. check, test (299) and smoke pass.

## What changed last session
- Built the toy: engine-free sim in `src/core/yeet/` (tuning, arena, sim, autoplay) with 16 tests; the play world `src/game/YeetWorld.ts` plus `src/game/yeet/` visuals and `src/game/fpsInput.ts`; `?play` in `src/shell/app.ts`; removed the kit's `src/game/Game.ts` prototype.

## Current task
- Duel netcode first build is in (ROADMAP Now): `npm run duel`, then two windows on `?play&level=duel`. Next: BAMF69 plays it laptop-vs-laptop, then with the phone (touch controls are still a Next item); then the three duel modes.
- 2026-11-21: moved to the Vertical slice tier ("Move on anyway", no recorded 2-minute playtest). Slice brief agreed (docs/VERTICAL_SLICE.md Decisions). Gunblades first build is in (keys 5/6, F slash; Sandbox has both, Fight Back has them as pickups on the flanks). Hold-F moves added (TUNING.reaper.hook/yeetreap, TUNING.sakura.dash/ultra). Next: BAMF69 plays them; poses (reversed blade, hook) are not yet checked in a still.
- ROADMAP Now: playtest and tune the toy.

## Earlier next step (historical)
- BAMF69 plays it (`python tools/dev.py run`, click to lock the mouse) and pastes notes; run `/playtest-report`, then tune `src/core/yeet/tuning.ts` one change at a time.

## Open questions / decisions pending
- Copter now climbs ~100 m in 5 s at full thrust: watch whether hovering still works in play.
- Twist amounts, tumble chances and AI timing are Claude's picks (TUNING.weapons.*.twist, TUNING.tumble, TUNING.ai): confirm in play.
- Decided (BAMF69, 2026-11-21): the Gatling Copter never tumbles you when fired on the run.
- Playtest 5 on branch feat/reload (from main 8d10b5d): airborne x2 kick/twist, COPTER YEAT, magazines + reload.
- The ?operative art experiment (Quaternius SWAT model, Meshy trials) lives on its own branch, feat/operative-art,
  built on feat/reload. The raw 265 MB "Modular Men" pack stays local and is gitignored (CC0, re-downloadable).
- "Gunshots seem late" (playtest 4): files and scheduling are immediate; asked for the lowest latency and log it ("audio latency: ..." after the first click, ?debug not needed). Ask BAMF69 if it is better; if not, check the logged output latency.
- Placeholder sounds are in (BAMF69 asked): balance by ear in play; tune recipes in tools/audio/yeet_sounds.py and rerun it.
- Pointer lock, mouse look and the feel on a real GPU are not verified by a test (headless smoke cannot click-lock); first human run checks them.

## Known broken or flaky
- Sound captions are not shown yet (the events carry captions; the dialogue build step is not wired).
- The kit's first-run telemetry consent prompt appears once over play; smoke stills use `--data-dir captures/smoke-data` (consent no) to avoid it.

## Commands that matter right now
```
python tools/dev.py run
python tools/dev.py check
python tools/dev.py test
python tools/dev.py smoke --query "play&autoplay" --until YEET_AUTOPLAY_DONE --timeout 90
```

## Context a fresh Claude needs
- Concept art, keyframes and pitch videos live in `docs/concept/` (videos and the zip are gitignored: too big).
- Original designs only: GoldenEye-style feel, never its assets, characters or maps.
- Feel numbers: `src/core/yeet/tuning.ts`. Debug hooks: `docs/ARCHITECTURE.md` "Debug tooling".

- 2026-11-24: Vinish asset intake: four VFX atlases with runtime pink remapping, seven OGG combat sounds, rebuilt captions and visible credits (A-0016/A-0017). Re-download with `python tools/fetch_vinish.py`. New logic/provenance tests in `tests/vinishVfx.test.ts`. Verified: check (types + 11 shader recipes), 467 unit tests, gameplay muzzle capture and impact/explosion/slash browser smoke captures without errors. Build about 13 MB. Sound mix still needs BAMF69 to judge in play.

- 2026-11-24: Level aesthetics/Party layouts: CC0 Poly Haven sand, rock, asphalt, corrugated iron and concrete (15 optimised 512 px PBR maps, A-0018). Original duel geometry retained; `island-party`, `industrial-party`, `junkyard-party` selectable in Arenas, eight spawns each, 3.79–3.85x ground footprint. Static rooms/cars batched; lane markings and overview/cutaway via `?mapview`. Verified check (types + 11 shaders), 479 tests, browser smoke of all three Party levels and original Shark Island, credits current. Build 13,904 KB. Next: traversal/sightline playtest. Preview captures: captures/progress/{island,industrial,junkyard}-party-overview.png.

- 2026-11-24: Quick Play/Make a Room: public directory with exactly eight combatants, alternating easy/medium vacancy bots, human replacement and disconnect refill. Custom map, 2–8 capacity, visibility, bot fill, kill target, limited lives, timer and Ring Out infinite HP (Shark Island); authoritative results and owner rematch. Room handshake precedes world loading. Existing duels keep their original behavior. New ADR 0005; frontend options localized in en/fr. Fixed input validation, warm-up score reset, eliminated-player prediction backlog, explicit page-leave cleanup, and room controls being covered by the pause overlay after switching tabs. No new dependencies.
  Validation: 490 unit tests pass; type/shader checks pass; production build 13,923 KB; live eight-client socket test passes (full-room overflow, replacement, disconnect fill, private isolation, malformed messages). Chromium room-flow check passes: four modes, authoritative Ring Out map/HP, two clients in one room, bot labels, disconnect refill and offline eight-combatant play, with no page errors. Browser helper uses a 960×600 viewport and 30 fps setting to reduce load; initial attempts stalled under memory pressure and exposed the pause-overlay issue above. Credits current. Screenshots: captures/progress/{make-room-options,ring-out-room,quick-play-online,quick-play-eight}.png. Public internet matchmaking still requires deploying the backend and HTTPS `/duel-ws`; use `npm run duel` locally. Static-only hosting falls back to labelled offline Quick Play, with private PeerJS invitations retained. Human game-feel, mobile and internet network playtests remain.
  Final wrapper smoke: `python tools/dev.py smoke --query "quick&offline" --until YEET_LEVEL_READY --timeout 90` reached the boot and level-ready markers without errors.

- 2026-11-24: Coliseum/couch/spectators/highlights implemented (ADR 0006). New `coliseum` map: 104 m circular open-air layout, three raised concentric perimeter rings, four stairs and eight spawns; selectable in room setup, Arenas and public matchmaking. User approved 2–4 player split-screen, keyboard/mouse for Player 1 and gamepads for others; all-gamepad option also available. Couch setup reuses map/rule/bot-fill controls, runs one local authoritative Room, and uses separate device input, cameras, guns and HUDs. Three-player games clear the unused quadrant. `ArenaWorld` also supplies read-only spectator player-follow/overview views; WebSocket and peer rooms keep watchers separate from combatant slots and cap them at 16. Watcher inputs/rematches are ignored.
  `HighlightRecorder` chooses the greatest actual 3D speed across active, living combatants, with a bounded 10 Hz transform history and exact peak. Configured rooms and couch games automatically play a skippable slow-motion “Yeet of the match” at the end, with a rewatch button and rematch reset. Replay does not reconstruct projectile trajectories, debris or sound events. HUD/replay speed reads “yeters per second”, using the previous numerical scale. Physical movement tuning is unchanged. No new dependencies/assets or deployment.
  Verified: 498 tests, including full-circumference ring continuity; type check and 11 shader recipes; real WebSocket test including a spectator in a full eight-human room; Chromium virtual-pad isolation, couch replay/skip/rematch, 2/3/4 viewport setup, standard Quick Play end replay/rematch and spectator switching/overview. The final Quick Play/spectator checks ran with `node tools/test_couch_browser.mjs --quick-only`; hot reload is disabled and the helper now waits for the actual world to finish loading before inspecting it. Initial test attempts exposed bot interference in the input-isolation fixture and development reload/readiness races; these were corrected in the helper. Visual QA closed narrow chord seams between ring tiers. Final production smoke `python tools/dev.py smoke --query "play&couch=4&noart" --until YEET_LEVEL_READY --timeout 90 --data-dir captures/smoke-data --screenshot captures/progress/coliseum-couch-four.png` passed without errors; build 13,945 KB. The data directory suppresses the first-run consent dialog for capture. `git diff --check` passes. Captures: captures/progress/{coliseum-couch-two,coliseum-couch-three,coliseum-couch-four,coliseum-spectator,yeet-of-the-match,quick-play-highlight}.png.
  Remaining human validation: physical controllers, four-player performance on the target TV/laptop, camera feel and arena traversal. Tests use virtual standard-mapping pads; frame-time/minimum-hardware performance was not measured. Phone-as-controller pairing and grouped online couch matchmaking are future work. The local test server started for verification was stopped afterward; run `npm run duel` for network rooms.

- 2026-11-24: Solo Party playtest pass (report in PLAYTEST_LOG.md). Fixed industrial fence/warehouse coplanar faces, authoritative grenade/pistol viewmodel resync, pickup starvation (weapons respawn in 6 s, extra Party supplies), seeded safer randomized spawns, and island bot retreat/recoil edge checks. Added green health packs (50 HP, 12 s respawn) and the Yeet Shield (slot 0; aim guards frontal damage/force, fire bashes; flanks remain vulnerable). Grenade radius 4.2→8 m; aimed throws 27 vs hip 16, with a static-world fuse/bounce trajectory and blast-area guide. Shotgun cone 0.09→0.15 rad. Pickups spin the actual existing weapon models, rebuilt after art loads. Shark victims freeze visibly for 2 s while a shark approaches, then disappear until respawn; credit is captured on entry. Knockout feedback explicitly says KNOCKOUT/KNOCKED OUT with a distinct sound.
  Added sanitized names (20 characters) and four cosmetic operator color variants in Player & Operator, persisted locally and shared in authoritative rosters. Arenas → Choose opponent count & rules supports 1–7 bots and difficulty. Tab exposes scores in Party/couch and the legacy solo/bot views. Main menu has the existing title art, a neon treatment and two-column actions. Public Quick Play results count down 30 s and offer Next match · new map. The room retains its code/seats/profiles while replacing the sim; transports announce the new round, PartySession hands the live connection to a fresh world, and round-epoch inputs reject stale controls. Private rematches stay owner-controlled. Highlights require a credited kill in the recorded moment; a faster no-kill launch cannot win. Playback opens on a frozen two-second orbit of the actual winner with name/score, then runs the qualifying clip. It remains a transform replay, not reconstructed projectiles/audio.
  Verified: 510 unit tests, types and 11 shader recipes; tools/test_solo_playtest_browser.mjs passed the profile/menu/opponent/score/pickup/heal/grenade/respawn/shark/winner/replay/manual-next/automatic-next flows; tools/test_quick_rotation.mjs passed eight actual human sockets plus a spectator through a credited pistol kill, profile persistence, synchronized map rotation and rejection of previous-round inputs. Initial browser readiness was tightened to wait for the actual gameplay screen, rather than just completion of asset loading. Additional legacy-score/screenshot checks are recorded below. Production Quick Play smoke with real art passed (13,966 KB build before the legacy overlay follow-up), no page errors. Existing helper tools/test_couch_browser.mjs now creates credited kills for replay fixtures. No new dependencies or downloaded assets; separate Meshy work was preserved. New work is uncommitted.
  Human follow-up: replay grenade/shotgun/shield balance, shark timing/readability and island AI on the local server. The last testing session started `npm run duel` for the updated backend and page at https://localhost:5180/; backend port 7357. Frame-time/minimum-hardware performance was not measured.
  2026-11-25 validation follow-up: the awaited-readiness browser run confirmed the profile/solo-combat flow, legacy Tab scores and shark disappearance. The installed Playwright waitForFunction polls a returned Promise as truthy, so async predicates can finish while the game is still loading; both playtest helpers now use Node polling of explicitly awaited page.evaluate booleans. This was verified by the outside-view diagnostic in ignored build/tab-diagnosis.mjs; native Tab events and the score handler were correct. Results clock text now updates in place rather than replacing buttons every second, preserving new-map button stability and focus on slow renderers. The new helper's --quick-only / --legacy-only switches isolate the remaining flows.
  Final verification (2026-11-25): the robust --quick-only browser run passed kill-qualified playback, the frozen two-second winner introduction/name/score, manual new-map rotation, automatic countdown rotation, retained profile and no-kill replay rejection. Final check passed types and all 11 shader recipes; all 510 tests in 50 files passed again. Production Quick Play smoke with real art reached YEET_LEVEL_READY without errors, build 13,967 KB, capture captures/progress/solo-fixes-production.png. Frame time remains unmeasured. The local multiplayer test server was restarted with npm run duel for this handoff; new changes remain uncommitted.

## 2026-12-12: island light and sky, pickup effects, branch look/island-light
- `src/core/yeet/levelLook.ts`: per-level sun, hemisphere light, fog and sky as data (unlisted levels keep the old outdoor look; both worlds read it). Shark Island has a low golden sun, a gradient sky dome with a sun glow (`buildSkyDome` in surroundings.ts, horizon colour = fog colour) and a teal haze. Junkyard, Coliseum and Industrial are next.
- `pickups.ts`: beams fade up and keep the gun's colour; light pulses run out from the pad; sparkles rise; a burst marks a pickup being taken and returning; rarity (`RARITY`, `TIERS`: pistol common up to the Gatling legendary) sets beam height, pulse count and sparkle count. All additive, fewer sparkles and no ground glow on weak GPUs.
- Verified: check, tests, smoke, by eye on the island. Not verified: how the sparkles and bursts look up close or in motion, weak-GPU speed, other levels with the new pickups, phones, ArenaWorld (couch) island look.

## 2026-12-12: Shark Island textures wired, branch art/island-look (A-0059)
- Wired, High only: `sand`/`rock` paints swap to island_sand/island_rock (room.ts, terrainMaterials.ts); `islandShore.ts` draws a shallows ring round every piece of land in the water (UVs walk the round ring's radial profile) and wet bands at the waterline (not on the duel platforms: their sea-stack models carry their own). Prep tool extended. Caustics not wired. Verified: check, tests, smoke on island and island-party at High and Performance, looked at by eye. Not verified: phones, weak-GPU speed, the ring's look from play height, the shallows' strength (tuned by eye once). Old section below is the delivery note.

## (earlier) Shark Island textures delivered, A-0059
- Sources in `assets_src/textures/island/` (not wired in, not in `public/`): `island_sand`, `island_rock` (tiles), `island_rock_wet`, `island_sand_wet` (1024x256, tile sideways only), `island_caustics` (tile), `island_shallows` (ring decal, alpha, centre cut out).
- Next for the level agent: a prepare tool like `prepare_level_textures.py`, a TERRAIN kind per surface, the shallows decal in place of the code-drawn water edge, rock_wet on the lowest 0.5-1 m of platforms and stacks. Known limits are in A-0059.
- This branch was 5 commits behind origin/main when this was done: merge main before the wiring.
