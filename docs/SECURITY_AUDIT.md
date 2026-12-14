# Security and vulnerability assessment (pre-release)

> 2026-12-04, branch claude/laughing-lamport-i1li6d from main 8b4437e. Static review of `server/`, `src/net/`,
> `src/game/net/`, `src/shell/` plus live probes against `npm run duel:server` (scripts were throwaway, not committed).
> Severity is for a public release. **Fix status (2026-12-04, same branch): see "What was fixed" at the end.**

## Summary
| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | Server DoS: unlimited rooms, sockets and messages per client | **High** | Probed, confirmed |
| 2 | P2P host is fully authoritative: host can cheat freely | **High** (by design) | Code review |
| 3 | No Origin check on the WebSocket server (cross-site sockets) | Medium | Probed, confirmed |
| 4 | Room codes are short (331,776) and unthrottled: private rooms can be found | Medium | Code review |
| 5 | Room codes from `Math.random`; PeerJS IDs on a public broker can be squatted | Low/Medium | Code review |
| 6 | Unbounded mouse snap (`dYaw` up to pi per step): aimbots look legal | Medium (cheat) | Code review |
| 7 | Names: no profanity/impersonation filter, rename spam unthrottled | Low | Probed |
| 8 | Weapon KO log grows forever on disk | Low | Code review |
| 9 | Plain `ws://`, no TLS, binds 0.0.0.0 | Low on LAN, High on internet | Code review |

**What held up well:**
- **Injection:** no XSS path was found. Names are stripped of `< >`, control characters and bidi overrides, then capped
  at 20 characters (`src/net/profile.ts`). The probe sent `<img onerror>` with an RTL override and got back plain text. Names
  are also written with `textContent`/`append`. Every `innerHTML` found uses constants or our own SVG.
- **Input validation:** inputs from the network are type-checked and clamped (`Room.push`). The probe sent NaN,
  `1e308` and `moveX: 99`: they were dropped or clamped. Room options and operator IDs are checked against allowlists,
  and `__proto__`, `capacity: 1e9` and `level: "../../etc"` fell back to defaults. Codes go through `cleanCode`.
- **Speed hacks against the server:** the server steps the sim on its own clock and uses one queued input per step
  (queue capped at 120 and folded). Sending inputs faster does not move you faster.
- **Open redirects:** none found. QR scans and `?pad=` keep only a 4-letter code, and navigation is always
  `location.origin + pathname`. `joinBase` strips query and hash. External links are fixed constants.
- **Prompt injection:** the game has **no language-model features**, so there is nothing in-game to inject. The
  remaining risk is in the dev workflow: `/triage-issues` reads player-written GitHub issues, and that skill already
  treats issue text as data. Keep that rule.
- **Dependencies:** `npm audit --omit=dev` found 0 vulnerabilities.

## Findings
### 1. Server denial of service (High, confirmed)
`server/main.ts` puts no limit on connections, rooms, or messages per socket or IP. Every `create` adds a room that
steps a full sim at 120 Hz on the single thread, bots included. Probe from one machine: with 10 and 40 rooms of
7 bots, snapshots still arrived every 33-35 ms. **With 150 rooms the server stopped responding** and new sockets
could not open within 90 s. `maxPayload` of 64 KiB is set, which is good.
**Fix:** limit sockets per IP (for example 4), rooms per IP (1-2) and rooms globally (from measured capacity).
Rate-limit messages per socket with a token bucket (about 150 per second covers 120 inputs plus extras), and drop
sockets that exceed it. Add a ping timeout. Remove rooms that only hold bots. Put the server behind a reverse proxy
(Caddy or nginx) with connection limits.

### 2. P2P host authority (High, by design: ADR 0004 and ADR 0010)
In PeerJS rooms and TV couch, the host's browser runs `Room`, so the host can change anything: god mode, teleporting,
ignoring guests' hits, fake scores. Guest inputs are validated (the same `Room.push`), so a malicious **guest** can only
send legal inputs. Snapshots from a host are trusted by the guest, but names in them are rendered as text, so a hostile
host cannot run script on a guest's page.
**Fix:** treat P2P as "play with friends". Do not track public rankings or rewards from P2P matches, and route
Quick Play and anything ranked through the dedicated server. Say so in the UI ("hosted by <name>").

### 3. No Origin check (Medium, confirmed)
A socket with `Origin: https://evil.example` was accepted. Any website a player visits could silently open rooms,
use up server capacity (see 1) or join a room by code. **Fix:** `verifyClient` with an allowlist of your
release origins.

### 4. Room code enumeration (Medium)
4 letters from 24 gives 331,776 codes. `join` answers "No room with that code" without throttling, and many joins can be
sent on one socket. A scanner finds live private rooms quickly and can join or spectate them, since
spectating is allowed on private rooms. **Fix:** throttle failed joins per IP (for example 5 per minute and then
backoff). Do not let spectators into private rooms without the host's consent, or add a hidden 6-8 character
token to the invite link that the room checks.

