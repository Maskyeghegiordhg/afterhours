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
- [x] Film library: folders or single files read in place, posters from the film, series grouping, search, resume *(e2e-tested, also in the desktop app across a restart)*
- [x] Film player with frame previews on the timeline, automatic subtitles, volume boost, night mode *(e2e-tested)*
- [x] 3D cinema for the library player and for shares and local films in rooms *(e2e: picture reaches the hall; YouTube can't be drawn in 3D)*
- [ ] Dolby (AC-3/E-AC-3) and DTS sound, and HEVC without a supporting graphics card: Chromium can't decode them, so the player says so
- [ ] Audio-track selection (browser support is very limited)

## Phase 4: Interface and motion
- [x] Landing with a skippable once-per-session intro, dashboard of recent/favourite rooms, server status
- [x] Pre-join lobby: camera preview, mic meter, device selection, password, nothing activates without a click
- [x] Room layouts: Cinema, Lounge, Gaming, Face-to-face, Minimal
- [x] Shared-layout animations for tiles joining and leaving, stage resize, panel slide, tab indicator, spring microinteractions
- [x] Ambient light from local video frames or the YouTube thumbnail (CORS-permitted sources only)
- [x] Floating emoji reactions placed away from the centre of the picture
- [x] Theatre mode, fullscreen, mobile bottom-sheet panels, safe areas, reduced-motion and reduced-effects support
- [x] Error and recovery screens: invalid invite, full, locked, rejected, kicked, left/rejoin, network, permission, unsupported
- [x] Settings: Audio, Video, Appearance (themes), Connection (diagnostics, custom server, LAN visibility), Privacy (export/import/delete), Shortcuts, About
- [x] First-run setup: welcome, name/avatar/accent/theme, device check, connection choice, ready *(e2e-tested)*

## Phase 5: Additional features
- [x] Chat: replies, edit, delete, reactions, pins, mentions, search, typing, unread, persistent or ephemeral history per room
- [ ] Image and file attachments in chat (needs storage; planned to go peer-to-peer over a DataChannel)
- [ ] Disappearing messages
- [ ] Shared music, whiteboard, games, polls, timers, themes, celebrations: modular add-ons, not started

## Phase 6: Platform packaging and independence
- [x] Installable PWA (manifest, icons, service worker caching only the app shell)
- [x] Capability detection drives the UI (no fake buttons on iOS or Firefox)
- [x] No hardcoded infrastructure: the server address is resolved at runtime (link → saved choice → serving app → build default → same origin). See [AUDIT.md](AUDIT.md)
- [x] Server as a library: one process serves the web app, rooms, codes, `/j/CODE` short links and LAN HTTPS
- [x] Windows app (Electron 33): embedded room server, single instance, `afterhours://` links, tray, native notifications, close-to-tray, update check, screen/window picker with computer sound
- [x] LAN discovery (UDP broadcast of name + address + certificate fingerprint only) and certificate pinning
- [x] Internet invites without a server (Cloudflare quick tunnel, opt-in, per session)
- [x] Shared browser with optional friend control *(desktop e2e: friend sees the real page and can click it)*
- [x] Universal invites: link, app link, short code, QR, LAN link; dead links never shown
- [x] Packaging: NSIS installer (x64 + ARM64), portable zips, server zip, Docker image, `release.yml` producing a **draft** release with checksums after all tests pass
- [ ] Code-signed Windows builds (needs a certificate; see [WINDOWS.md](WINDOWS.md))
- [ ] Native iOS (ReplayKit broadcast extension). See [IOS.md](IOS.md)

## Phase 7: Optimisation and security
- [x] Server-side authorisation of every action; zod validation; per-connection and per-IP rate limits; origin checks; 64 KB message cap
- [x] scrypt password hashes, timing-safe comparisons, HMAC session tokens, TURN credentials scoped to admitted participants
- [x] CSP, HSTS, Permissions-Policy, strict referrer policy; chat rendered as text (no HTML injection)
- [x] Devices released on leave, kick, camera-off and page hide (verified in e2e)
- [x] Code-split room bundle; `memo`'d tiles; animations use transforms; effects off on low-memory devices
- [ ] Profiling on a 4 GB RAM laptop and long-duration (3h+) soak test: needs real hardware

## Phase 8: Release
- [x] README, architecture, deployment, bandwidth, iOS, Windows, security, changelog, env examples
- [~] Tagged GitHub release: the workflow is ready; publishing is the maintainer's decision (releases are created as drafts)

## Test matrix

Status as of 0.3.0. **Passed** means run and passing here. **Untested** means not run yet. **Blocked** means it can't be run in the build environment and needs real hardware or network.

| Area | What | Status |
|---|---|---|
| Server | Unit tests: rooms, auth, host controls, queue, chat, resume (7) | Passed |
| Server | Integration: static serving, `/r/` rewrite, headers, config, same-origin create, foreign origin refused, codes, LAN certificate, host-closed notice | Passed |
| Server package | Unzips and runs with `start.sh`; serves app, `/health`, rooms | Passed (Linux) |
| Server package | `start.cmd` on Windows, Docker image | Untested |
| Web, hosted | Two/three-browser room, invalid invite, password, screen share, mobile waiting room, landing, setup, zoom view (8) | Passed (Chromium) |
| Film library | Folder, posters, unsupported file, search, playback, subtitles, frame preview, boost, resume; party from the library with 3D cinema | Passed (Chromium) |
| Film library | The operating system's real folder dialog (tests answer it with a folder of their own); Firefox and Safari | Untested |
| Web, standalone | One process; join by code; `/j/CODE`; missing-room notice | Passed |
| Desktop app | Setup skip, room, invite card (LAN + app link + fingerprint), friend joins over LAN HTTPS with two-way video, shared browser seen by friend, friend's click reaches the page, host quit ends room for friend | Passed (Electron on Linux, 3 runs in a row) |
| Desktop app | Shared browser sends the real page picture (pixel check) | Passed |
| Windows builds | Portable zips x64 and ARM64 build | Passed (built on Linux) |
| Windows builds | NSIS installer build + packaged-app start-up smoke test | Runs in `release.yml` on `windows-latest`; not yet run |
| Windows builds | Install, SmartScreen, tray, notifications, `afterhours://` registration, uninstall on a real PC | Blocked: needs a Windows PC |
| Windows | Computer-sound capture (WASAPI loopback) | Blocked: needs a Windows PC |
| Internet invites | Cloudflare quick tunnel end to end | Blocked: build environment can't reach Cloudflare |
| LAN | Two physical machines on one Wi-Fi; UDP discovery across devices | Blocked: needs two machines |
| TURN | Relay through Cloudflare TURN / coturn | Blocked: needs strict-NAT networks |
| iOS | Safari and Home Screen app on a real iPhone | Blocked: needs an iPhone |
| Firefox, Safari | Full room flow | Untested (Chromium only in CI) |
| Performance | 3h soak, 4 GB RAM laptop | Blocked: needs hardware |

No test fails consistently. **Known flake:** in headless test containers, one of two browsers sometimes gathers no network (ICE) candidates, so the call never connects within the test's time limit. This happens in roughly a third of full multi-browser runs on a busy 2-core machine. It shows up as either side of the connection and in any project, and appears with both old and new connection code. It hasn't been seen on real devices, but that isn't proven. CI retries a failed browser test once and labels it *flaky*. Each failing test prints the connection log to make investigation possible.

## Windows code signing
Code-signing the installer needs a certificate (roughly €70–300 a year). Without one, Windows SmartScreen will show a warning the first time it runs.
