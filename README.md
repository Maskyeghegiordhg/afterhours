# AfterHours

Your own cinema. Point AfterHours at a folder of films and they become a poster library that plays straight from your device, offline, from a seat in a 3D cinema if you like. Then invite friends to watch films, YouTube or any website together, share a screen in up to 4K, and talk over clear voice and video. There are no accounts, no ads and no public rooms, and **you can run all of it yourself**: no one else's server, website or keys are needed.

![Home page, set inside the 3D cinema](docs/screenshots/landing.png)

![A friend streaming a 4K film, watched from a seat in the 3D cinema](docs/screenshots/cinema-3d.png)

![My films](docs/screenshots/library.png)

| Invite friends | Shared browser, seen by a friend | Setup |
|---|---|---|
| ![](docs/screenshots/invite.png) | ![](docs/screenshots/shared-browser.png) | ![](docs/screenshots/setup.png) |

> Screenshots come from the automated test suite, so the green squares are Chrome's fake camera.

## Download

Go to **[Releases](../../releases)** and pick the file for your device. You don't need a GitHub account.

| You have | Download | Notes |
|---|---|---|
| Windows 10/11 PC (most PCs) | `AfterHours-Windows-Setup-<version>.exe` | One installer for x64 and ARM64. Installs for your user only; no admin needed. |
| Windows, no install | `AfterHours-Windows-x64-<version>.zip` (or `-arm64-`) | Unzip anywhere, run `AfterHours.exe`. Settings stay in your user profile. |
| iPhone / iPad | Nothing to download | Open your friend's invite link in Safari. To keep it: Share → **Add to Home Screen**. |
| Mac, Linux, Android, Chromebook | Nothing to download | Open the invite link in Chrome, Edge, Firefox or Safari. |
| A server or always-on PC | `AfterHours-Server-<version>.zip` | Website and room server in one folder. Needs Node.js 20+, or Docker. |

`SHA256SUMS.txt` in each release lets you check that a download wasn't changed.

**"Windows protected your PC".** The Windows builds are not code-signed yet, because signing needs a paid certificate. The first time you run the app, Windows SmartScreen may warn you. Click **More info → Run anyway** if you trust where you got it. Only download AfterHours from this repository's Releases page. Details: [docs/WINDOWS.md](docs/WINDOWS.md).

**iPhone:** there is no App Store app, and an unsigned iOS app can't be installed from GitHub. iPhones join through Safari, and that covers voice, video, chat, watching YouTube and watching shares. iOS can't share its own screen from a browser. See [docs/IOS.md](docs/IOS.md).

## Three ways to connect

1. **Same Wi-Fi.** The Windows app runs its own room server. Friends on the same network see your computer under *On your network* or open the LAN link from the invite, with no internet needed. The connection uses HTTPS with a certificate your app makes. The app pins it automatically; browsers show a one-time warning.
2. **Over the internet, no server.** In a room, open **People → Invite → Invite over the internet**. The app opens a free, temporary Cloudflare tunnel and gives you a public link and code. Video and voice still go directly between you and your friends wherever the network allows. The link stops working when you turn it off or close the app.
3. **Your own server.** Run the server package (or Docker image) on a VPS, home server or free host, and give friends its address. Anyone can point their app at it under *Settings → Connection*. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Invites come as a link, an `afterhours://` app link, a short code like `K7P-2QX` and a QR code. AfterHours only shows links that can actually reach you. If none can, it tells you so instead of giving you a dead link.

## What works today

Everything below is implemented and covered by automated tests that run two or three real Chrome instances (and the real desktop app) against the real server. See [docs/ROADMAP.md](docs/ROADMAP.md) for the full, honest status.