### 5. Code randomness and PeerJS squatting (Low/Medium)
`makeCode(Math.random)` (peerLink, tvHost, localLink; the server uses `this.random`) is predictable in principle. Use
`crypto.getRandomValues`. PeerJS IDs are `yeetpowder-v1-<CODE>` on the public broker, so anyone can register a code
first (denying it) or connect to any live host ID by guessing. The public broker also comes with no SLA.
**Fix:** a longer random peer ID that is not derived from the shown code (the code maps to it through your server),
or your own PeerServer with a key. Add a TURN relay so blocked networks still connect (the relay sees only encrypted
DTLS traffic).

### 6. Aim input is unbounded (Medium, cheat)
`dYaw`/`dPitch` are clamped to ±pi per 8.3 ms step, so a 180° snap in one tick is legal. Bound it with a believable
per-step maximum (gamepad and touch maximum turn speed; a generous limit for mouse) and log suspicious snaps. See the plan below.

### 7. Names (Low)
Names are safe from injection but not from abuse: slurs, "ADMIN", lookalike characters (`ВАМF69` written in
Cyrillic), and unthrottled `profile` messages that churn the roster in every snapshot. **Fix:** normalise names
with NFKC, keep a small blocklist, reserve names, and allow one rename every 2 s. Add reporting and kicking before
public Quick Play grows.

### 8. KO log (Low)
`weapon-kos.jsonl` gets one line per weapon KO from every room, forever. Bots alone fill it. Rotate it or cap its
size, or turn it off by default in release.

### 9. Transport (deployment)
The server speaks plain `ws://` on 0.0.0.0:7357. On the internet, terminate TLS at the proxy (`wss://.../duel-ws`, the
same path Vite uses), firewall 7357 to localhost, and run as a non-root user.

## Anti-cheat plan (aimbots, speed hacks and friends)
The base rule is **server authority, and never trust the client**. The dedicated server already gets most of this
right. The plan, in order of value for effort:

1. **Authoritative everything (done on the dedicated server, keep it).** Movement, hits, damage, ammo and cooldowns are
   simulated from inputs only. A client never sends positions or "I hit X". This already defeats speed hacks,
   teleporting, infinite ammo, no-reload and damage edits on server rooms.
2. **Speed and timing.** Already, inputs above one per step are folded. Add: watch each socket's input rate
   over 5-10 s windows. Above about 1.1x the step rate for a long time means a modified client clock: log it and
   drop the extra inputs. Below the rate means lag, which needs no action.
3. **Ranked and public play only on the server.** P2P and TV rooms are casual (finding 2).
4. **Aim limits in `Room.push`.** Cap the turn per step (finding 6). This alone breaks "snap" aimbots, and smooth
   aimbots need statistics.
5. **Aimbot heuristics, logged server-side, in `src/net/` and testable in Vitest:**
   - Per player, record headshot and hit ratio by weapon, time-to-target after an enemy becomes visible, and the
     angular acceleration just before a shot (a snap-then-stop).
   - Flag players several standard deviations above the population (your bots give you a baseline for free).
   - Hits on targets that were **not visible** from the shooter (the server knows line of sight) catch wallhacks
     and triggerbots.
   - Act on accumulated evidence: shadow-queue flagged players together, then review them. Never auto-ban on one stat.
6. **Information hiding (anti-wallhack).** Snapshots currently send the full `SimState` with every player
   everywhere. Later, cull players a client cannot see or hear (a coarse visibility test per snapshot). This is the
   biggest step against ESP. It is expensive, so do it after release.
7. **Client hardening (low value, cheap).** Minify the release build and leave out `?debug` hooks that expose the sim.
   Accept that a browser client can always be read and changed, and spend effort on the server instead.
8. **Player tools.** Report a player from the scoreboard, votekick in public rooms, and keep a server-side replay
   (the highlight recorder already keeps transform history) so reports can be reviewed.

## Suggested order before release
1. Findings 1, 3 and 9 (DoS limits, Origin check, TLS and proxy): needed before the server is public.
2. Findings 4 and 5 (join throttle, crypto codes, private-room spectating).
3. Anti-cheat steps 3-4 (ranked only on the server, aim cap). Then step 5's logging so data builds up from launch.
4. Findings 7 and 8, then anti-cheat step 6 after launch.

