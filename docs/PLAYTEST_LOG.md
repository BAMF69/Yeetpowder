# Playtest Log

> One entry per session. Newest on top. Use `/playtest-report` to add entries and turn them into tasks.
> Playtest = anyone who is not you playing, or you playing with a specific question.

## Replay over private rooms (found in code review, not a playtest)
### 2026-12-08  Build 30e0eb4 (main after PR #80)  Tester: Claude, headless Chromium
Question being tested: does the "Yeet of the match" replay reach players in a private (PeerJS) room?
What happened:
- The match-end snapshot with the replay is about 315 KB. Chromium's WebRTC channel reports a 262,144-byte message
  limit and refused a 400 KB send. The guest also dropped anything over 256 KB.
Outcomes (branch fix/peer-replay-chunks):
- The host cuts large snapshots into pieces and the guest joins them. A 315 KB replay arrived whole, largest message
  16,391 bytes, channel still open. Chose pieces over a smaller clip: the replay keeps all its detail.
- Still to check by people: match end in a private room with an iPhone as a player.

## Group play (summary, recorded at the greenlight)
### 2026-12-07 (report date)  Build: various  Tester: BAMF69 and other players  Duration: not provided
Question being tested: is it fun with other people?
What happened (BAMF69's report):
- Played with other players in person and online, with phones and controllers.
- Many of the earlier playtest notes came from those other players, including entries marked "self".
Quotes (exact words):
- "we've had lots of fun"
Outcome: greenlight to MVP / Release. Next focus: animations, level design and polish, sound.

## Quick Play split-screen playtest
### 2026-12-06  Build fed67e2 (main after PR #60)  Tester: self (BAMF69), PC with gamepads  Duration: not provided
Question being tested: does adding local players to a Quick Play match work?
What happened (observations, not opinions):
- Adding a second player to a solo Quick Play match opened a new loading screen.
- No gun models showed after that (in hand or as pickups).
- A second gamepad had to be added from the menu.
- A gamepad could not close the "Scan for local split-screen" card.
- Split-screen had no kill cams and KO'd operators did not spin in the air.
- Kill cams and Yeet of the match sometimes used the old grips.
Outcomes (branch claude/playtest-couch-fixes):
- Cause of the missing guns: `retainSharedArt` (PR #60) was never called, so the old world's cleanup freed the shared
  gun materials. Weapon, equipment and operator art now load through `sharedModelLoader` (retained). Likely also
  why split kill cams looked empty: the replay figures share that art.
- Add local player swaps the world in place (`ThreeHost.swap`): the last frame holds while the split world loads.
- Press A on a controller to join: solo Quick Play (`core/yeet/padJoin.ts`), online split and local couch. START
  stays pause.
- SELECT / BACK on any pad, or the menu item "Hide / Show local join code", toggles the join card.
- Split-screen figures spin head over heels when knocked out (`core/yeet/koRoll.ts`, shared with YeetWorld).
- Replay frames record aim, stance, slash, hook, healing and tumbling, so replays pick the live third-person grip.
- Not verified: real gamepads (tested with fake ones in Chromium), online (non-offline) rooms.

## Phone and tablet playtest 2
### 2026-11-29  Build ce27fc2 (main after PR #16)  Tester: self (BAMF69), iPhone and old tablet  Duration: not provided
Question being tested: Is it fun yet, and do the phone fixes from PR #16 hold up?
What happened (observations, not opinions):
- The room card is still too big on the phone.
- Switching weapons can start a gun already aimed.
- Stamps (stickers) always pop up in the same place.
- Shake-to-grenade-slash on mobile does not aim at anyone; Reaper's shake near an enemy does not seem to start the yeetreap.
- Yeet of the match picks the shooter's speed, and the camera follows the shooter.
- Old tablet: smoother than before, but loading takes much longer. Coliseum is choppy. Junkyard is smooth, but the floor glitches from high up.
- Fullscreen is only offered in play, not on the landing page, menus or loading screen.
- The rocket launcher does not fire its rocket model, and aiming does not show a scope.
Requests (tester preferences):
- Room card collapses to the room code, Invite and Players; each one opens its own details.
- Switching weapons always starts unaimed.
- Stamps land in varied places.
- Mobile grenade slash auto-aims at an opponent; a bigger yeetreap grab range on mobile.
- Yeet of the match: the KO'd player's speed, with a spectator camera following them and keeping the shooter in frame.
- A fullscreen button everywhere on tablets.
- The rocket launcher fires its projectile model; aiming gives a zoomed rectangular digital scope like the sniper.
- Bonks do 30 % less damage.
Quotes (exact words):
- "it should collapse down to just a room code, invite button, and players button, each expanding to show their details"
- "the game seems to run much smoother on my old tablet but load times seem a lot longer"
- "bonks do too much damage lets reduce it by 30%"
Pain points (ranked, one tester):
1. Room card covers play on the phone. Experiment: a collapsed card of three chips.
2. Feel bugs: aim carried over on switch; yeetreap and grenade slash miss on touch. Hypothesis: the aim flag is not reset on switch; the touch grab range uses the mouse-aim cone. Tunables: TUNING.reaper.hook range, touch assist.
3. Coliseum choppy, slow loads on the tablet. Hypothesis: Coliseum draws many separate ring pieces (draw calls); loading waits on all the scenery and textures. Experiment: /perf-pass, count draw calls per map.
4. Junkyard floor glitch from high up (seen again after 2026-11-28). Hypothesis: z-fighting with too small a camera near-plane-to-far-plane ratio. Experiment: raise camera.near or a logarithmic depth buffer.
5. Yeet of the match picks the wrong player and camera.
6. Rocket launcher projectile and scope; stamp placement; fullscreen everywhere; bonk damage -30 %.
Outcomes (2026-11-29, branch menu-remaster):
- Room card: collapsed to three chips (room code, Players, Invite), each opens its details. Done.
- New gun starts unaimed; stamps land at random spots (HUD_TUNING.stamp.jitter*); bonk damage 7 / 1.05 / 28. Done.
- Reaper shake: dashes in from up to 3 m past hook range (TUNING.touch.shake.reapReach); Kaboomerax flip homes. Done, not felt on a phone.
- Yeet of the match: the KO'd player's speed (their flight up to 2 s after the KO), spectator camera on the victim with the shooter in frame. Done.
- Rocket: AT-2X model 1.1 m with a slimmer flame; aimed: digital sight, fov 24, range readout. Done.
- Fullscreen button on title, menus and loading (touch devices that allow it). Done.
- Coliseum choppy: cause found, 848 collision boxes tested by every move and ray. Grid added: sim step 1.34 -> 0.19 ms. Done.
- Junkyard floor: outer ground sinks 15 cm and is depth-offset. Not verified (software rendering hides z-fighting).
- Load times: a first match downloads ~14 MB (weapon art 8.3, audio 3.2, VFX 1.4); bandwidth-bound, parallel loading
  did not change a throttled 20 Mbps test (13.7 s). Then the weapon and operative art was moved after the start (code-built
  guns until it arrives, `applyArt` in YeetWorld; test runs wait for it, ?art-stream forces streaming): 9.4 s to play,
  art in 3 s later. Done; music and VFX still load before play.

## Tablet playtest
### 2026-11-28  Build addbe63 (main after PR #10)  Tester: self (BAMF69), old tablet  Duration: not provided
Question being tested: Is it fun yet, and does the new menu remaster hold up on a tablet?
What happened (observations, not opinions):
- PLAY from the menu put her in an offline match, with no join code or QR.
- Overall performance on the old tablet was slow and choppy.
- Industrial Yard: a blown-up truck did not show as burned out; barrels did not change colour after exploding; exploded mixers and air compressors were not replaced by scrap.
- Junkyard: flying high, the asphalt glitched and the texture extending under the play area showed through.
- The grenade landing circle is far larger than the landing spot.
- Firing the Gatling Copter without touching Fire did not show the Fire button pressed.
- Industrial bots mostly stayed inside.
Requests (tester preferences):
- Respawn screen: tapping the operator icon opens the full operator menu.
- Spin Doctor: firing while aimed drops you out of aim.
- Less Gatling twist and random recoil for mobile players.
- Grenade guide: show only the first landing point, not the bounce or blast area.
- Shaking the device with the Kaboomerax (Rocket Axe) does grenade flips.
- Shake sensitivity: the new default should be today's 1.5x, and the top setting twice that.
- Bonks (wall hits) do damage.
- Pause menu, Yeet of the match / end-of-match screen and the players scoreboard match the new menu and HUD look.
Quotes (exact words):
- "Pushing play from the menu is putting me in an offline match - it should be online and have a join code and qr."
- "Overall performance on my old tablet is slow and choppy."
- "The circle showing where grenades will land is way too big - it doesn't need to account for bounce, just the initial landing point."
- "The ais on industrial mostly stay inside and should come outside more."
Pain points (ranked, one tester):
1. PLAY gives an offline match (online play is the point of Quick Play). Hypothesis: the tablet ran a static build with no match server, and connectParty() falls back to localParty() for "quick". Experiment: fall back to a browser-hosted room (PeerHost, as private rooms already do) with its code and QR.
2. Slow and choppy on an old tablet. Hypothesis: GPU fill rate (full-resolution pixel ratio, shadows, the 8-player Party maps, VFX atlases). Tunables: renderer pixel ratio cap, shadow map size, frame cap. Experiment: /perf-pass; measure on a throttled browser, then add a "Low" quality preset and pick it automatically on weak devices.
3. Destruction does not show (truck, barrels, mixers, compressors). Hypothesis: the reviewed scenery models (A-0019) are drawn over the procedural props, and only the procedural props switch to a wreck. Experiment: hide or swap the scenery model when hazards.ts reports wreckT > 0.
4. Junkyard ground glitch from high up. Hypothesis: z-fighting between the asphalt and the large ground plane under it (coplanar, depth precision falls off with distance). Experiment: offset the outer ground a few cm down, or polygonOffset.
5. Grenade guide too big. Hypothesis: the guide draws the 8 m blast radius at the final resting point. Experiment: draw a small marker at the first bounce point only.
6. Touch feel: Spin Doctor stays aimed after a shot; Gatling twist and wobble too strong on touch (TUNING.touch.recoil.wobble 0.35, copterTurn 0.6); the Fire button does not light up for auto-fire; shake too weak (TUNING.touch.shake threshold); Kaboomerax has no shake move.
7. Bonks do no damage. Tunable: add TUNING.bonk.damage (hp per hit, maybe scaled by impact speed).
8. Industrial bots stay inside. Hypothesis: bot goals favour the nearest pickups and cover, which are indoors. Experiment: weight outdoor pickups and lanes in bot goal choice.
9. Look consistency: pause menu, end-of-match and Yeet of the match screens, players scoreboard, and tapping the respawn screen's operator icon to open the full picker.
Delight moments:
- None reported this session.
Metrics (deaths per section, time to first success, quits): not recorded.
Implementation outcomes (branch menu-remaster, 2026-11-28):
- PLAY without a match server now hosts a browser room (Quick Play rules) with code and QR; offline only if that fails. Not verifiable here (no PeerJS broker from the container).
- Performance: core/quality.ts. Touch and small devices start Low (1x pixels, no antialias, no shadows) and the resolution adapts to frame time. Not measured on the tablet.
- Destruction: confirmed and fixed after merging main (which added machine explosives and wreck/scrap models). SceneryViews held stale explosive objects once room snapshots replaced them, so in every room match (online, browser-hosted, offline bots) the models never swapped. Fixed: 16/16 wreck, 9 swap to wreck/scrap models (captures/progress/wreck-before/after, real art).
- Junkyard: lane paint lifted 4 cm with a depth bias; no glitch reproduces in software rendering. Recheck on the tablet.
- Grenade guide shows only the first landing (0.6 m marker). Spin Doctor's aimed shot ends aiming. Touch Gatling copterTurn 0.6 -> 0.35, wobble 0.35 -> 0.2. FIRE lights whenever any finger fires. Shake threshold 13 -> 8.7 (old 1.5x is the new normal; top setting 2x that). Kaboomerax shake = grenade flip.
- Bonks hurt: 10 + 1.5 per m/s over the bonk speed, max 40; a bonk KO is credited to the launcher.
- Industrial bots: on main's reworked layout, yard share after the first 20 s goes from 7% to 24% (Party) with TUNING.bot.gatlingRange alone. Roam spots were tried and removed (they lowered it to 17%); the duel layout was already ~65%.
- Pause menu, room card and results, Tab scoreboards, couch toolbar and kill banner, and Yeet of the match now use the Blast Zone look; the respawn portrait opens the full operator picker.

## Solo Party playtest
### 2026-11-24  Build 19a8f7f  Tester: self (user)  Duration: not provided
Question being tested: Is it fun yet? Solo Party playtest.
Observations reported:
- Industrial warehouse walls flicker between textures and gray. After dying with grenades, a grenade remained visible while firing pistol shots. Weapon pickups became scarce partway through a match.
- Island bots walk backward off edges. Respawns repeat the same location. Knockouts are hard to distinguish from nonfatal launches.
Requests (tester preferences):
- Name/operator selection; health packs; a shield weapon; actual rotating weapon models for pickups; random respawns; opponent count in arena setup; Tab scoreboard; a more dramatic main menu.
- Larger grenade AoE and shotgun cone. Aimed grenades throw farther and preview their landing point. Shark approaches for two seconds before eating the player, who then disappears.
- Highlights require at least one kill in the moment. Start with a two-second frozen winner orbit showing name and score, then play the highlight.
- Quick Play starts a 30-second next-match countdown at results and offers a new-map button.
Exact quotes:
- "the wall inside the industrial warehouse is glitching in and out between textured and plain gray"
- "when i respawned after dying while using grenades I still saw the grenade in my hand but it was firing like it was the pea pistol"
- "the ai needs to do a better job of not stepping backwards off the island map"
Ranked experiments:
1. Correct duplicate fence/warehouse faces and synchronize displayed weapons to authoritative state each frame (rendering/respawn hypotheses).
2. Restore weapon availability with timed pickup respawns; add safe randomized spawns, healing and island edge steering.
3. Tune grenade blast radius 4.2→8 and shotgun spread 0.09→0.15, verifying each independently in simulation.
4. Add profiles, shield, opponent counts, score access, round rotation and the revised kill-qualified replay flow.
Implementation outcomes: removed overlapping warehouse/fence faces; display weapons now follow authoritative state after respawn/reconciliation. Weapons return after 6 s, health packs after 12 s, and Party maps have extra weapons. Health packs heal 50 HP. Grenade blast radius is 8 m (was 4.2), aimed throw speed 27 (hip 16), and shotgun spread 0.15 rad (was 0.09). Added the directional Yeet Shield, profiles/operator color variants, opponent-count setup, scores on Tab, a redesigned menu, random safer respawns and island-edge avoidance. Sharks approach for 2 s before knockout/disappearance. Kill-qualified highlights receive a two-second frozen winner orbit; Quick Play rotates maps after a 30 s countdown or the next-map button. See HANDOFF.md for verification. Human balance/feel remains to be replayed.

## Template (copy)
```
### YYYY-MM-DD  Build <version/commit>  Tester: <name or "self">  Duration: <min>
Question being tested: 
What happened (observations, not opinions):
- 
Quotes (exact words):
- 
Pain points (ranked):
1. 
Delight moments:
- 
Metrics (deaths per section, time to first success, quits):
- 
Decisions / tuning changes:
- 
Tasks created (ROADMAP):
- 
```

## Entries
### 2026-11-22  Build art pass 3 (feat/reload 789127b)  Tester: self (BAMF69)
Quotes (exact words):
- "when the gatling gun zooms in just move it to the center but keep it low, so it doesn't move up into where the crosshair would be. currently it blocks view of what you're shooting at"
- "for the reaper kick cartwheel to the right (D) the camera should spin clockwise"
- "I'm also not seeing the camera pop out to third person on hero landings"
Decisions / tuning changes:
- Gatling aimed: slides to the middle at hip height and straightens (HOLD.copter.aim in viewmodel.ts) instead of rising to put the barrel under the crosshair
- Cartwheel camera roll follows the strafe: the flip event carries side (+1 right, -1 left); right spins clockwise (test added)
- Hero landing pop: it worked in a test run (?hero), but the C toggle and aiming could cancel it; hero landings now ignore both (reduce motion still stops it). Ask BAMF69 whether C was off.
### 2026-11-22  Build art pass 2 review (feat/reload f8f686a)  Tester: self (BAMF69)
Question being tested: do the first-person arms and weapons match the concept art?
Quotes (exact words):
- "the gatling gun and reaper's scythe are too small"
- "the gatling should be held underhand, not like a pistol"
- "the camera pop to 3rd person is too frequent"
- "the models are more crude than I expected. I was hoping for things to look more like the concept art"
Decisions / tuning changes:
- Weapons rebuilt from bevelled side profiles to the keyframes' silhouettes (gunModels.ts): Gatling = boxy body, rear D-handle, top carry handle, ammo box and belt, six barrels with two clamps; Reaper's Kick = scoped rifle with a slotted handguard and collar plus a giant crescent blade (was a wooden shaft)
- Gatling held at the hip, 1.4x the other guns' scale, right hand on the D-handle and left hand cradling it from below (on the top handle, the left arm hid the barrels)
- Fingerless gloves with skin showing (the keyframes' operative)
- Launch camera kick-out only for launches of 18 m/s or more (YEET fires at 13), cooldown 2 -> 6 s (KICK in YeetWorld.ts)
Tasks created (ROADMAP):
- BAMF69 plays it and checks the new looks and the camera pop rate
### 2026-11-22  Build art pass 2 rework (uncommitted, on f8f686a)  Tester: self (BAMF69)
Quotes (exact words):
- "when firing the pea shooter zoomed in the wrist should still kick back/up"
- "on the boomstick knockback I want to see the players legs in first person"
- "the right hand should be on the back (likely not visible in first person) and the left hand on top, like the attached image"
- "the camera should pop out on hero landings"
- "why is the triangle budget set so low?"
Decisions / tuning changes:
- Aimed Pea Pistol keeps 75% of the wrist snap (FLIP.aimed in viewmodel.ts; was cut with the arm blowback to about 18%)
- Boomstick launches never pop the camera out, and the legs swing into view in full even on aimed shots
- Gatling: right hand on the rear D-handle (out of view), left hand on the top carry handle, gun angled in so the barrels show past the arm
- Hero landing pops the camera out for the whole kneel (startKick with a hold), and your body sinks into the kneel
### 2026-11-21  Build duel netcode first build (feat/reload bede7bb)  Tester: self (BAMF69)
Question being tested: (requests; multiplayer not tested yet: "I can't test multiplayer right now")
Quotes (exact words):
- "when you land after a reaper's kick backflip your character does a hero landing on one knee that takes a moment to stand up from"
- "make it so sakura dash firing allows you to travel upwards if you are looking up"
Decisions / tuning changes:
- Hero landing after a Reaper backflip: eye drops 0.7 m, no moving or jumping for 0.6 s; shooting and slashing still work
- Sakura dash-fire follows your aim upward (level when looking down). Side effect: it climbs to ~19 m, so the Sakura can reach Fight Back's Gatling tower (asked BAMF69 whether to keep it Boomstick-only)

### 2026-11-21  Build gunblade hold moves (feat/reload, uncommitted)  Tester: self (BAMF69)
Question being tested: Do the hold-F moves work?
Quotes (exact words):
- "the dash stance with the sakura has the blade bouncing around all crazy, not in a static hold position"
- "it shouldn't trigger an ultraslash if you don't dashfire or if you've slowed down to normal running/walking/stopped speeds. if you are still moving fast it should expend all your remaining ammo rapid fire"
- "yeetreap is awesome"
Delight moments:
- YEETREAP
Decisions / tuning changes:
- Bug fixed: the stance added its blade turn every frame instead of setting it (the bouncing blade)
- ULTRASLASH only after a dash-fire and while faster than 12 m/s (above a sprint); it rapid-fires every round left (one wide cut per round, 0.07 s apart, the last knocks hard), then the spin-reload

### 2026-11-21  Build gunblades first pass (feat/reload, uncommitted)  Tester: self (BAMF69)
Question being tested: Do the gunblades feel like the skill showcase?
Quotes (exact words):
- "the sakura rush is super satisfying"
- "the reaper's kick is super interesting and I think has the potential for some high skill gameplay"
- "both are fun"
- "if you hold F you can wrap the scythe around an enemy and then fire to do even more damage and trigger a yeetreap"
- "holding F with the katana allows you to execute a dash slash - the player holds the blade backwards and fires to propel themselves forwards and then if they still have at least 1 shot in the chamber when they release F it uses the last shot to perform an ultraslash"
Delight moments:
- The Sakura revolver-cancel rush
- Reaper's Kick flips: room for high-skill play
Decisions / tuning changes:
- F press still slashes at once; holding F past 0.2 s starts the new move
- Reaper hold F: hook the nearest dummy in front (3 m), pinned on the scythe; Fire = YEETREAP (heavy damage, launch); release = drop
- Sakura hold F: blade reversed (dash stance); each Fire propels you forward; release with a round left = ULTRASLASH (spends it)

### 2026-11-21  Build 8d10b5d + playtest-5 changes (feat/reload, uncommitted)  Tester: self (BAMF69)
Question being tested: (requests, not a play session)
Quotes (exact words):
- "if you fire the pea shooter or sniper while airborne the knockback and twist should double"
- "change \"copter heat\" to \"copter yeat\""
- "guns should have to reload - pistol can be 9 shots, shotgun 2, sniper 5, gatling 200. for now guns can have infinite ammo"
Decisions / tuning changes:
- Pea Pistol and Spin Doctor: airborne shots kick and twist x2. Their mid-air upward kick stays capped (pistol 1 m/s,
  Spin Doctor 4 m/s): uncapped, chained Spin Doctor floor shots climbed to 72 m, past the Boomstick-only tower
- HUD: COPTER YEAT
- Magazines: 9 / 2 / 5 / 200, infinite reserve; reload 1.0 / 1.4 / 1.8 / 3 s; reloads on its own after the last
  round or on an empty trigger; R reloads early; switching guns cancels a reload. Respawn moved from R to Backspace

### 2026-11-21  Build playtest-3 changes (uncommitted)  Tester: self (BAMF69)  Duration: a few minutes
Question being tested: Do the new aiming rules, tumbles and Fight Back work?
Quotes (exact words):
- "if you're holding right click you can zoom back in after the recoil animation without having to click it again"
- "add the ability to sprint for a few seconds by holding shift, firing while sprinting doubles your chances of a tumble"
- "add a tooltip when you're tumbling - \"Plant your feet to avoid getting blown off balance by YEETPOWDER\""
- "replace the landing page with the logo"
- "when scoped firing the spin doctor you should still spin around"
- "many of the gunshot sound effects seem late"
Pain points (ranked):
1. Gunshot sounds feel late
2. Zoom knock-out should come back on its own while right click is held
3. Scoped Spin Doctor should still spin
Decisions / tuning changes:
- Zoom comes back 0.45 s after a shot if right click is still held
- Sprint: Shift, 11 m/s for 3 s, refills after a short rest; firing while sprinting doubles the tumble chance; bonk threshold 9 -> 12 m/s so sprinting into a wall does not stun
- Tumble tip shown while tumbling (her words)
- Title screen is the logo (AI-generated art: logged A-0002, pre-generated)
- Spin Doctor aimed twist 0.15 -> 0.7 of hip
- Late sounds: files start within 1 ms and play the same frame as the shot; requested the lowest audio latency and log it; fixed clicks lost on frames with no sim step (monitors over 120 Hz). Not verified by ear

### 2026-11-21  Build 9d0186c (feat/toy)  Tester: self (BAMF69)  Duration: a few minutes
Question being tested: Do aiming, the visible kicks and the new sounds work?
What happened (observations, not opinions):
- A second arm appeared to stick out of the guns (bug: the right sleeve was always 1 m long).
Quotes (exact words):
- "it now looks like theres a second arm sticking out of the guns"
- "the pistol should still have more kickback"
- "I don't like the kickback reduction of the scoped in shots ... make sense from a physics standpoint - if hip firing causes your body to swing around to the right then when you're scoped in and the gun is more centered, the blowback doesn't twist you as much"
- "I want there to be a penalty for run-and-gunning so if you fire while moving theres a chance it will send your body spinning - blow the camera out to third person and watch yourself tumble. except for the gatling copter firing while zoomed in should force you out of zoomed mode"
- "keep the current level as a sandbox level and make another level where the target dummys fight back and you only start with pistol and shotgun. you can find the sniper on the ground and you can find the gatling cannon up on a platform you can only access using the shotguns kickback"
Pain points (ranked):
1. Extra arm through the guns (bug)
2. Aimed shots lose too much push; should differ by physics (twist), not by strength
3. Pea Pistol kick still too small
Delight moments:
- (none noted this round)
Metrics (deaths per section, time to first success, quits):
- not recorded
Decisions / tuning changes:
- Sleeve bug fixed (shared scratch vector normalized in place)
- Recoil model: every hip shot twists you right (the gun sits right of your centre); aimed shots keep the full push with little twist; spread stays tighter when aimed
- Pea Pistol recoil up; mid-air pistol shots push less (hover-skip, GDD) so the pistol cannot climb to the Gatling platform
- Run-and-gun: firing while moving fast may knock you into a tumble (third-person camera; first person with reduce motion). The copter is exempt; firing it knocks you out of zoom instead
- New level "Fight Back" (Play) beside the old room (Sandbox): dummies shoot back, start with pistol + shotgun, sniper on the ground, Gatling on a platform only a Boomstick launch reaches
Tasks created (ROADMAP):
- Replay both levels after these changes

### 2026-11-21  Build toy + playtest-1 changes (uncommitted)  Tester: self (BAMF69)  Duration: a few minutes
Question being tested: Do the stronger recoil and the visible arms and legs sell the launches?
What happened (observations, not opinions):
- The Boomstick launch with arms and legs flung into view landed.
- The Pea Pistol hand vanishes the instant it fires and then lowers back in; the kick itself is never seen.
Quotes (exact words):
- "hahaha the shotgun is amazing"
- "please add the ability to right click aim to every gun"
- "the pistol should push the player back some and I cant see the hand kick back, it just disappears on firing then lowers back into screen"
- "the gatling copter should be harder to aim and cause the player to rotate right when firing"
- "is there any sound?"
Pain points (ranked):
1. Pea Pistol: no push on the ground, and the blowback is too fast to see
2. Gatling Copter too easy to aim; should turn the player right while firing
3. No aim-down-sights
4. No sound (the toy has none yet)
Delight moments:
- The Boomstick launch
Metrics (deaths per section, time to first success, quits):
- not recorded
Decisions / tuning changes:
- Right click = aim on every gun (zoom, gun to centre, Spin Doctor scope). The GDD had right click as melee: melee moves to F when it arrives
- Pea Pistol: a grounded shot adds a small upward hop so the push carries (the GDD's "small hop backward"); blowback slowed so the arm is seen whipping up, with a wrist flip first
- Gatling Copter: turns you right while firing (yaw torque) and wobbles your aim
- Sound: answered "none yet"; offered placeholder sounds made in code
Tasks created (ROADMAP):
- Replay after these changes

### 2026-11-21  Build toy (uncommitted, after 3c229d3)  Tester: self (BAMF69)  Duration: a few minutes
Question being tested: Does launching yourself with recoil feel hilarious within 30 seconds?
What happened (observations, not opinions):
- Played the gray-box room with all four guns.
Quotes (exact words):
- "all the kickbacks are too weak"
- "it will really help sell the effect if you can see the shooter's hands"
- "the pea shooter should blow their hand all the way back behind their head"
- "the shotgun and gatling copter should have twice as much backward force"
- "when the shotgun is fired the shooters hands and legs should swing forwards into view as the player is thrown backwards"
Pain points (ranked):
1. Recoil too weak on every gun (tunables: weapons.*.recoil, copter.thrust)
2. No body in view, so the kick does not read (viewmodel: hands, legs)
Delight moments:
- (none noted yet)
Metrics (deaths per section, time to first success, quits):
- not recorded
Decisions / tuning changes:
- Boomstick recoil 15 -> 30 and copter thrust 26 -> 52 (x2, as asked); Pea Pistol 4.2 -> 7.5 and Spin Doctor 10 -> 16 (Claude's pick for "all too weak")
- Ground slide friction 16 -> 30 so a doubled Boomstick shot stays near the GDD's ~25 m per shot; walls drawn to 24 m since floor launches now clear 12 m
- First-person arms (white gloves, teal jumpsuit sleeves) hold every gun; Pea Pistol shot blows the gun hand up and back over the head; Boomstick shot flings both arms and both legs forward into view
Tasks created (ROADMAP):
- Replay after these changes; next notes decide the following tweak


## Industrial Yard roof (BAMF69, 2026-12-08)
| Note | Cause | Fix |
|---|---|---|
| Invisible wall on the edges of the roof | the hall's walls were solid far above their drawn height, including the one between hall and yard | that wall stops under the roof, so you can leave for the yard; the three outer walls have a 1 m parapet you can see |
| Add a health spawn on the roof | levels allowed one health pack | a second one on the roof of both Industrial Yard maps |

## Health pack feedback, mouse on spawn, bigger PC HUD (playtester, 2026-12-09)
- "Health pack needs an animation to show it is working (and sound)": the pack only wobbled. Now it rises into view
  with the cross toward you, is pressed in on every heal tick (`healPose.ts`, `TUNING.supplies.healTick` 0.5 s) and
  lifts away at the end; the screen edges and the health plate pulse green on the same beat, and both HP bars show a
  green ghost of what it is filling. Sounds: `heal_start` (a hiss as it opens) and `heal_tick`, from existing files.
- "Remove click to play when spawning": spawning (the SPAWN click or Space) now captures the mouse. Browsers only allow
  that right after a press, so an auto-spawn with no press still shows the prompt as the fallback.
- "UI on PC needs to be bigger, hard to keep track of HP": the mouse-and-keyboard HUD is 1.35x (`HUD_TUNING.pcScale`,
  on top of ui_scale), a small HP bar sits under the crosshair whenever you are hurt, and HP turns amber below 60 %.
- Verified in Chromium: healing look (screenshot), bigger HUD, crosshair bar; spawn asks for the mouse. Not verified:
  the mouse actually captured on spawn (the test browser refuses pointer lock even on a real click), the sounds by ear.

## Kill cam skip and the operator picker (BAMF69, 2026-12-08, late)
- "There should be a button to skip kill cam": the kill cam had no way out (only the end-of-match replay did). It now
  has a "Skip kill cam · Space / A" button; Space or the pad's A also skip it (solo and rooms in YeetWorld, each
  split-screen seat's own view in ArenaWorld). Verified in Chromium: click and Space both end it.
- "Dotted line of bullet holes separating the 5 colour variants ... and a confirm button": the respawn picker now stages
  the choice: operator portraits, a row of bullet holes (bulletHole.ts art), the five colours of the staged operator,
  then CONFIRM. Tapping outside (or B) cancels. Verified in Chromium: picks stage without changing the profile, Confirm
  reaches the room roster, cancel keeps the old operator.
- Not verified: the split-screen skip by eye, pad navigation through the new picker.

## Split screen, bots and reload (BAMF69, 2026-12-08, evening)
| Note | Cause | Fix |
|---|---|---|
| Bots should pick operators nobody is using, in a random colour (Original included) | bots were always Vanguard in a kit by seat number | `pickBotOperator` (net/profile.ts); a human who picks a bot's operator moves that bot to a free one (Room.unclashBots) |
| Rocket reload blocks the view in first person | the reload hold sat across the middle, close to the lens | held lower, further out and right (reloadPose.ts HOLDS.rocket) |
| Pink bullet trails stuck in the world on the Yeet of the match | both worlds stopped ageing effects while the replay played | effects keep updating under the replay (ArenaWorld, YeetWorld) |
| Player 1's menu covered the whole split screen | menus are full-window screens | threeHost `splitMenu`: the menu screens sit in the pausing player's view (World.menuRect) |
| Operator glitched in Gatling Copter third person over the Coliseum (split) | split views used the walls' invisible tops for the flight camera (YeetWorld fixed this 2026-11-29) and drew your own figure 100 ms behind the camera | drawn arena for the camera, figure hidden when squeezed, own seats drawn at the camera's state |
| Mouse/keyboard host could not spawn, toggle auto-spawn or change operator | the couch badge was text only; in phone split screen player 1's wheel was dropped | the badge takes clicks (ring, auto line, arrows) and frees the cursor; player 1's operator goes to the room |
| Phone kicked out of split screen at match end; wanted a party lobby | the finished-match snapshot carried the 300 KB replay: past the phone's 256 KB cap and the WebRTC message limit, so the link closed (the same-browser test link has no limit) | phones never get the replay (tvCouch `phoneJson`); between matches the phone shows MATCH OVER, the countdown, the party, name and operator |

## Split screen phones and loading (BAMF69, 2026-12-08)
| Note | Cause | Fix |
|---|---|---|
| Loading bar sits at 0 % then jumps | loaders report few stages, none when sounds are cached | the bar creeps to 90 % and takes real progress when ahead |
| Phone dropped at match end, rejoined on the old map | a full client had joined the split screen's controller host, which sends no map change | such a phone becomes a controller |
| Phone's view on both screens | the same | the same |
| "Show my view on" did nothing | that host ignores it, and a split screen showed remote players only when set as shared output | Apply button; any split screen shows players who chose it |

## Doors came back (BAMF69, 2026-12-08)
Industrial Yard doors returned after 25 s, like other wrecks. Broken doors now stay broken until the next match (hazards.ts tickWrecks).

## Operator colours (BAMF69, 2026-12-08)
| Note | Cause | Fix |
|---|---|---|
| Vanguard should default to the regular skin tone and keep it as an option | Vanguard was the model dyed blue all over, face included | no dye by default ("Original") |
| Colour options for every operator, for team modes: navy/gray, orange, green, pink | only Vanguard had colourways (as Ember, Riptide, Spectre) | every operator has Original plus four kit colours (`net/profile.ts` KITS, `game/yeet/kitColor.ts`); bare skin and brown hair keep their own. Second pass the same day ("more tonality"): the kit colour is tinted over the texture, as the old Vanguard colourways were. Third pass: Vanguard brighter, and the Viking's beard, hair and tattoos take the kit colour. The three old names are gone: saved ones load as Vanguard in that colour |

## Shield bash and front bonks (2026-12-13)
- Note: "using the Yeet Shield you shouldn't take bonk damage from the front, and shield bashes should knock players back further and yeet them."
- Wall bonks still stun, but cost no hp when the shield is held and the wall is in front (`frontalDot`, same test as bullet blocks; `sim.ts` bonk branch). From behind, and with other guns, bonk damage is unchanged.
- Bash throw: `TUNING.shield.bash.knockback` 5 -> 14, new `lift: 7` (the yeet), and `chargedKnockback: 8` extra for a sprint-charged bash. A plain bash now also tumbles the victim; only the charged one still adds the short get-up knockdown.
- Not tried by feel: whether 14 + 8 is too much on the small duel map, Ring Out scaling (multiplies the throw), shield-on-shield bashes.
