# Deploying the match server (Cloudflare Tunnel + Cloudflare TURN)

> Public Quick Play (strangers matched by the WebSocket server) with relay-only voice.
> The game page stays on GitHub Pages behind Cloudflare. The match server runs on any small Linux box and reaches
> Cloudflare through an outbound tunnel: no open ports, and its address is never published. Voice goes through
> Cloudflare's TURN relay. Written 2026-12-14, not yet run for real: **verify each step on the first deploy.**
> Security background: `docs/SECURITY_AUDIT.md` ("Release deployment", "Voice is relay-only").

## Do this first: privacy relay for code rooms (no server needed)
Browser-hosted rooms (private codes, Quick Play on the static site, TV couch, phones) are relay-only on the public
site: the game asks `https://yeetpowder.com/api/turn` for Cloudflare TURN credentials, and **until that answers,
online rooms are refused** ("Couldn't reach the privacy relay"; offline play still works). So deploy this Worker
before (or with) the next GitHub Pages release. ADR 0013.

1. Create the TURN key: step 3 below (Cloudflare dashboard → Realtime → TURN keys). Keep its Key ID and token.
2. On your PC, in the repo:
   ```bash
   cd cloudflare/turn-worker
   ```
   ```bash
   npx wrangler login
   ```
   ```bash
   npx wrangler secret put TURN_KEY_ID
   ```
   ```bash
   npx wrangler secret put TURN_TOKEN
   ```
   (paste each value when asked; they are stored in Cloudflare, never in the repo)
   ```bash
   npx wrangler deploy
   ```
   `wrangler.toml` routes `yeetpowder.com/api/turn` to the Worker and allows only `https://yeetpowder.com` and
   `www.` pages. If wrangler rejects the `[[ratelimits]]` block, delete it, deploy, and add a rate-limiting rule for
   `/api/turn` in the dashboard instead (Security → WAF → Rate limiting rules).
3. **Spending cutoff** (stops credentials before the bill grows; Cloudflare has no hard cap of its own):
   - In `wrangler.toml`, set `ACCOUNT_ID` (dashboard: account home, right-hand side) and keep or change
     `MONTHLY_LIMIT_GB` (900 by default: 1,000 GB a month is free).
   - Dashboard → My Profile → API Tokens → Create Token → Custom: permission **Account → Account Analytics → Read**,
     your account only. Then:
     ```bash
     npx wrangler secret put ANALYTICS_TOKEN
     ```
   - Make up a long random admin key (a password manager can generate one) for the usage check:
     ```bash
     npx wrangler secret put ADMIN_KEY
     ```
   - `npx wrangler deploy` again.
4. **Human check (Turnstile)**: no relay credentials, so no online room, without passing Cloudflare's "are you a
   person" check. Usually invisible; a box appears only when Cloudflare is unsure.
   - Dashboard → Turnstile → Add widget: name `yeetpowder`, hostnames `yeetpowder.com` and `www.yeetpowder.com`,
     widget mode **Managed**. It shows a **site key** (public) and a **secret key**.
   - Site key: GitHub → the repo → Settings → Secrets and variables → Actions → **Variables** tab → New **repository**
     variable `TURNSTILE_SITEKEY` = the site key. Not an environment variable: the build job has no environment, so it cannot read one. The Pages build puts it in the game.
   - Secret key, from `cloudflare/turn-worker`:
     ```bash
     npx wrangler secret put TURNSTILE_SECRET
     ```
     then `npx wrangler deploy`.
   - Order matters: set the variable and redeploy the site **before or together with** the secret. With the secret
     set and an old build without the site key, every online room is refused.
