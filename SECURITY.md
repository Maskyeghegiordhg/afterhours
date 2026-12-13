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
