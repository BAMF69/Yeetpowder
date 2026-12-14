# Deploying the match server and the voice relay

> Public Quick Play (strangers matched by the WebSocket server) and relay-only voice, on one small Linux VPS.
> The game page itself stays on GitHub Pages behind Cloudflare; only the server lives on the VPS.
> Written 2026-12-14, not yet run against a real VPS: **verify each step on the first deploy.**
> Security background: `docs/SECURITY_AUDIT.md` ("Release deployment", "Voice is relay-only").

## What you end up with
```
players ──https──> yeetpowder.com         (GitHub Pages, Cloudflare proxied: the game page)
        ──wss────> play.yeetpowder.com     (Cloudflare proxied) ──> VPS: Caddy :443 ──> match server :7357
        ──turn───> turn.yeetpowder.com     (DNS only, grey cloud) ──> VPS: coturn :3478 / :5349 + relay ports
```
Players only ever learn the VPS's address (the relay), never each other's.

## 0. Before you start: one code change is still needed
Release builds never try the match server today: `MATCH_SERVER = import.meta.env.DEV` in
`src/game/net/partySession.ts`, and the socket URL is the page's own host. Before public Quick Play works, the build
must try `wss://play.yeetpowder.com/duel-ws` first (and keep the browser-hosted room as the fallback). Ask Claude for
that change; it is small. The server below can be set up and tested before it.

## 1. Rent the VPS
- Any small Ubuntu 24.04 VPS works. Cheapest with lots of traffic: Hetzner Cloud CX22 (2 vCPU, 4 GB, ~20 TB/month;
  check the current price). A full 8-player voice room moves roughly 2 GB an hour through the relay.
- Add your SSH key when creating it. Note its public IPv4 (below: `203.0.113.10`).
- Set a budget alert or check the traffic graph in the provider's console.

## 2. Cloudflare DNS (dashboard: yeetpowder.com → DNS → Records)
| Type | Name | Content | Proxy |
|---|---|---|---|
| A | `play` | `203.0.113.10` | **Proxied** (orange): hides the VPS, carries WebSockets |
| A | `turn` | `203.0.113.10` | **DNS only** (grey): Cloudflare cannot carry TURN/UDP |

SSL/TLS → Overview: set the mode to **Full (strict)** (Caddy gets a real certificate below).

