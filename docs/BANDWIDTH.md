# Bandwidth and cost estimates

These figures are the upper targets AfterHours asks the encoder for. Real usage is often lower, because WebRTC adapts to the network and to how much is moving on screen.

## Per stream

| Stream | Target |
|---|---|
| Voice (natural) | 48 kbps |
| Voice (music / studio) | 128 / 192 kbps |
| Camera 720p | up to 1.5 Mbps |
| Screen 720p30 / 1080p30 | 2.5 / 4.5 Mbps |
| Screen 1080p60 | 8 Mbps |
| Screen 1440p60 / 4K60 | 14 / 25 Mbps |
| YouTube / local "watch in sync" | **0**: each person streams from YouTube or plays their own file |

Presentation mode uses about 60% of these figures and Low-bandwidth mode about 50%.

## Upload needed by the person sharing (mesh)

The upload needed is the per-viewer bitrate multiplied by the number of viewers.

| Screen share | 1 viewer | 3 viewers | 5 viewers | 7 viewers |
|---|---|---|---|---|
| 720p30 | 2.5 | 7.5 | 12.5 | 17.5 Mbps |
| 1080p30 | 4.5 | 13.5 | 22.5 | 31.5 Mbps |
| 1080p60 | 8 | 24 | 40 | 56 Mbps |
| 4K60 | 25 | 75 | 125 | 175 Mbps |

Each viewer only downloads one copy. If the sharer's upload can't keep up, quality drops for everyone. Rule of thumb: in a mesh, keep `bitrate × viewers` below about 70% of the sharer's upload speed. Beyond that, add an SFU: the sharer then uploads one copy and the server fans it out.

Cameras: with N people all on camera, each person uploads (N−1) × 1.5 Mbps and downloads the same. Six people on camera means 7.5 Mbps each way per person.

## When traffic goes through your server (TURN)

Most home connections connect directly, and then the cost is zero. Strict NATs (some mobile carriers, corporate or university networks) fall back to TURN, and the relay then carries the full stream.

Example: a 1080p30 share to 3 friends for a 2-hour film, fully relayed:
4.5 Mbps × 3 × 7,200 s ÷ 8 ≈ **12 GB**.

| Provider | Included traffic | Typical monthly cost |
|---|---|---|
| Hetzner CX22 / similar VPS | 20 TB | €4–5 |
| Oracle Cloud free tier | 10 TB | €0 |
| Fly.io | Paid egress | Can add up for heavy relay use |

**Unlimited HD/4K relaying is not free.** With a 20 TB VPS, a friend group would have to relay about 1,600 such film nights a month to hit the cap, so in practice this is fine.

## Modes

| Mode | Needs internet? | What works |
|---|---|---|
| Same network (LAN) | Only to load the page and to signal | Media flows directly over the LAN, even 4K |
| Private internet room | Yes | Everything |
| Fully offline | No | Not supported: signalling needs the server. A LAN-only server (run `apps/server` on one PC) works without internet access if the web app is also served locally |
| External services | YouTube (playback), Google STUN (public, optional), your TURN | Local films and screen sharing need none of these |
