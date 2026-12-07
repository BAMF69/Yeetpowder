# Yeetpowder social campaign: "Warning: Contains Yeetpowder"

> Drafted 2026-12-07, revised after BAMF69 picked option 1 and asked to keep options 2 to 5 as post concepts.
> Follows SOP-23 (marketing). Posting times, hashtag counts and subreddit fit are starting guesses, not verified numbers:
> check each platform's analytics after two weeks and re-aim.
> (The first draft, "Every Shot Is a Move", was dropped: other games own that idea.)

## 1. Goal and the one link
- **Goal (tier: Vertical slice):** strangers press a key on https://bamf69.github.io/Yeetpowder/ and land in a live match.
  No Steam page yet, so the call to action is always **"Play free in your browser"**.
- **Measure one number per channel:** link clicks, via a different short link per channel. Do not add `?utm=` to the game
  URL until it is tested: the game reads query flags such as `?quick` and `?tv`.
- Not verified from this container: that the live page is up now (github.io is blocked here). Test on a phone and a laptop first.

## 2. The idea
Yeetpowder is, in the game's own lore, a cheap new propellant that burns hot pink and kicks far harder than guns were built
for. So every post is a **product warning or an ad for a dangerous propellant**, delivered deadpan, over real gameplay.
The funny line is the warning; the proof is the clip; the link is the "buy".

- **Voice:** a straight-faced safety notice or infomercial. Short. One joke. One link. No emojis in the warning itself.
- **Recurring bits (the series, so people recognise it):** `WARNING:` opener, "Side effects include ...", "Not tested on
  walls", "Ask your doctor if yeetpowder is right for you (it is not)", "Now 40% pinker". Pick one per post; don't stack them.
