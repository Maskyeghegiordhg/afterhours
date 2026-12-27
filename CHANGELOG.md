# Changelog

## 0.3.0 (2026-12-27)

Your own cinema: AfterHours is now a film library and player as well as a place to watch together.

- My films: choose a folder (or drop files) and get a poster library made from the films themselves, with search, series shelves and "Keep watching". Films play from where they are; nothing is copied or uploaded, and it works offline
- Film player: resume, frame previews on the timeline, subtitles found automatically with size and delay controls, speed, volume up to 200%, night mode, picture in picture, light around the picture and full keyboard control
- 3D cinema: watch from a seat in a hall lit by the film itself, alone or in a room, where friends sit in front of you
- Watch with friends straight from the library: stream the film at its own resolution (up to 4K), or have everyone play their own copy
- New home page set inside the cinema (a plain backdrop on computers without a graphics card)
- Fixed: "Stream a file" was limited to 1080p at 30 fps
- Fixed: stopping a streamed file left its sound playing on the host's device
- Fixed: the host of a streamed file saw it in a small tile without its play and seek controls
- Fixed: a streamed film's sound made its owner look as if they were talking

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
