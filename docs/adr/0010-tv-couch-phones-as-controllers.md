# ADR 0010: TV couch, phones as controllers

- **Status:** Accepted (Elaina, 2026-11-28: "controller only" phones, the TV page hosts the room); first build the
  same day. Not yet played on real phones, a real TV or a cast device.

## Context
Couch mode (ADR 0006) needed one computer with a keyboard and gamepads, and its split views had plain text cards
instead of the Blast Zone HUD (ADR 0009 named restyling it as separate work). Elaina asked for couch on mobile:
send the game to a TV, show a QR code so others can join, and switch to 2, 3 or 4 player split screen
automatically as players join.

## Decision
- **The TV page hosts the room.** `ArenaWorld` in TV mode owns the authoritative `Room` and steps it. `TvHost`
  (`src/game/net/tvHost.ts`) registers a room code on the PeerJS broker (as browser-hosted invite rooms do, ADR
  0004), accepts phones as players, passes their inputs in and broadcasts every snapshot the TV takes. Each input
  makes one hop (phone to TV), and the TV draws the exact room state with no interpolation. Trade-off: if the TV page
  closes, the game ends.
- **Phones are controllers only** (`src/game/PadWorld.ts`): the existing touch controls, plus the phone's own
  health, ammo, weapon chip, picker and strip (the Blast Zone HUD with no crosshair or scope). There is no 3D view on
  the phone. A card shows P1-P4 in the seat colour, which TV view is yours ("TOP RIGHT"), and the buttons the
  moment needs: START (captain), REMATCH (captain), SPAWN and operator arrows while knocked out. Hits buzz the phone.
  Pausing or hiding the page sends an empty input first, because the room repeats a seat's last held input.
- **Seats and views** (`src/net/tvCouch.ts`, tested): at most four phones. Views follow slot order: 1 full screen,
  2 stacked, 3 or 4 in a 2x2 grid. A phone that leaves frees its view, the rest close up, and a bot takes the seat
  back if bots are on. Without bots the room warms up until the **captain** (the first seat, `Room.owner`) presses
  START with two or more phones in (`Room.begin`). With bots the match runs at once and phones replace bots.
- **Getting the TV page up:** Couch -> TV -> room setup -> GO.
  - On a desktop or TV browser (no touch), that screen becomes the TV.
  - On a phone whose browser has the Presentation API, it casts `?tv&o=<options>`. The cast page reports its code
    back over the presentation connection (`tvCast.ts`), and the phone joins as captain.
  - On any other phone, a screen says to open `<host>/?tv` on the TV's browser (or a laptop on HDMI) and scan its
    code, or to use "This screen" as the TV (with OS screen mirroring).
  - `?tv` alone opens the TV room setup, which works with a TV remote's arrow keys (spatial nav); `?pad=CODE` is
    what the QR code opens.
- **The join card** (`arenaOverlay.ts`): a big QR, code and link before anyone joins; then a small card in the free
  spot of the layout (top right, the middle of the divider, the empty fourth quadrant); hidden when full. The QR is
  drawn in the page (qrcode-generator, already used, ADR 0004).
- **Per-view Blast Zone HUD:** `YeetHud` gains a `split` mode. It is positioned in its view, uses container-query
  units instead of vw/vh, has no hint or "Click to play", and scales by view count (`HUD_TUNING.split`), with a seat
  name chip in the corner. Events reach only the views involved: the shooter's view gets the hit marker, the
  target's view the damage wedge, and the killer's view the KNOCKOUT stamp. Local couch and TV share all of this.
  The match bar, scoreboard and results use the same gunmetal and cream look.
- **Aim zoom per view:** each view lerps to the weapon's aim fov like single player does. `splitFov` caps a very
  wide view (two players stacked on a 16:9 TV, about 3.5:1) at 110 degrees horizontal instead of a fish-eye.
- **Snapshots every SNAP_EVERY steps** (not every step) on couch and TV. Events reach the views at most 33 ms late,
  and the phones get the same snapshot.
- **Tests without the internet:** `?local-link` swaps PeerJS for a BroadcastChannel between tabs of one browser
  (`localLink.ts`). It is a debug and test path only. `node tools/test_tv_browser.mjs` drives a TV page and five
  phone pages through it.

## Consequences
- No new dependencies or assets.
- Not verified: casting on a real Chromecast or cast-capable TV (whether its receiver runs a WebRTC page), smart-TV
  browser performance with four views of the Party maps, real phone touch feel through the TV, input latency over
  home Wi-Fi, and networks that block direct WebRTC (there is still no relay server, ADR 0004).