- **Look:** pink flash on dark gunmetal, worn stencil type (Blast Zone). Thumbnails are one moment plus at most three words.
- **Keep it clearly fiction.** It is a parody of a propellant ad for a cartoon game: no real products, brands or real-gun claims.
  Platforms treat firearm sales and promotion strictly; this is a game, so say "game" in the first line of every video post.
  (Verify each platform's current weapons-content rules before the first post.)
- Call the developer **BAMF69**. Caption every video.

## 3. Post concept bank (options 2 to 5 live here, any can be slotted into the calendar)
| Concept | The format | Example opener |
|---|---|---|
| **Beat my yeters per second** (opt. 2) | A clip with the in-game speed readout on screen. Challenge: beat it, stitch or reply with your clip. Keep a pinned leaderboard post | "17.4 yeters per second. Your move." |
| **Close the launcher** (opt. 3) | Screen-record the link to a live match, with a timer. Always show the real clock | "No download. No account. This is the whole install." |
| **Send this to the group chat** (opt. 4) | Couch or QR-phone-controller clip, built to be forwarded | "Tag the friend you'd launch into a wall." |
| **GoldenEye night, reloaded** (opt. 5) | 4-player split screen, controllers visible, nostalgia caption | "Couch split screen is back. Free, in a browser tab." |
| **Making it** | BAMF69 behind the scenes: the pink title explosion, a grunge menu, a dev moment | "The title screen is on fire and it is on purpose." |
Rotate; never more than two of the same concept in a row. The main campaign voice (section 2) wraps all of them.

## 4. Channel capabilities (what can be scheduled from Claude, what cannot)
| Channel | Claude can schedule? | How |
|---|---|---|
| **X** (@Yeetpowder) | **Yes**, through the Typefully connector: drafts, plan, schedule, media upload | See the posting budget below |
| **Instagram** | Likely yes through Windsor.ai (image, carousel, Reel, story), after you approve each | **Not working yet:** the Windsor connector failed to connect from this container (network proxy blocked its host, 403). Needs an allowed host in the environment settings, see section 11 |
| **TikTok** | **No**, Windsor can only read TikTok stats, not publish | Post by hand in the TikTok app or web uploader |
| **YouTube** | **No**, Windsor can only read YouTube stats, not upload | Post by hand in YouTube Studio (schedule on upload) |
| **Reddit** | No connector; posts are by hand | Section 8 |

**X posting budget:** Typefully reports **10 posts remaining until 2027-01-01** on this account. Dec 14 to Dec 31 therefore
gets at most 10 X posts (a thread may count as more than one; verify before relying on it). The calendar below spends
5 in launch week and keeps 5 in reserve. Raise the limit in Typefully's plan if you want the full cadence.

## 5. Hashtags (stay within the counts)
| Platform | Use | Set |
|---|---|---|
| X | 1 to 2 | `#indiegame` `#gamedev`; Saturdays `#screenshotsaturday`; `#webgame` for play-now posts |
| TikTok | 3 to 5 | `#yeetpowder` `#indiegame` `#gamingtiktok` `#fps` `#browsergame` |
| Instagram Reels | 5 to 8 | `#yeetpowder` `#indiegame` `#indiedev` `#gamedev` `#fpsgames` `#browsergame` `#partygame` `#threejs` |
| YouTube | title plus 2 to 3 | `#Shorts` `#indiegame` `#yeetpowder`; real tags in the description box |
`#yeetpowder` on every post. Add `#couchcoop` and `#localmultiplayer` on couch posts, `#threejs` on dev posts.

## 6. Assets (`docs/marketing/assets/`) and what is still needed
| File | Use |
|---|---|
| `loading-key-art.png` | Banner, "WARNING" label backdrop, link card |
| `title.png` | Logo on dark metal; pin post |
| `couch-4-player.png` | Couch post (fresh capture, neutral names) |
| `drop-in.gif`, `gameplay-tour.gif` | Instant-play and tour posts |
Do **not** reuse `docs/media/04-couch.png`: older HUD and a real name on the scoreboard.
Still needed from BAMF69's staging agent and promo videos: see `docs/marketing/STAGING_REQUESTS.md`.
When the promo videos arrive, check frames for personal names and un-cleared assets before they go in a post.

## 7. Calendar (starts Mon 2026-12-14; times are Phoenix, AZ time = MST, UTC-7, no daylight saving)
**Week 0 (this week):** profile setup, banners, link shortener, staging stills, record the first clips, test the live link.
**Launch week and beyond (X posts are the ones Claude can schedule; the rest are by hand until Windsor works):**
| Date | Channel | Post |
|---|---|---|
| Mon 12/14 7 pm | X | X1 launch warning + title-intro video |
| Tue 12/15 6 pm | TikTok, Reel, Short | Recoil clip, "WARNING" label (hand-posted) |
| Wed 12/16 12 pm | X | X2 instant-play, "close the launcher" |
| Thu 12/17 6 pm | TikTok, Reel, Short | Wall-bonk fail, "side effects" caption |
| Fri 12/18 7 pm | X + TikTok + Reel | X3 / couch clip, "tag the friend" |
| Sat 12/19 11 am | X | X4 open slot (teaser from the animated intros, if approved) |
| Sun 12/20 5 pm | TikTok / Reel | Yeeters-per-second challenge clip |
| Mon 12/21 | X | X5 challenge announcement + pinned leaderboard thread |
| 12/22 to 12/31 | X (reserve of 5), TikTok, Reels, Shorts | Best-performing concept, community clips, year-end "Yeet of the Match" |
Reply to every comment in the first hour.

## 8. Reddit (by hand; read each sidebar first, rules change)
Verified only that these exist and what guides say about them; sidebar rules were **not** verified.
| Subreddit | Fit | Notes |
|---|---|---|
| r/playmygame | Playable-game feedback | Described as built for this; follow the posting template |
| r/WebGames | Free browser games | Has posting-frequency limits in its wiki |
| r/localmultiplayergames | Couch and split-screen | Developers post new party games there |
| r/AlphaandBetaTesters | Playtest recruiting | Unverified |
| r/gamedevscreens | Small screenshot showcase | Unverified |
| r/threejs | Browser-3D developers | Unverified |
| r/boomershooters | Retro-FPS fans | Unverified, probably strict about promo |
| r/gamedev weekly threads | Feedback Friday, Screenshot Saturday | Safer than a standalone post |
Avoid r/indiegames (reportedly bans promo disguised as feedback) and r/Games (self-promotion is capped, about 10% of activity).
Rules: comment in a sub for a week or two first; native video or GIF, play link in the body; say you are the developer; ask a
real question; one sub per day. The art uses AI-assisted tools and some subs ban AI-assisted content, so read each sidebar
and be upfront.

## 9. First X posts (ready to schedule after approval; swap `LINK` for the short link)
**X1, Mon 12/14, video: title intro**
> WARNING: Yeetpowder is a cheap pink propellant that kicks harder than guns were built for.
> Side effects include flight, wall bonks, and regret.
> It's a boomer shooter physics game. Play free in your browser: LINK
> #indiegame #webgame

**X2, Wed 12/16, screen recording of link to match with a clock**
> Install instructions for Yeetpowder:
> Press any key. That's it. That's the install.
> LINK #indiegame

**X3, Fri 12/18, couch clip**
> Ask your doctor if yeetpowder is right for you. (It is not.)
> Up to 4 players on one couch, or scan a QR code and your phone is the controller. LINK
> #couchcoop #indiegame

**X4:** dropped (BAMF69 did not like the screenshot-Saturday post). The slot is open: candidate is a teaser post from the
animated intros BAMF69 has made, once those files reach this session.

**X5, Mon 12/21, clip with the readout**
> 17.4 yeters per second. Beat it. Reply with your clip.
> LINK #indiegame #webgame
(Replace the number with the real one from the clip.)

Short-form video captions (hand-posted) follow the same shape: `WARNING:` opener, one line, link in bio, hashtags from section 5.

## 10. Profile setup
- Same handle everywhere if possible (`yeetpowder`; X is `@Yeetpowder`). Bio: *Every launch is a warning. Play free in your browser.* plus the link.
- Banner: `loading-key-art.png`. Pin the title-intro video on X and YouTube, the best clip on TikTok and Instagram.
- Instagram and TikTok: use a creator or business account (needed for analytics and for third-party posting; verify current rules).

## 11. Connector status
- **Typefully:** connected (account "Yeetpowder", X @Yeetpowder). Nothing has been drafted or scheduled yet.
- **Windsor.ai for Social Media:** installed on claude.ai but failed to connect here: the container's network allows only listed
  hosts and returned 403 for Windsor's. Allow its host in the environment's Network settings (or ask Claude to propose the change
  once the host name is known), then start a new session. Even when it works it cannot publish TikTok or YouTube.

## 12. Before anything goes public (checks not closed)
- **Asset licences:** the release check still flags A-0008 and A-0009 (in-code placeholders), and the Viking operator (A-0048)
  assumes BAMF69's own paid-plan Meshy generation. Confirm A-0048 before featuring that operator.
- **Audio:** the gun sounds (A-0027, SnakeF8 packs) and Vinish sounds need their licences checked for video use and credit.
- **AI labelling:** art uses AI-assisted tools. Typefully's X settings have a "made with AI" flag; YouTube, TikTok and Instagram have
  their own labels. Check current rules and label where required.
- Age: cartoon violence, no gore, 13+ (GDD). Never post a player name, phone, or room code from a playtest.

## 13. Review after week 4
Per channel: followers gained, link clicks, best clip. Keep the concept that wins, cut the one that doesn't, and record it in
`docs/HANDOFF.md`.
