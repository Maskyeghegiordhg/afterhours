# Audit before the standalone upgrade (0.1.x → 0.2.0)

## What already works (kept as-is)
- Rooms: passwords, waiting room, lock, kick, host transfer, 30 s resume, persistent rooms (unit-tested).
- P2P mesh calls with perfect negotiation, ICE buffering, watchdog; voice priority; RTP-based levels.
- Screen share presets/modes, YouTube sync with drift correction, local-file sync/stream, chat, reactions.
- Layouts incl. Zoom view; PWA; CSP/HSTS; Playwright multi-browser tests.

## Hard dependencies on one person's infrastructure
| Where | Problem | Fix in 0.2.0 |
|---|---|---|
| `apps/web/src/lib/config.ts` | Server URL baked in at build time (`NEXT_PUBLIC_SIGNAL_URL`, default `localhost:8787`) | Resolved at runtime: custom server (user setting) → server that served the page (`/ah-config.js`) → build default → same origin |
| Web app hosting | Needed Vercel + a separate Render server | The room server now also serves the web app, so one process (desktop app or self-hosted server) is a complete AfterHours |
| `ALLOWED_ORIGINS` | Every deployment had to list its web origin | Same-origin requests are always allowed |
| Release links | Download page pointed to a build-time repo variable | Unchanged, but optional; the app never needs it to work |

## Missing for a downloadable product
- No desktop app, no embedded server, no installer, no deep links, no tray, no update checks.
- No local-network mode or discovery; LAN browsers can't use camera/mic over plain `http://` (not a secure context).
- No short room codes or QR invites; invite links could point at `localhost` and look valid while being unreachable for friends.
- No first-launch setup, no settings export/import/delete, no connection diagnostics tool.

## Networking limitations (by design, documented)
- Full mesh: fine for 2–5 people; no SFU yet.
- Without TURN, strict NAT/CGNAT pairs can't connect; the app must say so instead of spinning.
- An embedded host on a home connection is unreachable from the internet unless tunnelled or port-forwarded.

## Security notes
- Self-signed HTTPS for LAN must be pinned (fingerprint in the invite) rather than blindly trusted.
- The shared browser must run in its own session, never with Node access, and remote control must be opt-in by the host.
- No credentials are embedded in builds; TURN/YouTube keys stay server-side config.

## Platform restrictions
- iOS browsers: no screen share, no `captureStream`; native app needs Apple signing (see IOS.md).
- Windows: unsigned installers trigger SmartScreen; system-audio capture works via Chromium loopback.
- DRM streaming sites render black when captured; AfterHours does not circumvent DRM.
