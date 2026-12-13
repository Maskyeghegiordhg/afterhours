# Development checklist

This is the living checklist the spec asks for. A box is ticked only when the feature works end-to-end and is exercised by a test or was verified in a real browser. Having an interface for it isn't enough.

Legend: `[x]` done and verified · `[~]` partially done (see note) · `[ ]` not started

## Phase 1: Foundation
- [x] Monorepo: `apps/web` (Next.js 15), `apps/server` (Node + ws), `packages/protocol` (shared zod-validated wire types)
- [x] Design system: colour tokens, three glass material weights plus a solid fallback, Geist type scale, custom 1.6-stroke icon set
- [x] Room creation API with CSPRNG IDs and host keys; room preview endpoint
- [x] Lightweight identity: display name and device-local host key, no registration (guest-first)
- [ ] Optional accounts (Supabase auth) for cross-device "my rooms" and friends lists
- [x] Vercel-ready frontend; Dockerised signalling server; CI workflow

## Phase 2: Communication
- [x] WebSocket signalling with reconnection (backoff + jitter) and clock sync
- [x] Session resume: same seat, host status kept, password/waiting room skipped within 30s *(unit-tested)*
- [x] Full-mesh WebRTC with perfect negotiation, serialised signalling, ICE-candidate buffering, ICE-restart and full-rebuild watchdog
- [x] Voice: Opus, EC/NS/AGC profiles, push-to-talk, mute, deafen, per-person volume, output device, speaking detection, level meters
- [x] Camera: on/off releases the device, device switching, front/rear on mobile, mirror preview, adaptive bitrate (browser BWE)
- [x] Screen share: presets 480p30 to 4K60, four optimisation profiles, live quality change, tab/system audio (Chromium), codec preference by hardware efficiency, live stats *(e2e-tested with a canvas source)*
- [x] Network diagnostics: RTT, loss, up/down kbps, resolution/fps/codec, relay vs direct
- [x] TURN support with ephemeral HMAC credentials (coturn `use-auth-secret`)
- [ ] Background blur / virtual backgrounds (planned: MediaPipe selfie segmentation, opt-in, off on low-end devices)
- [ ] SFU mode (LiveKit, self-hosted) for rooms above ~5 people or 1440p+/4K shares. The mesh is the right default for 2–5 friends
- [ ] Multiple simultaneous screen shares: transport and UI both support it (each share is a tile, pin to stage), but it's only tested with one

## Phase 3: Entertainment
- [x] Authoritative playback state (source, position, playing, rate, server timestamp, autoplay) with permissions
- [x] Drift correction (seek when drift > 0.6s while playing), late joiners land at the current position *(e2e: within 0.4s)*
- [x] YouTube IFrame API player, custom synced controls, non-embeddable fallback, oEmbed titles
- [x] Shared queue: add, remove, drag-reorder, vote (highest vote plays next), skip, autoplay
- [x] YouTube search and playlist import (needs `YOUTUBE_API_KEY`)
- [ ] YouTube account features (your playlists) via Google OAuth: needs a Google Cloud OAuth client and verification
- [x] Local file "watch in sync": SHA-256 head/tail fingerprint, nothing uploaded *(e2e-tested)*
- [x] Local file "stream from my device" via `captureStream()` (Chrome, Edge, Firefox)
- [x] Subtitles (.srt converted to .vtt)
- [ ] Temporary uploads with expiry (needs object storage such as Cloudflare R2; deliberately off by default)
- [ ] Frame-preview thumbnails on the timeline, audio-track selection (browser support is very limited)

## Phase 4: Interface and motion
- [x] Landing with a skippable once-per-session intro, dashboard of recent/favourite rooms, server status
- [x] Pre-join lobby: camera preview, mic meter, device selection, password, nothing activates without a click
- [x] Room layouts: Cinema, Lounge, Gaming, Face-to-face, Minimal
- [x] Shared-layout animations for tiles joining and leaving, stage resize, panel slide, tab indicator, spring microinteractions
- [x] Ambient light from local video frames or the YouTube thumbnail (CORS-permitted sources only)
- [x] Floating emoji reactions placed away from the centre of the picture
- [x] Theatre mode, fullscreen, mobile bottom-sheet panels, safe areas, reduced-motion and reduced-effects support
- [x] Error and recovery screens: invalid invite, full, locked, rejected, kicked, left/rejoin, network, permission, unsupported
- [~] Settings: Audio, Video, Appearance, Network, Shortcuts and About are done; Notifications, Storage and Account come with accounts and the desktop app

## Phase 5: Additional features
- [x] Chat: replies, edit, delete, reactions, pins, mentions, search, typing, unread, persistent or ephemeral history per room
- [ ] Image and file attachments in chat (needs storage; planned to go peer-to-peer over a DataChannel)
- [ ] Disappearing messages
- [ ] Shared music, whiteboard, games, polls, timers, themes, celebrations: modular add-ons, not started

## Phase 6: Platform packaging
- [x] Installable PWA (manifest, icons, service worker caching only the app shell)
- [x] Capability detection drives the UI (no fake buttons on iOS or Firefox)
- [ ] Windows app (Tauri 2): tray, native notifications, auto-update, installer, release workflow. See "Windows plan" below
- [ ] Native iOS (ReplayKit broadcast extension). See [IOS.md](IOS.md)

## Phase 7: Optimisation and security
- [x] Server-side authorisation of every action; zod validation; per-connection and per-IP rate limits; origin checks; 64 KB message cap
- [x] scrypt password hashes, timing-safe comparisons, HMAC session tokens, TURN credentials scoped to admitted participants
- [x] CSP, HSTS, Permissions-Policy, no-referrer; chat rendered as text (no HTML injection)
- [x] Devices released on leave, kick, camera-off and page hide (verified in e2e)
- [x] Code-split room bundle; `memo`'d tiles; animations use transforms; effects off on low-memory devices
- [ ] Profiling on a 4 GB RAM laptop and long-duration (3h+) soak test: needs real hardware

## Phase 8: Release
- [x] README, architecture, deployment, bandwidth, iOS, security, contributing, changelog, env examples
- [ ] Tagged GitHub release with Windows installers (depends on Phase 6)

## Windows plan (Tauri 2)
Tauri is preferred to Electron: it produces ~10 MB installers instead of ~150 MB and uses less RAM, which matters on 4 GB machines. It uses WebView2 (Chromium) on Windows, so `getDisplayMedia`, system audio and the WebRTC stack behave like Edge. Plan:
1. `apps/desktop` Tauri shell loading the deployed web app (or the static export), with a strict allowlist.
2. Tray icon with mute/deafen/leave, native notifications for "X wants to join" and mentions, global push-to-talk hotkey via `tauri-plugin-global-shortcut`.
3. `tauri-plugin-updater` with a signing key stored in GitHub Actions secrets; NSIS installer.
4. `release.yml` workflow on tag → build → attach `.exe` and `.msi` to the GitHub Release.

Code-signing the installer needs a certificate (roughly €70–300 a year). Without one, Windows SmartScreen will show a warning the first time it runs.