5. Check:
   - Open `https://yeetpowder.com/api/turn` in the browser: `{"error":"origin"}` (403) is correct (a typed URL
     sends no Origin). With Turnstile on, a game request without a passed check gets `{"error":"human check"}`.
   - **The cutoff can see your usage** (its query follows Cloudflare's TURN analytics page, but has not run yet):
     ```bash
     curl -H "Authorization: Bearer <your ADMIN_KEY>" https://yeetpowder.com/api/turn/usage
     ```
     Good: `{"allowed":true,"usedGb":0.0,...}` with a number close to the dashboard's Realtime usage.
     `"usage unknown (refresh failed: analytics: ...)"` means the dataset or field names are wrong: paste that
     message to Claude, or fix `USAGE_DATASET` / `USAGE_SUM_FIELDS` in `wrangler.toml`.
     While usage is unknown for over 24 h, rooms are refused (fail closed).
   - In the game, Party → Code room → the room opens; in `chrome://webrtc-internals` a joined friend's selected
     candidate pair is type `relay`.
6. In the Cloudflare dashboard, also turn on billing notifications (a second line of defence; the cutoff counts
   only from credentials it hands out, and ones already handed out keep working up to 8 h).

What it costs: game traffic is compressed (about 10x), so a full 8-player room is roughly 1-2 GB of relay traffic
per hour and a two-player room well under 1 GB (estimates; the usage check above shows the real numbers). The free
1,000 GB covers several hundred full-room hours a month; past it, $0.05 per GB.

Builds hosted somewhere else (itch.io) must be built with `VITE_YEET_TURN_URL=https://yeetpowder.com/api/turn` and
their page origin added to `ALLOWED_ORIGINS` in `wrangler.toml`, or their online rooms are refused.

## What you end up with
```
players ──https──> yeetpowder.com        GitHub Pages (Cloudflare proxied): the game page
        ──wss────> play.yeetpowder.com   Cloudflare ══tunnel══> cloudflared on the box ──> match server :7357
        ──turn───> turn.cloudflare.com   Cloudflare's relay: players see only Cloudflare's addresses
```

## 0. One code change is still needed
Release builds never try the match server today (`MATCH_SERVER = import.meta.env.DEV` in
`src/game/net/partySession.ts`, and the socket URL is the page's own host). Public Quick Play needs the build to try
`wss://play.yeetpowder.com/duel-ws` first and keep the browser-hosted room as the fallback. Ask Claude for it. The
server below can be set up and tested before that.

## 1. A box to run it on
Anything with Ubuntu 22.04/24.04 and Node 22: a ~$5 VPS in US West (AWS Lightsail Oregon, Vultr Seattle/LA, Linode
Fremont, DigitalOcean SFO), Oracle Cloud's free tier, or a PC at home (the tunnel hides your home address; the game is
down while that PC is off). Traffic is small: voice does not pass through it.

If it is a VPS, close everything but SSH in its firewall (the provider's panel, or):
```bash
ufw default deny incoming && ufw allow OpenSSH && ufw enable
```

## 2. The match server
```bash
apt update && apt -y install git curl && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt -y install nodejs
```
```bash
adduser --system --group --home /opt/yeet yeet && mkdir -p /opt/yeet/logs && chown yeet:yeet /opt/yeet/logs
```
```bash
sudo -u yeet git clone https://github.com/BAMF69/Yeetpowder.git /opt/yeet/app
```
```bash
cd /opt/yeet/app && sudo -u yeet npm ci && sudo -u yeet npx vite build --ssr server/main.ts --outDir build/server --emptyOutDir
```
(The repo is private: clone with a read-only deploy key or a fine-grained token. No Git LFS needed: the server loads no
art.)

## 3. Cloudflare TURN key (dashboard)
1. Cloudflare dashboard → **Realtime** (also listed as Calls / Realtime TURN) → **TURN keys** → **Create**. Name it
   `yeetpowder-voice`.
2. Copy the **Key ID** and the **API token** it shows. The token is shown once: it goes only into `/etc/yeet.env`
   on the box (below), never into the repo or the game page.
3. Check the free allowance and price per GB on that page and set a usage notification if offered.

## 4. Environment file
`/etc/yeet.env` (`chmod 600`, owned by root; systemd reads it):
```
YEET_ALLOWED_ORIGINS=https://yeetpowder.com,https://www.yeetpowder.com
YEET_TRUST_PROXY=cloudflare
YEET_CF_TURN_KEY_ID=<Key ID>
YEET_CF_TURN_TOKEN=<API token>
YEET_LOG_SALT=<openssl rand -hex 32; keep it fixed so cheat-log hashes stay comparable>
YEET_CHEAT_LOG=/opt/yeet/logs/cheat-watch.jsonl
YEET_WEAPON_KO_LOG=/opt/yeet/logs/weapon-kos.jsonl
```
`YEET_TRUST_PROXY=cloudflare` takes each player's address from the `CF-Connecting-IP` header that the tunnel adds
(per-IP limits and cheat logs need it). Only use it behind the tunnel: with port 7357 reachable directly, anyone could
fake that header.

## 5. Run it as a service
`/etc/systemd/system/yeet.service`:
```
[Unit]
Description=Yeetpowder match server
After=network-online.target

[Service]
User=yeet
WorkingDirectory=/opt/yeet/app
EnvironmentFile=/etc/yeet.env
ExecStart=/usr/bin/node build/server/main.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/opt/yeet/logs
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```
```bash
systemctl daemon-reload && systemctl enable --now yeet && journalctl -u yeet -n 20
```
Expect `DUEL_SERVER_READY port 7357`. The server listens on all interfaces; on a home PC, keep 7357 closed in its
firewall too (the tunnel reaches it on localhost).

## 6. The tunnel
Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → Cloudflared → name it
`yeetpowder`. The page shows an install command with a token; run it on the box (it installs `cloudflared` as a
service). Then, on the tunnel's **Public Hostname** tab, add:

| Subdomain | Domain | Path | Service |
|---|---|---|---|
| `play` | `yeetpowder.com` | `duel-ws` | `http://localhost:7357` |

That creates the `play` DNS record by itself. Anything else on `play.yeetpowder.com` gets Cloudflare's 404.
In the hostname's settings, **Additional application settings → HTTP Settings**: leave WebSockets on (Network tab of
the zone: WebSockets enabled).

## 7. Check it
- From your PC, `https://play.yeetpowder.com/duel-ws` should answer with an upgrade error such as 426 (fine: it wants a
  WebSocket). 502 or 1033 means the tunnel cannot reach port 7357 (is `yeet` running?).
- `journalctl -u yeet -f` while you join: a line `could not get Cloudflare TURN credentials` means the key ID or token
  is wrong; voice then stays off by design.
- After step 0: two devices on different networks, Quick Play, both turn voice on and talk. In
  `chrome://webrtc-internals` the selected candidate pair is type `relay` on both ends and the remote address is
  Cloudflare's, not the other player's.

## 8. Updating
```bash
cd /opt/yeet/app && sudo -u yeet git pull && sudo -u yeet npm ci && sudo -u yeet npx vite build --ssr server/main.ts --outDir build/server --emptyOutDir && systemctl restart yeet
```
Deploy the server together with the GitHub Pages build: both sides speak the same protocol.

## 9. Housekeeping
- `apt install unattended-upgrades` for security updates.
- Cheat review: copy `/opt/yeet/logs/cheat-watch.jsonl` off and run `python tools/cheat_report.py`.
- Privacy policy (`docs/LEGAL.md`): the match server, Cloudflare (proxy, tunnel and TURN) and, for private rooms, the
  PeerJS broker see players' IP addresses; the game's logs keep salted hashes only.
- Rotating the TURN token: create a new one in the dashboard, update `/etc/yeet.env`, `systemctl restart yeet`, delete
  the old one. Credentials already given to players expire after `YEET_TURN_TTL` (default 6 h).

## Appendix: self-hosted coturn instead of Cloudflare TURN
The server also mints coturn credentials: set `YEET_TURN_URLS` (`turn:turn.example.com:3478,turns:turn.example.com:5349`)
and `YEET_TURN_SECRET` (coturn's `static-auth-secret`, with `use-auth-secret` in `turnserver.conf`) instead of the
`YEET_CF_TURN_*` pair (Cloudflare wins if both are set). coturn needs a public address with UDP ports open (3478,
5349, a relay range such as 49152-65535), so it cannot sit behind the tunnel: use a VPS and a DNS-only (grey cloud)
record. Restrict it with `denied-peer-ip` for private ranges, `no-tcp-relay`, `user-quota`, `total-quota` and
`max-bps`.
