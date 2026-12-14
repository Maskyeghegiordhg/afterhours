# Security policy

## Reporting

Please report vulnerabilities privately through GitHub's **Security → Report a vulnerability**, not in public issues. You can expect an acknowledgement within a week.

## What AfterHours protects, and what it doesn't

**Encryption.** All WebRTC media is encrypted in transit with DTLS-SRTP, and signalling uses TLS (wss://). When media is relayed through TURN, the relay forwards encrypted packets it can't read. Even so, AfterHours **does not claim end-to-end encryption**: the signalling server could in principle substitute keys (a man-in-the-middle on the DTLS fingerprints), and nothing verifies fingerprints out of band. Insertable-streams E2EE (SFrame) is a possible future addition; it isn't implemented.

**Room privacy.** Rooms can only be reached with the invite link (128-bit random ID). Passwords are stored as scrypt hashes. Host keys never leave the creator's device except to prove host status over TLS.

**What the server sees:** display names, chat messages, room settings, what's playing, and IP addresses (needed for connections). It keeps these in memory only. Persistent rooms store settings and a password hash on disk, never chat or media. Logs contain no message content.

**Recording:** not implemented. Any future recording feature must show every participant a visible indicator and ask for consent.

## Hardening already in place

- Every action is authorised on the server; all input is validated with zod; WebSocket messages are capped at 64 KB.
- Rate limits per connection, per IP and on room creation.
- Origin allowlist for HTTP and WebSocket.
- TURN credentials are ephemeral (HMAC) and only issued to admitted participants.
- Strict Content-Security-Policy, HSTS, `frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin` (YouTube embeds need the origin), and a Permissions-Policy that limits camera and microphone to this site.
- Dependency updates by Dependabot; `npm audit` in CI.

## The Windows app and self-hosting (0.2)

**Embedded server.** The app runs its room server on `127.0.0.1` by default. It listens on your network (HTTPS on port 41731) so friends on the same Wi-Fi can join. Room IDs, passwords, waiting rooms and rate limits work exactly as on a public server. Its secret is generated on first run and stays in your user profile. Release builds contain **no keys, passwords or private server addresses**.

**LAN certificates.** The LAN server uses a self-signed certificate made on your PC. Invites and LAN announcements carry its SHA-256 fingerprint. The AfterHours app accepts that certificate only for that address and only if the fingerprint matches, so it can't be swapped silently. Browsers show their own warning, because they can't do that check.

**LAN discovery** broadcasts only your computer's chosen name, its LAN addresses and the certificate fingerprint. It never broadcasts rooms, names of people or codes. You can turn it off under *Settings → Connection → Visible on local network*. Joining still needs the room's code or link.

**Internet invites** use a Cloudflare quick tunnel, which you turn on per room. Cloudflare terminates TLS for the tunnel, so it can see signalling (names, chat, room actions) as it passes, the same way any hosting provider could. Voice and video still go peer-to-peer or over TURN, encrypted with DTLS-SRTP. The tunnel address is random and ends when you turn it off or quit. The `cloudflared` tool is downloaded from Cloudflare's official GitHub releases, or bundled in release builds.

**Shared browser.** It runs in its own sandboxed Chromium session (`persist:afterhours-shared-browser`), separate from the app. Camera, microphone, notifications, location and downloads are refused, and pop-ups stay inside it. If you turn on *Let friends control*, friends can send clicks, scrolls and typing **only into that browser window**, and only while you're sharing it. The server relays control only from people in the room, and only to a host who has it switched on. Treat it like handing someone your mouse inside that window: anyone controlling it can use any site you're signed into there. AfterHours does not bypass DRM. Protected video shows black.

**Your data.** Settings, name, avatar and room history are stored on your device only. *Settings → Privacy* can export, import and delete them; host keys are left out of exports. There is no telemetry or analytics.

**Updates.** The app checks GitHub Releases for a newer version and tells you. It never downloads or installs anything by itself.
