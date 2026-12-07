# Yeetpowder social campaign: "Every Shot Is a Move"

> Drafted 2026-12-07 for BAMF69. Follows SOP-23 (marketing). Channels: YouTube, X, TikTok, Instagram.
> Practice and tips, not verified numbers: posting times and hashtag counts are starting guesses. Check each
> platform's own analytics after two weeks and move the schedule to what your audience actually does.

## 1. Goal and the one link
- **Goal (current tier: Vertical slice):** get strangers to press a key on https://bamf69.github.io/Yeetpowder/
  and land in a live match. There is no Steam page yet, so the call to action is always **"Play free in your browser"**.
- **Measure one number per channel:** link clicks. Use a different short link per platform (any link shortener
  with click stats) so you can tell which channel sends players. Do not add `?utm=` to the game URL until it is
  tested: the game reads query flags like `?quick` and `?tv`.
- Not verified from this container: that the live page is up right now (outbound traffic to github.io is blocked
  here). Open it on a phone and a laptop before the first post.

## 2. The hook (one sentence, test it on a friend)
> **A party shooter where your gun's recoil throws you across the map. Free, in your browser, no download.**

Shorter for bios: *Every shot is a move. Play free in your browser.*

## 3. Content pillars (rotate, never more than two of the same in a row)
1. **Recoil is movement**: shotgun launches, rocket jumps, Gatling Copter hover. The core hook. Best for Shorts, TikTok, Reels.
2. **Funny first**: wall bonks, tumbles, shark island, self-inflicted launches. Fails get shared.
3. **Instant play**: link to live match in seconds. Screen-record the real flow, phone and laptop.
4. **Couch and phones**: 4-player split screen, scan a QR code and your phone is the controller.
5. **Making it**: BAMF69's grungy pink-flash art direction, the title explosion, devlog moments. Lowest reach, builds trust.

## 4. Look and voice
- Pink muzzle flash on dark gunmetal, worn stencil type (Blast Zone). Keep thumbnails: logo or one launch moment,
  at most three words of text. Never a wall of text on the video.
- Voice: deadpan and chaotic. Short sentences, one joke, one link. "Funny first" is a game pillar, so the posts
  should be funny too. Call the developer **BAMF69**.
- Always caption videos (many watch muted; SOP-20 applies to trailers).

## 5. Hashtags (keep to the counts, more reads as spam)
| Platform | Use | Set |
|---|---|---|
| X | 1 to 2 | `#indiegame` `#gamedev`; Saturdays add `#screenshotsaturday`; `#webgame` for play-now posts |
| TikTok | 3 to 5 | `#yeetpowder` `#indiegame` `#gamingtiktok` `#fps` `#browsergame` |
| Instagram Reels | 5 to 8 | `#yeetpowder` `#indiegame` `#indiedev` `#gamedev` `#fpsgames` `#browsergame` `#partygame` `#threejs` |
| YouTube | title plus 2 to 3 | `#Shorts` `#indiegame` `#yeetpowder`; real tags in the description box |
Brand tag: `#yeetpowder` on every post so the game builds its own feed. Add `#couchcoop` / `#localmultiplayer` on couch posts,
`#threejs` / `#madewiththreejs` on dev posts (that audience likes browser-3D).

## 6. Assets (in `docs/marketing/assets/`)
| File | Use |
|---|---|
| `loading-key-art.png` (1280x720, pink explosion and logo) | Profile banners, YouTube/X header, "coming" teaser, link previews |
| `title.png` | Logo on dark metal; pin post graphic |
| `couch-4-player.png` | Couch post; shows real HUD (fresh capture, no personal names) |
| `drop-in.gif` / `gameplay-tour.gif` | X and Instagram carousel; play-now post |
Do **not** reuse `docs/media/04-couch.png`: it shows an older HUD and a real name on the scoreboard.
Honest gap: my capture here is software-rendered and idle bots do not launch much, so there is **no good action footage
from me**. The money clips must be recorded on BAMF69's real GPU (section 7). The animated title card (`intro.html`,
`node tools/render_title_intro.mjs`, with sound) is ready to use as the first video.

## 7. Clips to record (OBS, 1080x1920 for vertical, 15 to 30 s, play in the first second)
1. Shotgun launch across the Coliseum; cut on the landing. ("Boomstick, one shot.")
2. Rocket jump onto a high ledge (Kaboomerax).
3. Gatling Copter hover then crash landing.
4. Wall bonk with stars, then the respawn.
5. Shark Island victim freezes and gets eaten.
6. Pressing a key on the title and being in a live match (screen-record the page, show the time).
7. 4-player couch split screen with controllers visible on a webcam or phone.
8. Scanning the QR code with a phone and it becoming a controller on the TV.
9. "Yeet of the Match" slow-motion replay.
10. Loading screen pink explosion with the logo hit (use the title intro).
Record 60 s of raw play per clip and cut the best 15. Use the in-game audio; do not lay copyrighted music over it
(TikTok and Instagram mute or flag it). Use the platform's own library, or none.

## 8. Phases and cadence (starts Mon 2026-12-14; times are local, adjust to your timezone)
| Week | Theme | Beats |
|---|---|---|
| 0 (this week) | Prep | Banners, bios, pinned posts, link shortener, record clips 1 to 6, test the live link on phone and laptop |
| 1 | **Launch: "It's playable"** | Title-intro video everywhere, play-now post, recoil clips, pin the play link |
| 2 | **Recoil is movement** | One weapon per day: Boomstick, rocket, Copter, Spin Doctor, gunblades. Funny fails |
| 3 | **Bring friends** | Couch, QR phone controller, "send this to someone you'd launch into a wall" |
| 4 | **Your clips** | Ask for clips, repost the best (with permission), Yeet of the Match, a devlog video, then review numbers |

