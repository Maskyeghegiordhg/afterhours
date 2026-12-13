# Deployment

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