- **My films.** Choose a folder or drop files in. Posters come from the films, series are grouped, and you carry on where you stopped. Nothing is copied or uploaded.
- **Film player.** Frame previews on the timeline, automatic subtitles with size and delay, speed, volume up to 200%, night mode, picture in picture. Formats are whatever Chromium can decode: H.264, VP9 and AV1 video with AAC, MP3, Opus or FLAC sound. HEVC depends on the graphics card, and Dolby or DTS sound isn't supported.
- **3D cinema.** A hall lit by the film itself. Pick a seat, look around, and in a room see your friends in the seats ahead.
- **Private rooms.** Invite links use 128-bit random IDs. Rooms can have a password, a waiting room with approve/deny, room locking, kick, host transfer and automatic host handover. A dropped connection rejoins as the same person within 30 seconds. Rooms can be temporary or persistent.
- **Voice and video.** Peer-to-peer WebRTC in a full mesh, using Opus audio. There are five voice profiles (natural, strong noise suppression, music, low bandwidth, studio), plus push-to-talk, mute/deafen, per-person volume, speaker selection, speaking indicators, device switching and mirror preview.
- **Screen sharing.** Quality targets from 480p30 to 4K60, with Movie, Gaming, Presentation and Low-bandwidth profiles that set content hints, degradation preference, frame-rate caps and bitrate. You can change quality while sharing, and tab/system audio is shared where Chromium supports it. Codec choice prefers AV1 or VP9 only when the browser reports hardware-efficient encoding, otherwise H.264 or VP8. A live resolution/fps/codec readout is included.
- **Synced YouTube.** Paste links, play now or queue them, vote on what plays next, drag to reorder, and turn autoplay on or off. Play, pause, seek and speed are shared, with drift correction and late joiners landing at the current position. Videos that can't be embedded get a graceful fallback. Playlist import and search are available with an optional API key. It uses the official IFrame API only: no ad or restriction bypass.
- **Local films together.** *Watch in sync*: everyone opens their own copy, verified by a SHA-256 fingerprint, and nothing is uploaded. *Stream a file*: only you need it, and it is sent as a screen share. Subtitles (.srt/.vtt) are supported.
- **Chat.** Replies, editing, deletion, reactions, pins, @mentions, search, typing indicators and unread badges. Links are not previewed, to protect privacy.
- **Rooms that feel like rooms.** Cinema, Lounge, Gaming, Face-to-face and Minimal layouts, ambient light from what's playing, floating emoji reactions, audio ducking while friends talk, and keyboard shortcuts.
- **Shared browser (Windows app).** Paste any link and AfterHours opens it in a built-in browser that friends watch live, with sound. You can let friends click, scroll and type in it. Nothing else on your computer is reachable. Sites that use DRM (Netflix, Prime Video, Disney+, Hotstar and similar) show a black picture by design, and AfterHours does not try to get around that.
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

In the Windows app and the server package, the website and the signalling server are one process on your machine. In the hosted version, Vercel hosts the static/edge frontend only. Long-lived WebSockets and media never touch Vercel functions. Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Build and run it yourself

Requirements: Node 20+.

```bash
git clone <your-fork> afterhours && cd afterhours
npm install
cp apps/web/.env.example apps/web/.env.local
cp apps/server/.env.example apps/server/.env
npm run dev            # server on :8787, web on :3000
```

Open http://localhost:3000, create a room, then open the invite link in a second browser profile.

Windows app and server package:

```bash
npm run build:static                 # the web app as static files (apps/web/out)
npm run desktop:install && npm run desktop:build
npm --prefix apps/desktop start      # run the desktop app
npm --prefix apps/desktop run dist:win   # Windows installer + portable zips (on Windows)
npm run build -w @afterhours/server && npm run package:server   # release/AfterHours-Server-*.zip
```

## Test

```bash
npm run typecheck
npm test               # server unit tests (rooms, auth, host controls, queue, chat)
NEXT_PUBLIC_SIGNAL_URL=http://localhost:8787 npm run build && npx playwright test --project hosted
npm run build:static && npx playwright test --project standalone
xvfb-run -a npx playwright test --project desktop   # the real Electron app (Linux CI)
```

What has and hasn't been tested is listed in [docs/ROADMAP.md](docs/ROADMAP.md#test-matrix).

## Hosting the web version

You don't need any of this to use the Windows app. It's for running a public website version.

1. **Frontend → Vercel.** Import the repo, set the root directory to `apps/web`, and set `NEXT_PUBLIC_SIGNAL_URL=https://signal.yourdomain`.
2. **Signalling and TURN → any small VPS.** Run `deploy/docker-compose.yml` behind Caddy or nginx for TLS. Set `ALLOWED_ORIGINS` to your Vercel URL.

**Completely free option:** Vercel for the website, Render's free plan for the room server (`render.yaml` included) and Cloudflare's free TURN relay. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) has both setups step by step.

## Privacy and security

- Media is encrypted in transit (DTLS-SRTP) and flows peer-to-peer. When it's relayed through TURN, the relay can't decrypt it, but **AfterHours does not claim end-to-end encryption**, because that hasn't been independently verified for every path. See [SECURITY.md](SECURITY.md).
- The server keeps chat and room state in memory. Persistent rooms store settings only (and a scrypt password hash), never media or messages.
- Nothing is recorded. Recording isn't implemented.
- Your settings, name and room history live on your device. *Settings → Privacy* exports, imports or deletes them. There is no telemetry.
- Release builds contain no keys, passwords or private server addresses. With no server configured, the app uses its own.

## Platform notes

- **Desktop Chrome/Edge:** full feature set.
- **Firefox:** everything except tab/system audio in screen share.
- **Safari (macOS):** voice, video, watching, chat. Screen sharing works, but without system audio, and "Stream a file" is unavailable.
- **iPhone/iPad:** add it to the Home Screen from Safari. iOS browsers can't share a screen. Watching other people's shares works. A native ReplayKit app needs Apple signing; see [docs/IOS.md](docs/IOS.md).
- **Windows app:** everything in Chrome/Edge plus the room server, LAN discovery, internet invites, the shared browser, a window/screen picker with computer sound, tray, notifications and `afterhours://` links.

## Bandwidth

Mesh calls send a separate copy of your stream to each friend. A 1080p30 screen share to three friends needs about 13.5 Mbps of upload. See [docs/BANDWIDTH.md](docs/BANDWIDTH.md) for tables and when to add an SFU.

## License

MIT
