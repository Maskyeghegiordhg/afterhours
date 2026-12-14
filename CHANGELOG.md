# Changelog

## 0.2.0 (2026-12-14)

Standalone and self-hostable: AfterHours no longer depends on anyone's hosted servers.

- Windows app (x64 and ARM64; installer and portable) with a built-in room server, tray, notifications, `afterhours://` links, close-to-tray and update checks
- Three ways to connect: same Wi-Fi (LAN HTTPS with certificate pinning, automatic discovery), over the internet with no server (temporary Cloudflare tunnel), or your own server
- Shared browser: open any website for everyone, with sound, and optionally let friends click, scroll and type in it
- Invites as link, app link, short room code and QR code; only links that can reach the host are shown
- Server package and Docker image that run the website and the rooms in one process
- First-run setup (name, avatar, colours, theme, device check, connection)
- Connection centre with a network check and per-friend stats; privacy settings to export, import and delete your data
- The server address is chosen at runtime, so the same build works with any server
- Screen/window picker with computer sound in the Windows app
- Friends see "The host closed AfterHours" when the host quits
- Release workflow: tests, Windows build and smoke test, checksums, draft release


## 0.1.0 (2026-12-13)

First working version.

- Private rooms: invite links, passwords, waiting room, lock, kick, host transfer, session resume, persistent rooms
- Peer-to-peer voice, video and screen sharing (480p to 4K targets, four optimisation profiles, hardware-aware codec choice)
- Synced YouTube with queue, voting, autoplay and drift correction; local films in sync or streamed
- Chat with replies, edits, reactions, pins, mentions and search
- Five room layouts, ambient light, reactions, audio ducking, keyboard shortcuts, PWA
- Server unit tests and multi-browser Playwright tests