Weekly rhythm after launch (about 12 posts a week, one recorded batch feeds all four channels):
| Day | X | TikTok | Instagram | YouTube |
|---|---|---|---|---|
| Mon | Clip + play link (7 pm) | | | |
| Tue | | Recoil clip (6 pm) | Same as Reel (7 pm) | Short (5 pm) |
| Wed | Fail GIF (12 pm) | | Story: poll "which gun" | |
| Thu | | Funny fail (6 pm) | Reel (7 pm) | Short (5 pm) |
| Fri | Couch / party (7 pm) | Couch clip (7 pm) | | |
| Sat | #screenshotsaturday (11 am) | | Carousel (12 pm) | |
| Sun | | Instant-play clip (5 pm) | | Devlog video, every second week (3 pm) |
Reply to every comment in the first hour: early replies are what these platforms reward.

## 9. First two weeks of posts (copy, ready to paste; swap `LINK` for your short link per platform)
**P1, Mon 12/14, X, video: title intro**
> Yeetpowder: a party shooter where your gun's recoil throws YOU across the map.
> Free in your browser. No download. No account.
> LINK #indiegame #webgame

**P2, Tue 12/15, TikTok / Reel / Short, clip 1 (shotgun launch). On-screen: "THE SHOTGUN IS A VEHICLE"**
> in this game the recoil is the movement 💥 free in your browser, link in bio
> #yeetpowder #indiegame #gamingtiktok #fps #browsergame

**P3, Wed 12/16, X, fail GIF**
> design rule: getting blasted into a wall by your own shotgun is a highlight, not a punishment.
> LINK #indiegame

**P4, Thu 12/17, TikTok / Reel / Short, wall bonk. On-screen: "TIP: DON'T"**
> pov: you fired the Boomstick indoors
> #yeetpowder #indiegame #fps #funnygaming

**P5, Fri 12/18, all, couch clip. On-screen: "4 PLAYERS. ONE SCREEN."**
> Couch mode: up to 4 players, split screen. Or scan a QR code and your phone is the controller.
> LINK #couchcoop #localmultiplayer #indiegame

**P6, Sat 12/19, X + Instagram carousel, loading key art and screenshots**
> Saturday screenshots. Everything pink is yeetpowder. #screenshotsaturday #indiedev

**P7, Sun 12/20, TikTok / Reel / Short, press-a-key to live match**
> link to live match in under 15 seconds. no account. no download.
> #yeetpowder #browsergame #indiegame

**P8, Mon 12/21, X, thread (3 posts, one clip each)**
> 1/ Every gun in Yeetpowder moves you differently. Pistols nudge. Shotguns launch. Snipers spin. Here's what each does:
> 2/ The Gatling Copter: fire down to hover, overheat, crash. [clip]
> 3/ Try them: LINK #gamedev #webgame

**P9 to P14 (week 2):** one weapon clip each day (Boomstick, rocket jump, Copter, Spin Doctor, Reaper's Kick scythe, Six-Shot Sakura),
each with the same shape: one-line joke, one-second hook, link in bio. Ask a question on every X post
("which gun should fall off a roof next?").

**Devlog video (YouTube, week 2 Sun), title:** *I made a shooter where recoil is the only way to move (browser, free)*
> Description: first line is the hook and the play link, then three bullets (every shot is a move, funny first,
> instant play), then credits (see CREDITS in the repo).

## 10. Profile setup checklist
- Same handle on all four if possible (`yeetpowder`); bio uses the hook; link is the play link (or a link-in-bio page for Instagram/TikTok).
- Banner: `loading-key-art.png`. Avatar: the pink muzzle flash from the title, cropped square.
- Pin: the title-intro video (X, YouTube), the best recoil clip (TikTok, Instagram).
- Instagram and TikTok: switch to a creator or business account for scheduling and analytics (verify the current rules in each app).

## 11. Scheduling
No social connector is installed in this session, so posts are not scheduled from here. Use each platform's own scheduler
(verify current limits in each): YouTube Studio (schedule on upload), X web composer (schedule), TikTok web upload
(schedule), Instagram via Meta Business Suite or the creator tools. Batch-schedule one week at a time after you record.

## 12. Before anything goes public (checks I could not close)
- **Asset licences:** `python tools/dev.py` release check still flags A-0008 and A-0009 (both are in-code placeholders),
  and the new Viking operator (A-0048) assumes BAMF69's own paid-plan Meshy generation. Confirm A-0048 before featuring it.
- **Audio:** the gun sounds (A-0027, SnakeF8 packs) and Vinish sounds need their licences checked for video use and credit.
- **AI disclosure:** art uses AI-assisted tools (Meshy, Codex imagegen). YouTube, TikTok and Instagram each have an
  "AI-generated content" label setting; check their current rules and label where required.
- Age: cartoon violence, no gore, 13+ (GDD). Do not use TikTok's under-18 targeting.
- Never post another person's name, phone or room code from a playtest.

## 13. Review after week 4
Per channel: followers gained, link clicks, best-performing clip. Keep the pillar that wins, cut the one that doesn't,
and put the result in `docs/HANDOFF.md` so the next session knows.