- Local gamepads on the TV page and mixing pads with phones are not in this build (parking lot).

## Addendum 2026-11-29: first field test (Fire TV, iPhones, tablet)
- On home Wi-Fi phones could not reach the TV ("could not reach the TV" after the join timeout); on mobile data they
  joined. Same pattern as the 2026-11-24 iPhone report: the network keeps devices from linking directly. The fix
  for every network is a TURN relay (a hosted service: decision pending, its own ADR).
- About 2 s of input lag until the phone was locked and unlocked: each seat's input queue (up to MAX_QUEUE, 1 s)
  never drained once a phone got ahead of the TV. TV rooms now set `Room.maxLag = TV_MAX_LAG` (12 steps, 0.1 s);
  `collapseQueue` folds older inputs into one (look summed, taps kept). Online rooms are unchanged (maxLag 0).
- A locked or closed phone left a ghost player in warm-up and came back as P2: the TV only noticed a clean close.
  Now the TV frees a seat silent for TV_SILENT_S (6 s, phones ping every second), a join carries a per-tab seat
  token that reclaims a still-held seat, and a phone returning to the page with a dropped link reconnects itself.

## Addendum 2026-11-29: second test (5 GHz works) and Elaina's requests
- Wi-Fi: the 2.4 GHz band was a guest network (devices kept apart); on the 5 GHz main network phones join directly.
  No relay needed for now.
- **Bots:** rooms take `botCount` (0-7): exactly that many bots in the highest seats, whoever joins or leaves
  (`Room.rebalance`). TV rooms are always 8 seats (up to 4 phones plus bots); TV and couch setup screens have a bot
  stepper and difficulty chips. Couch: 2 players with no bots may pick Small (duel maps, two spawns) or Large.
  Anything over two players already uses the large Party layouts.
- **Captain's menu:** the captain's phone has MENU (the TV room setup). GO sends `{ t: "setup", options }`; the TV
  runs `Room.reconfigure` (owner only: new level and rules, seats and players kept, warm-up, new round), announces
  `round` to the phones and rebuilds its world with the same Room and TvHost (`TvSetup.keep`).
- **Shake moves on phones:** PadWorld runs the ShakeRunner on its copy of the match, as YeetWorld does in single
  player, and sends the move's controls and homing turn in its inputs.
- **Join inside the app:** Couch -> Join takes the TV's code or **Scan** (camera). New dependency **jsQR 1.4.0**
  (Apache-2.0, no dependencies, compatible with the GPL-3.0-or-later code; pinned exact): iPhone Safari has no BarcodeDetector,
  and the home-screen app cannot be opened by the camera app's link. Decoding stays in the page.
- Fixed while there: the touch fullscreen button (on main since 2026-11-29) covered GO on setup screens.
- Not verified on devices: camera scanning in the iPhone home-screen app, shake feel through the TV.

## Addendum 2026-11-29: third test (iPhone home-screen app, Fire TV frame rate)
- **Scanner zoom:** pinching zoomed the whole app. The scanner now blocks page zoom (touch-action, iOS gesture
  events) and zooms the camera by pinch or + / -: the camera's own zoom where getCapabilities offers it, else a digital
  zoom that decodes the picture's centre at full resolution.
- **"Undo Typing" on shake:** iOS offered to undo the typed join code on every shake, covering the controls. Joining
  from the Join screen now loads `?pad=CODE` as a fresh page (same origin: stays in the home-screen app), which
  clears the undo history. (iPhone users can also turn off Settings > Accessibility > Touch > Shake to Undo.)
- **TV frame rate:** measured here: sim plus 4 bots costs 1-3 % of a desktop core per frame on every map (Shark Island
  the most), so drawing is the cost. Four views draw 1.5-1.6 M triangles on Industrial and Junkyard (Shark Island
  0.49 M, Coliseum 0.26 M; Coliseum is likely fill-bound: textured ground across the whole screen). Changes: split
  views render at a lower resolution (`splitScale`: low tier 0.85 for 2 views, 0.7 for 3-4; high 0.9 / 0.8), and low
  tier terrain uses its colour map only on a Lambert material (`renderBudget.lowDetail`). `?fps` shows FPS, triangles
  and render scale in the TV bar. Not verified on the Fire TV; scenery triangle reduction is the next lever if needed.
- **Loading tips** sit at the top of the screen. **Auto-spawn** on couch: phones have an Auto-spawn toggle on the
  knocked-out card (this device's setting, shared with single player); local couch seats toggle it with X (keyboard R).
