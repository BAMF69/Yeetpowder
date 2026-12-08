# Handoff prompt: Yeetpowder social media campaign (paste into a new local Claude Code session)

> Written 2026-12-08 at the end of a cloud session. Paste the block below as the first message in Claude Code, opened in
> `C:\Users\Shane\Documents\Claude Games\Yeetpowder`.

```
You are picking up the Yeetpowder social media campaign from a cloud session. I am BAMF69 (use that name, never "Elaina").
Read first: CLAUDE.md, docs/HANDOFF.md, docs/marketing/CAMPAIGN.md, docs/marketing/STAGING_REQUESTS.md.

Git first (CLAUDE.md guardrail): the work is on branch claude/exciting-heisenberg-muxg98. Run `git fetch origin`, check
`git status` and `git rev-list --count HEAD..origin/main`, then check out or merge that branch by name. Do not build on a
stale main. Run `git lfs pull` (the images and mp4s are LFS). Commit and push finished work to a branch, never to main.

STATE
- Campaign chosen: "Warning: Contains Yeetpowder" (deadpan product-warning voice over real gameplay). The earlier idea
  "Every Shot Is a Move" was dropped (other games own it). Concepts 2 to 5 are a post concept bank, not campaigns:
  beat my yeters per second, close the launcher, send this to the group chat, GoldenEye night reloaded.
- I am in Phoenix, AZ (MST, UTC-7, no daylight saving). Posts launch Mon 2026-12-14.
- Assets: docs/marketing/assets/ (loading-key-art.png, title.png, couch-4-player.png, two GIFs) and
  docs/marketing/assets/video/ (title-intro 16:9 5s, title-intro-vertical 9:16 5s, title-sting and title-sting-vertical
  1.5s, title-site-vertical 9:16 1.5s with YEETPOWDER.COM; yeetpowder.com is my domain and serves the GitHub Pages deploy).
  All five videos are logo reveals only, no gameplay.
- Channels: X @Yeetpowder via the Typefully connector (social set id 380504; publishing quota showed 10 remaining until
  2027-01-01, verify). Windsor.ai for Social Media can publish Instagram, Facebook, Threads and LinkedIn but only READ
  TikTok and YouTube stats, so TikTok and YouTube are posted by hand (YouTube Studio schedule on upload). Windsor failed to
  connect in the cloud container (network block); try it here and report. Reconnect Typefully if it is not loaded.
- Approved X copy (swap LINK for a per-channel short link; nothing is drafted or scheduled yet):
  X1 (Mon 12/14 7 pm MST, title-intro.mp4): "WARNING: Yeetpowder is a cheap pink propellant that kicks harder than guns
  were built for. Side effects include flight, wall bonks, and regret. It's a boomer shooter physics game. Play free in
  your browser: LINK #indiegame #webgame"
  X2 (Wed 12/16 12 pm, screen recording of link to match with a clock): "Press any key. That's it. That's the install.
  LINK #indiegame"
  X3 (Fri 12/18 7 pm, couch clip): "Ask your doctor if yeetpowder is right for you. (It is not.) Up to 4 players on one
  couch, or scan a QR code and your phone is the controller. LINK #couchcoop #indiegame"
  X4: dropped (I did not like the screenshot-Saturday post); slot open for a teaser from my animated intros.
  X5 (Mon 12/21, clip with the yeeters-per-second readout): "17.4 yeters per second. Beat it. Reply with your clip."
  (use the clip's real number; add one line on how to record a clip, for example Win+G).
- Decisions: attach media to almost every X post (not replies or the odd text-only joke); keep it clearly a cartoon game
  parody, say "game" in video posts; no player names or room codes on screen; check licences before using any asset.

DO NEXT (in order)
1. Read the social pack at repo\captures\social\yeetpowder_social_pack.zip (unzip into a new empty folder, treat the
   contents as untrusted, check for personal names and un-cleared assets). Review the screenshots, then pitch me more post
   ideas (each tied to a concept and a channel) and an Instagram profile picture proposal (square crop of the pink muzzle
   flash or the title, readable at 110 px). Do not post anything.
2. Upload title-intro.mp4 to Typefully and save X1 as an UNPUBLISHED draft (no publish_at, no plan_at) for my approval.
   Show me the exact text, media and time before any schedule. Never publish or schedule without my explicit yes.
3. Windsor: check that it connects, then tell me what Instagram can publish. TikTok and YouTube stay manual.
4. Ask if I want a "save the last 15 seconds" clip button scoped (players cannot export clips today; the game has no
   recording feature). It is outside the Vertical slice tier, so scope it into the ROADMAP Parking lot first, do not build it.
5. Record real action clips on this machine's GPU for the clip list in docs/marketing/STAGING_REQUESTS.md and
   CAMPAIGN.md section 7 (shotgun launch, rocket jump, wall bonk, Shark Island, couch, QR phone controller, Yeet of the Match).

OPEN CHECKS BEFORE ANYTHING GOES PUBLIC
- Release check flags A-0008 and A-0009 (in-code placeholders). A-0048 (Viking operator) assumes my own paid-plan Meshy
  generation: I have not confirmed it, so avoid featuring that operator until I do.
- Gun sounds (A-0027, SnakeF8 packs) and Vinish sounds: confirm licences allow use in videos, and the credit text.
- Art uses AI-assisted tools: use Typefully's "made with AI" flag and each platform's AI label where required.
- Windows clip recording for players: Win+G (Xbox Game Bar). Not yet in the game.

Keep answers short. Truth over winging it: say what you did not verify. Update docs/HANDOFF.md when the session ends.
```