## What was fixed (2026-12-04)
| # | Fix | Where |
|---|---|---|
| 1 | Per-IP sockets (10) and rooms (2), global room cap (48), 200 msg/s per socket (burst 400; over it the socket is closed), ping timeout 30 s | `src/net/serverGuard.ts`, `server/main.ts` |
| 3 | Origin check: same host, localhost or private LAN by default; only `YEET_ALLOWED_ORIGINS` when set | `originAllowed` |
| 4 | 8 wrong codes per minute per IP, then joins are refused for the rest of that minute | `ServerGuard.joinBlocked` |
| 5 | Room codes and TV seat tokens from Web Crypto | `secureRandom` in `protocol.ts`, `PadWorld.ts` |
| 6 | Look capped at `TUNING.maxLookPerStep` (0.5 rad per step). The extra is carried to later steps, in the room and the predictor alike, so prediction never diverges | `src/net/lookLimit.ts` |
| 7 | NFKC names, zero-width/BOM stripped, reserved staff names, Latin-plus-Cyrillic/Greek lookalikes refused, an empty `BLOCKED_WORDS` list to fill, one rename a second (latest kept) | `profile.ts`, `Room.setProfile` |
| 8 | KO log rotates to `.1` past 20 MB | `server/main.ts` |

Live re-probe against the hardened server: the cross-site socket was refused, 149 of 150 room floods were refused and
snapshots kept flowing, the ping flood socket was closed, and the socket cap stopped the code guesser.

**Still open:** finding 2 (P2P stays casual by design: keep ranked play off it), PeerJS squatting and the TURN relay
(finding 5, needs your own server), spectating private rooms without the host's consent, TLS (deployment, below), and
anti-cheat steps 6-8. **Steps 2 and 5 (evidence logging) are built: see below.**

**Release deployment:** run the server behind Caddy or nginx with TLS on `/duel-ws`, firewall port 7357 to localhost, and set
`YEET_ALLOWED_ORIGINS=https://<your domain>` and `YEET_TRUST_PROXY=1` (otherwise every player shares the proxy's
address and the per-IP limits apply to everyone together). `YEET_SOCKETS_PER_IP` / `YEET_ROOMS_PER_IP` /
`YEET_MAX_ROOMS` override the limits (test rigs use 100/50).

**Voice is relay-only (2026-12-14).** Room voice in server rooms connects strangers, so every call goes through a TURN
relay with `iceTransportPolicy: "relay"` (`src/net/voiceRelay.ts`): players see only the relay's address. The server
hands each seat expiring credentials (`server/turnCredentials.ts`): from Cloudflare Realtime TURN
(`YEET_CF_TURN_KEY_ID`, `YEET_CF_TURN_TOKEN`; the release setup) or self-hosted coturn (`YEET_TURN_URLS`,
`YEET_TURN_SECRET`), optionally `YEET_TURN_TTL` (s, default 6 h). Keys stay on the server, never in the repo. Without them voice is off: it never falls back to direct links.
`YEET_VOICE_DIRECT=1` re-enables direct voice for LAN development only. Still visible: the relay operator and the
PeerJS broker see addresses (privacy policy).

**Browser-hosted rooms are relay-only too (2026-12-14, ADR 0013).** Private codes, static-site Quick Play, TV couch and
phone pads use Cloudflare TURN with credentials from the TURN Worker (`server/turnWorker.ts`); on the public site no
relay means no room. Deploy steps: `docs/DEPLOY_SERVER.md` "Do this first".
Step-by-step setup (Cloudflare Tunnel + Cloudflare TURN): `docs/DEPLOY_SERVER.md`. Behind the tunnel use
`YEET_TRUST_PROXY=cloudflare` (reads `CF-Connecting-IP`).

## Anti-cheat evidence logging (2026-12-04, plan steps 2 and 5)
The server writes `cheat-watch.jsonl` (`YEET_CHEAT_LOG`; rotates at 20 MB; gitignored) from `src/net/cheatWatch.ts`.
For every seat it measures:
- input rate against the step rate
- look deltas over the cap
- hitscan accuracy and headshot ratio per weapon
- **snap hits** (a flick of at least 0.3 rad that stops dead, then a hit within 4 steps)
- **hidden aim** (about 10 times a second: the share of samples where the aim sits within 3° of an enemy behind a wall,
  up to 40 m away)

Server-side hits through walls are impossible (hitscan stops at walls), so hidden aim is the wallhack signal.

**Rows written:**
- a `window` row every 30 s, only for flagged humans
- a `left` row when a player leaves mid-match
- a `match` row per combatant at the finish

Bots get rows too and are never flagged, so they are the honest baseline.

**Ids:** each row carries a salted address hash (`YEET_LOG_SALT` keeps it stable across restarts), never an address.

**Review:**

```bash
python tools/cheat_report.py cheat-watch.jsonl cheat-watch.jsonl.1
```

The report lists HARD flags first. `look-over-cap` and `input-rate` never come from the real client. After those come
statistical outliers (z-score against everyone) and players well above every bot. It is evidence for review, never a
verdict, and nothing is kicked or banned automatically. The thresholds are in `WATCH` (cheatWatch.ts): tune them once
real logs show what honest play looks like.

Privacy: the log holds player names and address hashes. Mention it in the privacy policy (`docs/LEGAL.md`), and
delete old logs on a schedule.
