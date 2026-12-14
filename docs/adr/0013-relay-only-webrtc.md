# ADR 0013: Relay-only WebRTC through Cloudflare TURN

- **Status:** Accepted (BAMF69, 2026-12-14: worried that a streamer sharing a room code exposes their IP; chose
  Cloudflare TURN with a tunnel-hosted match server, and this quick fix for browser-hosted rooms first).

## Context
Browser-hosted rooms (private codes, Quick Play without a match server, TV couch, phone pads) and room voice are
WebRTC links between players. WebRTC exchanges network addresses, so every player in a room learned every other
player's public and home-network IP. The live site (GitHub Pages) has no match server, so all its online play was
of this kind.

## Decision
- On the public site every PeerJS peer is relay-only (`iceTransportPolicy: "relay"`) through Cloudflare Realtime
  TURN. Players then only see Cloudflare's addresses. `src/game/net/peerRelay.ts` (browser rooms),
  `src/net/voiceRelay.ts` (match-server voice).
- Credentials are short-lived and come from code that holds the API token: a Cloudflare Worker for browser rooms
  (`server/turnWorker.ts`, deployed from `cloudflare/turn-worker/`) and the match server for its voice
  (`server/turnCredentials.ts`). The token never ships to players.
- Fail closed: no relay, no room or voice; the game says why. Dev builds and home-network pages stay direct.
- No new package: the Worker is deployed with `npx wrangler` (a deploy tool, not shipped); coturn stays an
  alternative for the match server.

## Consequences
- Rooms depend on the Worker and Cloudflare TURN being up; if either fails, online code rooms fail (offline play
  still works).
- Relay traffic is billed by Cloudflare past 1,000 GB a month. Uncompressed, a full room measured ~15 KB per
  snapshot (~3.6 Mbit/s per guest, 12-23 GB per hour through the relay), so room traffic is now deflated
  (`src/net/wireZip.ts`, ~10x; the match server uses WebSocket permessage-deflate), and the Worker stops handing out
  credentials past `MONTHLY_LIMIT_GB` (`server/turnBudget.ts`, fail closed when it cannot read usage).
- Connections nobody uses are dropped (`src/net/idlePolicy.ts`, one place for every host: PeerJS rooms, TV couch,
  the match server): a remote player with no real input for 1 minute of play is warned at 0:45 and removed (a
  bot takes the seat), and a spectator is disconnected after 30 minutes. The host's own seat and local couch seats
  are never removed; lobbies and the results screen do not count.
- A human check gates the relay (BAMF69, 2026-12-14: "a check for players being human like a captcha"):
  Cloudflare Turnstile, verified by the Worker (`server/turnstile.ts`) before it hands out credentials, loaded by
  the game only when an online room opens (`src/game/net/humanCheck.ts`). Scripts get no relay and no room.
  Turnstile is Cloudflare's script on the player's page: name it in the privacy policy.
- A few ms of extra latency (Cloudflare's edge is near most players).
- The PeerJS broker (0.peerjs.com) still sees addresses while setting up links: name it in the privacy policy, or
  self-host a PeerServer later.
