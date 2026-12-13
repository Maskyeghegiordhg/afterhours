# AfterHours

A private screening room for small groups of friends. Watch YouTube or your own films in sync, share a screen in high quality, and talk over clear voice and video. There's no public discovery, no ads and no accounts to create.

![Cinema layout](docs/screenshots/cinema.png)

| Landing | Pre-join lobby | Screen share |
|---|---|---|
| ![](docs/screenshots/landing.png) | ![](docs/screenshots/lobby.png) | ![](docs/screenshots/screen-share.png) |

> Screenshots come from the automated two-browser test suite, so the green squares are Chrome's fake camera.

## What works today

Everything below is implemented and covered by automated tests that run two or three real Chrome instances against the real server. See [docs/ROADMAP.md](docs/ROADMAP.md) for the full, honest status.

- **Private rooms.** Invite links use 128-bit random IDs. Rooms can have a password, a waiting room with approve/deny, room locking, kick, host transfer and automatic host handover. A dropped connection rejoins as the same person within 30 seconds. Rooms can be temporary or persistent.
- **Voice and video.** Peer-to-peer WebRTC in a full mesh, using Opus audio. There are five voice profiles (natural, strong noise suppression, music, low bandwidth, studio), plus push-to-talk, mute/deafen, per-person volume, speaker selection, speaking indicators, device switching and mirror preview.
- **Screen sharing.** Quality targets from 480p30 to 4K60, with Movie, Gaming, Presentation and Low-bandwidth profiles that set content hints, degradation preference, frame-rate caps and bitrate. You can change quality while sharing, and tab/system audio is shared where Chromium supports it. Codec choice prefers AV1 or VP9 only when the browser reports hardware-efficient encoding, otherwise H.264 or VP8. A live resolution/fps/codec readout is included.
- **Synced YouTube.** Paste links, play now or queue them, vote on what plays next, drag to reorder, and turn autoplay on or off. Play, pause, seek and speed are shared, with drift correction and late joiners landing at the current position. Videos that can't be embedded get a graceful fallback. Playlist import and search are available with an optional API key. It uses the official IFrame API only: no ad or restriction bypass.
- **Local films.** *Watch in sync*: everyone opens their own copy, verified by a SHA-256 fingerprint, and nothing is uploaded. *Stream a file*: only you need it, and it is sent as a screen share. Subtitles (.srt/.vtt) are supported.
- **Chat.** Replies, editing, deletion, reactions, pins, @mentions, search, typing indicators and unread badges. Links are not previewed, to protect privacy.
- **Rooms that feel like rooms.** Cinema, Lounge, Gaming, Face-to-face and Minimal layouts, ambient light from what's playing, floating emoji reactions, audio ducking while friends talk, and keyboard shortcuts.
- **Installable PWA.** Includes iOS safe-area support and a reduced-effects mode for older hardware.

## Architecture in one picture

```
 Browser (Next.js on Vercel)                 Your small server (Docker)
 ┌───────────────────────────┐   wss://      ┌──────────────────────────┐
 │ UI · Session · Mesh (RTC) │◀────────────▶│ Signalling (Node + ws)   │
 └─────────────┬─────────────┘  rooms, chat, │ rooms · auth · playback  │
               │                 playback    └──────────────────────────┘
               │  DTLS-SRTP media, peer-to-peer
               ▼  (relayed only when a direct path fails)
 Other browsers ◀──────────────▶ coturn TURN relay (optional, same VPS)
```

Vercel hosts the static/edge frontend only. Long-lived WebSockets and media never touch Vercel functions. Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it locally

Requirements: Node 20+.

```bash
git clone <your-fork> afterhours && cd afterhours
npm install
cp apps/web/.env.example apps/web/.env.local
cp apps/server/.env.example apps/server/.env
npm run dev            # server on :8787, web on :3000
```

Open http://localhost:3000, create a room, then open the invite link in a second browser profile.

## Test

```bash
npm run typecheck
npm test               # server unit tests (rooms, auth, host controls, queue, chat)
npm run build && npm run test:e2e   # multi-browser WebRTC tests with fake devices
```

## Deploy

1. **Frontend → Vercel.** Import the repo, set the root directory to `apps/web`, and set `NEXT_PUBLIC_SIGNAL_URL=https://signal.yourdomain`.
2. **Signalling and TURN → any small VPS.** Run `deploy/docker-compose.yml` behind Caddy or nginx for TLS. Set `ALLOWED_ORIGINS` to your Vercel URL.

**Completely free option:** Vercel for the website, Render's free plan for the room server (`render.yaml` included) and Cloudflare's free TURN relay. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) has both setups step by step.

## Privacy and security

- Media is encrypted in transit (DTLS-SRTP) and flows peer-to-peer. When it's relayed through TURN, the relay can't decrypt it, but **AfterHours does not claim end-to-end encryption**, because that hasn't been independently verified for every path. See [SECURITY.md](SECURITY.md).
- The server keeps chat and room state in memory. Persistent rooms store settings only (and a scrypt password hash), never media or messages.
- Nothing is recorded. Recording isn't implemented.

## Platform notes

- **Desktop Chrome/Edge:** full feature set.
- **Firefox:** everything except tab/system audio in screen share.
- **Safari (macOS):** voice, video, watching, chat. Screen sharing works, but without system audio, and "Stream a file" is unavailable.
- **iPhone/iPad:** add it to the Home Screen from Safari. iOS browsers can't share a screen. Watching other people's shares works. A native ReplayKit app needs Apple signing; see [docs/IOS.md](docs/IOS.md).
- **Windows desktop app:** planned (Tauri). See the roadmap.

## Bandwidth

Mesh calls send a separate copy of your stream to each friend. A 1080p30 screen share to three friends needs about 13.5 Mbps of upload. See [docs/BANDWIDTH.md](docs/BANDWIDTH.md) for tables and when to add an SFU.

## License

MIT
