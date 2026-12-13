# Architecture

## Systems and where they live

| System | Where | Notes |
|---|---|---|
| Frontend interface | `apps/web` on Vercel | Next.js App Router, static plus one dynamic route. No server state |
| Authentication | Signalling server | Guest identity: name plus host key on the creator's device. Session tokens are HMAC-signed |
| Room management | `apps/server/src/room.ts` | In memory; persistent rooms' settings saved to `DATA_FILE` |
| Real-time signalling | `apps/server/src/index.ts` | One WebSocket per participant, JSON messages validated by `packages/protocol` |
| Media transport | Browsers (WebRTC mesh) | Peer-to-peer DTLS-SRTP; coturn relay when needed |
| Media synchronisation | Server (authoritative) and client (`Player.tsx`) | See below |
| Chat | Server memory | Optional history for late joiners per room (`keepChat`) |
| Local storage | Browser `localStorage` | Preferences, recent rooms, host keys. Never sent anywhere |
| Persistent storage | Optional JSON file | Room settings and password hash only |

Vercel functions are deliberately not used for signalling: they can't hold WebSockets open. The signalling server is a single ~280 KB Node bundle that runs on any VPS, Fly.io or Railway.

## Message flow when someone joins

1. `GET /rooms/:id` returns a preview (name, password needed, waiting room, count) for the lobby.
2. WebSocket `join {roomId, name, password?, hostKey?, resumeToken?}`.
3. The server checks, in order: resume token, then host key, then lock, then password (scrypt), then capacity, then waiting room.
4. The client receives `joined` with the peer list, chat, playback and queue, plus a fresh resume token.
5. `GET /ice?token=…` fetches STUN/TURN. TURN credentials are minted per participant and expire after 6h.
6. For every other participant a `Link` (RTCPeerConnection) is created. Perfect negotiation decides who yields on collisions: the peer with the larger ID is polite.

## Robustness in the mesh

Things learned from the multi-browser tests:
- **Signals are applied strictly in order** per peer (a promise chain), so an ICE candidate can never race the description it belongs to.
- **Offers only come from a stable state.** Otherwise an implicit `setLocalDescription()` produces an answer and that negotiation is silently lost.
- **Candidates for an ignored offer are buffered**, because the polite peer reuses that ICE session after rolling back.
- **Watchdog:** if ICE hasn't started 4s after negotiation, restart ICE. If it's still stuck, the impolite side rebuilds both ends of the connection.
- **Session IDs** in every signal: when a peer reloads, the other side discards the stale connection instead of talking to a ghost.

## Playback sync

The server holds `{source, playing, position, rate, updatedAt}`, where `updatedAt` is server time. Clients estimate the server clock offset NTP-style, using the lowest-RTT sample from pings. The expected position is then `position + (serverNow − updatedAt) × rate` while playing.

Every 500 ms the client compares its player to that position. Drift under 0.6s is ignored, which avoids stutter from constant tiny seeks. Anything larger triggers one seek. Discrete actions (play/pause/seek) apply immediately. "Ended" is reported by every client, but the server accepts it only once per item.

In tests, two players stay within 0.8s while playing and 0.35s after a pause. Late joiners land within 0.4s.

## Why a mesh, and when to add an SFU

With 2–5 people, peer-to-peer has the lowest latency, costs nothing to run and needs no media server. The cost is upload bandwidth: every viewer receives a separate encode from the sender. For bigger rooms or 1440p/4K shares to several people, add a self-hosted LiveKit SFU. The `Mesh` class is the only module that would change; the session and UI talk to it through `setLocal`/`onTrack`.

## Security model

- Room IDs carry 128 bits of entropy and aren't enumerable. There's no listing endpoint.
- Every state change is authorised on the server: host-only actions, playback permission, author-only chat edits.
- The ICE endpoint requires a valid session token for an admitted member, so TURN can't be used as an open relay.
- Inputs are validated with zod; messages are capped at 64 KB; rate limits apply per connection and per IP.
- The web app sends a strict CSP; chat is rendered as text with links that carry `rel=noopener noreferrer`.
