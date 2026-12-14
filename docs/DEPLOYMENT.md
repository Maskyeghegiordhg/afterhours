# Deployment

You only need this to run AfterHours on a server. The Windows app already contains its own server.

## Self-hosting in one process (simplest)

The server package and Docker image run the website **and** the room server together. Friends open your address and everything works, with no separate frontend and no build-time addresses.

**From a release:** download `AfterHours-Server-<version>.zip`, unzip it, then:

```bash
cp .env.example .env     # optional: set AH_SECRET, PUBLIC_URL, TURN, etc.
./start.sh               # Windows: start.cmd    (needs Node.js 20+)
```

**Docker, from the repository:**

```bash
docker build -f apps/server/Dockerfile -t afterhours .
docker run -d -p 8787:8787 -v afterhours:/data -e AH_SECRET=$(openssl rand -hex 32) afterhours
```

**HTTPS.** Browsers only allow cameras and microphones on HTTPS (or `localhost`). Put the server behind a reverse proxy with a certificate and set `TRUST_PROXY=1` and `PUBLIC_URL`. Caddy example:

```
afterhours.example.com {
  reverse_proxy localhost:8787
}
```

For a home network only, `LAN_HTTPS=1` serves HTTPS on port 8788 with a self-signed certificate (friends see a one-time warning).

**Useful settings** (all optional): `AH_SECRET` (keeps sessions valid across restarts), `PUBLIC_URL` (what invite links use), `ALLOWED_ORIGINS` (extra sites allowed to use this server; same-origin is always allowed), `MAX_ROOM_SIZE`, `DATA_FILE` (persistent rooms), `CF_TURN_KEY_ID`/`CF_TURN_KEY_TOKEN` or `TURN_URLS`/`TURN_SECRET` (relay for strict networks), `YOUTUBE_API_KEY` (search). Every app (Windows, web, iPhone) can point at your server under *Settings → Connection*, or by opening any of its invite links.


## Free setup (no VPS, no card on Vercel or Render)

| Part | Where | Free limit |
|---|---|---|
| Website | Vercel (Hobby) | Plenty for a friend group |
| Room server | Render free web service (`render.yaml`) | Sleeps after 15 min with nobody connected; ~1 min to wake |
| Relay for strict networks | Cloudflare Realtime TURN | 1,000 GB/month |

1. Push the repo to GitHub.
2. **Render:** New → Blueprint → pick the repo. When asked, set `ALLOWED_ORIGINS` (fill it in after step 3) and the two Cloudflare values (step 4). Note the `https://….onrender.com` address.
3. **Vercel:** New Project → the repo → Root Directory `apps/web` → env `NEXT_PUBLIC_SIGNAL_URL` = the Render address → Deploy. Put the Vercel address into `ALLOWED_ORIGINS` on Render.
4. **Cloudflare (optional but recommended):** Cloudflare dashboard → Realtime → TURN Server → Create. Copy the key ID into `CF_TURN_KEY_ID` and the API token into `CF_TURN_KEY_TOKEN` on Render.
5. Open `https://<render-address>/health`. It should show `"ok":true`, plus `"turn":true` if step 4 is done.

Before a watch session, open the site about a minute early so Render can wake up. While anyone is in a room it stays awake.

## Self-hosted setup (VPS)

Total cost for a friend group: **€0–5 a month**. Vercel's free tier hosts the web app; one small VPS runs the signalling server and the TURN relay.

## 1. Signalling and TURN server (VPS)

Any Linux box with a public IPv4 address works: Hetzner, Oracle free tier, a home server with port forwarding.

```bash
git clone <your-repo> afterhours && cd afterhours/deploy
cp ../apps/server/.env.example .env
# edit .env:
#   AH_SECRET=<random 32+ chars>
#   ALLOWED_ORIGINS=https://afterhours.vercel.app
#   TURN_SECRET=<another random string>
#   TURN_URLS=turn:<your-ip>:3478?transport=udp,turn:<your-ip>:3478?transport=tcp
docker compose up -d
```

Firewall: open TCP 443 (reverse proxy), TCP/UDP 3478 and UDP 49160–49200 (TURN media).

TLS for the WebSocket, with Caddy (`/etc/caddy/Caddyfile`):

```
signal.yourdomain.com {
  reverse_proxy 127.0.0.1:8787
}
```

Check it: `curl https://signal.yourdomain.com/health` should return `{"ok":true,…,"turn":true}`.

## 2. Web app (Vercel)

1. Import the repository in Vercel.
2. **Root directory:** `apps/web` (Vercel detects the npm workspace).
3. Environment variable: `NEXT_PUBLIC_SIGNAL_URL=https://signal.yourdomain.com`.
4. Deploy, then add the Vercel URL (and any custom domain) to `ALLOWED_ORIGINS` on the server and restart it.

## 3. Optional

- `YOUTUBE_API_KEY` (Google Cloud → YouTube Data API v3, free quota of 10,000 units a day) turns on search and playlist import. One search costs 100 units.
- `MAX_ROOM_SIZE`: default 8. Above 5 people, consider the SFU from the roadmap.

## Secrets

- No secret is ever sent to the browser. `NEXT_PUBLIC_*` variables are public by design and contain only URLs.
- `.env` files are git-ignored. Put production values in Vercel's and the server's environments only.
- Rotating `AH_SECRET` signs everyone out of their resume tokens. Nothing else is affected.