## 3. Base setup on the VPS
```bash
ssh root@203.0.113.10
```
```bash
apt update && apt -y upgrade && apt -y install git ufw caddy coturn
```
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt -y install nodejs
```
```bash
adduser --system --group --home /opt/yeet yeet
```

Firewall. 443 only from Cloudflare (so nobody can bypass it and fake their address), TURN open to all:
```bash
ufw default deny incoming && ufw allow OpenSSH
```
```bash
for ip in $(curl -fsSL https://www.cloudflare.com/ips-v4) $(curl -fsSL https://www.cloudflare.com/ips-v6); do ufw allow proto tcp from $ip to any port 443,80; done
```
```bash
ufw allow 3478 && ufw allow 5349 && ufw allow 49152:65535/udp && ufw enable
```
Port 7357 stays closed: only Caddy on the same machine talks to the match server.

## 4. The match server
```bash
sudo -u yeet git clone https://github.com/BAMF69/Yeetpowder.git /opt/yeet/app
```
```bash
cd /opt/yeet/app && sudo -u yeet npm ci && sudo -u yeet npx vite build --ssr server/main.ts --outDir build/server --emptyOutDir
```
(The repo is private: use a read-only deploy key or a fine-grained token for the clone. No Git LFS needed: the server
loads no art.)

Make the TURN secret (keep it only on the VPS; never commit it, never put it in the client):
```bash
openssl rand -hex 32 > /etc/yeet-turn-secret && chmod 640 /etc/yeet-turn-secret && chgrp turnserver /etc/yeet-turn-secret
```

`/etc/yeet.env` (`chmod 600`, owned by root; systemd reads it):
```
YEET_ALLOWED_ORIGINS=https://yeetpowder.com,https://www.yeetpowder.com
YEET_TRUST_PROXY=1
YEET_TURN_URLS=turn:turn.yeetpowder.com:3478?transport=udp,turn:turn.yeetpowder.com:3478?transport=tcp,turns:turn.yeetpowder.com:5349?transport=tcp
YEET_TURN_SECRET=<paste the contents of /etc/yeet-turn-secret>
YEET_LOG_SALT=<another openssl rand -hex 32; keep it fixed so cheat-log hashes stay comparable>
YEET_CHEAT_LOG=/opt/yeet/logs/cheat-watch.jsonl
YEET_WEAPON_KO_LOG=/opt/yeet/logs/weapon-kos.jsonl
```
```bash
mkdir -p /opt/yeet/logs && chown yeet:yeet /opt/yeet/logs
```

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
Expect `DUEL_SERVER_READY port 7357`.

## 5. Caddy (TLS and the /duel-ws path)
`/etc/caddy/Caddyfile`:
```
play.yeetpowder.com {
	handle /duel-ws* {
		reverse_proxy 127.0.0.1:7357 {
			# Cloudflare's own header is the player's real address; X-Forwarded-For can be faked by the client.
			header_up X-Forwarded-For {http.request.header.CF-Connecting-IP}
		}
	}
	respond 404
}
```
```bash
systemctl reload caddy
```
Caddy fetches a Let's Encrypt certificate by itself (through Cloudflare on port 80/443).

## 6. coturn (the voice relay)
Certificate for `turns:` on 5349 (turn is grey-cloud, so a normal Let's Encrypt cert works). Caddy holds port 80, so
let Caddy fetch it by adding this block to the Caddyfile and reloading:
```
turn.yeetpowder.com {
	respond 404
}
```
The cert then lives under `/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/turn.yeetpowder.com/`.
Copy it where coturn can read it, and repeat after renewals (a weekly cron line that copies and runs
`systemctl restart coturn` is enough):
```bash
d=/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/turn.yeetpowder.com
install -o turnserver -m 640 $d/turn.yeetpowder.com.crt /etc/turn-cert.pem && install -o turnserver -m 640 $d/turn.yeetpowder.com.key /etc/turn-key.pem
```
(Port 443 for this name is only open to Cloudflare in the firewall; if Let's Encrypt cannot reach it, open 80 to all
for the first issue.)

`/etc/turnserver.conf` (replace the file):
```
listening-port=3478
tls-listening-port=5349
external-ip=203.0.113.10
min-port=49152
max-port=65535
realm=yeetpowder.com
use-auth-secret
static-auth-secret=<the contents of /etc/yeet-turn-secret>
cert=/etc/turn-cert.pem
pkey=/etc/turn-key.pem
fingerprint
no-cli
no-multicast-peers
no-tcp-relay
# never relay into the VPS itself or private networks (stops the relay being used to probe them)
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
# abuse limits: voice needs ~50 kbit/s per stream
user-quota=12
total-quota=400
max-bps=64000
stale-nonce=600
log-file=/var/log/turnserver.log
simple-log
```
```bash
sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn; systemctl enable --now coturn && systemctl restart coturn
```

## 7. Check it
- Match server through Cloudflare (from your PC): `https://play.yeetpowder.com/duel-ws` should answer (a WebSocket
  upgrade error such as 426 is fine; 502 means Caddy cannot reach port 7357).
- Relay: make test credentials on the VPS and try them in the Trickle ICE page
  (webrtc.github.io/samples/src/content/peerconnection/trickle-ice/), "relay" candidates only:
  ```bash
  u="$(( $(date +%s) + 3600 )):test"; echo "$u"; printf %s "$u" | openssl dgst -sha1 -hmac "$(cat /etc/yeet-turn-secret)" -binary | base64
  ```
  Server `turn:turn.yeetpowder.com:3478`, the printed username and password. A `relay` candidate with the VPS IP
  means it works. No candidate: check ufw, `external-ip`, and `/var/log/turnserver.log`.
- In game (after step 0): two devices on different networks, Quick Play, both turn voice on and talk. In
  `chrome://webrtc-internals` the selected candidate pair should be type `relay` on both ends.

## 8. Updating
```bash
cd /opt/yeet/app && sudo -u yeet git pull && sudo -u yeet npm ci && sudo -u yeet npx vite build --ssr server/main.ts --outDir build/server --emptyOutDir && systemctl restart yeet
```
Players and the server need the same protocol: deploy the server together with the GitHub Pages build.

## 9. Housekeeping
- `apt install unattended-upgrades` for security updates.
- Review cheat flags: copy `/opt/yeet/logs/cheat-watch.jsonl` off and run `python tools/cheat_report.py`.
- Privacy policy (`docs/LEGAL.md`): the match server and relay see players' IP addresses (logs keep salted hashes),
  and the PeerJS broker sees them for private rooms.
- Rotating the TURN secret: change `/etc/yeet-turn-secret`, both config files, restart both services; old credentials
  stop working at once (players rejoin voice).
