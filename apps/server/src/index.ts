import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { ClientMsg, CreateRoomBody, type ServerMsg } from "@afterhours/protocol";
import { Room, type Conn, type StoredRoom } from "./room.ts";
import { KeyedRateLimiter, RateLimiter, secureId, turnCredentials, verifyToken } from "./security.ts";

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

const env = process.env;
const PORT = Number(env.PORT ?? 8787);
const SECRET = env.AH_SECRET || (() => {
  const s = secureId(32);
  console.warn("[afterhours] AH_SECRET not set: using a random secret. Sessions will not survive a restart.");
  return s;
})();
const ORIGINS = (env.ALLOWED_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_ROOM_SIZE = Number(env.MAX_ROOM_SIZE ?? 8);
const DATA_FILE = env.DATA_FILE ?? "";
const STUN_URLS = (env.STUN_URLS ?? "stun:stun.l.google.com:19302,stun:stun.cloudflare.com:3478").split(",").map((s) => s.trim()).filter(Boolean);
const TURN_URLS = (env.TURN_URLS ?? "").split(",").filter(Boolean);
const TURN_SECRET = env.TURN_SECRET ?? "";
const YT_KEY = env.YOUTUBE_API_KEY ?? "";
// Cloudflare Realtime TURN (free tier: 1,000 GB/month). Alternative to running coturn.
const CF_TURN_KEY_ID = env.CF_TURN_KEY_ID ?? "";
const CF_TURN_KEY_TOKEN = env.CF_TURN_KEY_TOKEN ?? "";
const TEMP_ROOM_IDLE_MS = 15 * 60_000;
const PERSISTENT_ROOM_IDLE_MS = 30 * 24 * 60 * 60_000;

/* ------------------------------------------------------------------ */
/* Room registry                                                       */
/* ------------------------------------------------------------------ */

const rooms = new Map<string, Room>();

function loadRooms() {
  if (!DATA_FILE) return;
  try {
    const stored = JSON.parse(readFileSync(DATA_FILE, "utf8")) as StoredRoom[];
    for (const s of stored) rooms.set(s.id, new Room(SECRET, s, MAX_ROOM_SIZE));
    console.log(`[afterhours] restored ${stored.length} persistent room(s)`);
  } catch {
    /* first run */
  }
}

function saveRooms() {
  if (!DATA_FILE) return;
  const persistent = [...rooms.values()].filter((r) => r.settings.persistent).map((r) => r.toStored());
  mkdirSync(dirname(DATA_FILE), { recursive: true });
  writeFileSync(DATA_FILE, JSON.stringify(persistent));
}

setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (!room.isEmpty()) continue;
    const limit = room.settings.persistent ? PERSISTENT_ROOM_IDLE_MS : TEMP_ROOM_IDLE_MS;
    if (now - room.lastActive > limit) {
      room.closeAll();
      rooms.delete(id);
    }
  }
  saveRooms();
}, 60_000).unref();

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

const httpLimiter = new KeyedRateLimiter(30, 0.5);
const createLimiter = new KeyedRateLimiter(10, 10 / 3600);
const ytCache = new Map<string, { title: string; at: number }>();

function clientIp(req: IncomingMessage) {
  const fwd = env.TRUST_PROXY ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() : "";
  return fwd || req.socket.remoteAddress || "unknown";
}

function cors(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit = 8_192): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("too large");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}

async function handleHttp(req: IncomingMessage, res: ServerResponse) {
  cors(req, res);
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  const url = new URL(req.url ?? "/", "http://x");
  const ip = clientIp(req);
  if (!httpLimiter.take(ip)) return json(res, 429, { error: "rate_limited" });

  if (url.pathname === "/health") return json(res, 200, { ok: true, rooms: rooms.size, ytSearch: !!YT_KEY, turn: (TURN_URLS.length > 0 && !!TURN_SECRET) || (!!CF_TURN_KEY_ID && !!CF_TURN_KEY_TOKEN) });

  if (url.pathname === "/rooms" && req.method === "POST") {
    if (!createLimiter.take(ip)) return json(res, 429, { error: "rate_limited" });
    let body;
    try {
      body = CreateRoomBody.parse(await readBody(req));
    } catch {
      return json(res, 400, { error: "invalid" });
    }
    const room = new Room(SECRET, { ...body, password: body.password || undefined }, MAX_ROOM_SIZE);
    rooms.set(room.id, room);
    if (room.settings.persistent) saveRooms();
    return json(res, 201, { roomId: room.id, hostKey: room.hostKey });
  }

  const m = url.pathname.match(/^\/rooms\/([\w-]{8,64})$/);
  if (m && req.method === "GET") {
    const room = rooms.get(m[1]!);
    return room ? json(res, 200, room.preview()) : json(res, 404, { error: "not_found" });
  }

  // ICE servers: only for admitted participants (proved with their resume token).
  if (url.pathname === "/ice") {
    const tok = verifyToken<{ room: string; peer: string }>(SECRET, url.searchParams.get("token") ?? "");
    if (!tok || !rooms.get(tok.room)?.members.has(tok.peer)) return json(res, 403, { error: "forbidden" });
    const iceServers: RTCIceServerLike[] = STUN_URLS.length ? [{ urls: STUN_URLS }] : [];
    if (TURN_URLS.length && TURN_SECRET) iceServers.push({ urls: TURN_URLS, ...turnCredentials(TURN_SECRET, tok.peer, 6 * 3600) });
    else if (CF_TURN_KEY_ID && CF_TURN_KEY_TOKEN) {
      const cf = await cloudflareIce();
      if (cf) iceServers.push(...cf);
    }
    return json(res, 200, { iceServers });
  }

  // YouTube helpers. Titles via oEmbed (no key); playlists + search need YOUTUBE_API_KEY.
  if (url.pathname === "/yt/title") {
    const id = url.searchParams.get("id") ?? "";
    if (!/^[\w-]{11}$/.test(id)) return json(res, 400, { error: "invalid" });
    const cached = ytCache.get(id);
    if (cached) return json(res, 200, { title: cached.title });
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
      if (!r.ok) return json(res, 404, { error: "not_embeddable" });
      const { title } = (await r.json()) as { title: string };
      ytCache.set(id, { title, at: Date.now() });
      if (ytCache.size > 2000) ytCache.clear();
      return json(res, 200, { title });
    } catch {
      return json(res, 502, { error: "upstream" });
    }
  }

  if (url.pathname === "/yt/playlist" || url.pathname === "/yt/search") {
    if (!YT_KEY) return json(res, 501, { error: "not_configured" });
    try {
      if (url.pathname === "/yt/playlist") {
        const list = url.searchParams.get("list") ?? "";
        if (!/^[\w-]{10,64}$/.test(list)) return json(res, 400, { error: "invalid" });
        const r = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${list}&key=${YT_KEY}`);
        const data = (await r.json()) as any;
        const items = (data.items ?? [])
          .map((i: any) => ({ videoId: i.snippet?.resourceId?.videoId, title: i.snippet?.title }))
          .filter((i: any) => i.videoId);
        return json(res, 200, { items });
      }
      const q = (url.searchParams.get("q") ?? "").slice(0, 100);
      if (!q) return json(res, 400, { error: "invalid" });
      const r = await fetch(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=12&q=${encodeURIComponent(q)}&key=${YT_KEY}`,
      );
      const data = (await r.json()) as any;
      const items = (data.items ?? []).map((i: any) => ({
        videoId: i.id?.videoId,
        title: i.snippet?.title,
        channel: i.snippet?.channelTitle,
        thumb: i.snippet?.thumbnails?.medium?.url,
      }));
      return json(res, 200, { items });
    } catch {
      return json(res, 502, { error: "upstream" });
    }
  }

  json(res, 404, { error: "not_found" });
}

type RTCIceServerLike = { urls: string[]; username?: string; credential?: string };

/** Short-lived Cloudflare TURN credentials, cached so a room full of joins makes one API call. */
let cfCache: { servers: RTCIceServerLike[]; until: number } | null = null;
async function cloudflareIce(): Promise<RTCIceServerLike[] | null> {
  if (cfCache && cfCache.until > Date.now()) return cfCache.servers;
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(CF_TURN_KEY_ID)}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${CF_TURN_KEY_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 8 * 3600 }),
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) throw new Error(`cloudflare turn ${r.status}`);
    const { iceServers } = (await r.json()) as { iceServers: { urls: string | string[]; username?: string; credential?: string }[] };
    // Only the TURN entries; STUN is configured separately. Credentials live 8h; reuse for 2h.
    const servers = iceServers
      .filter((s) => s.username)
      .map((s) => ({ urls: Array.isArray(s.urls) ? s.urls : [s.urls], username: s.username, credential: s.credential }));
    cfCache = { servers, until: Date.now() + 2 * 3600_000 };
    return servers;
  } catch (e) {
    console.warn("[afterhours] could not get Cloudflare TURN credentials:", (e as Error).message);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* WebSocket signalling                                                */
/* ------------------------------------------------------------------ */

const server = createServer((req, res) => {
  handleHttp(req, res).catch(() => json(res, 500, { error: "internal" }));
});

const wss = new WebSocketServer({
  server,
  path: "/ws",
  maxPayload: 64 * 1024,
  verifyClient: ({ origin }: { origin?: string }) => !origin || ORIGINS.includes(origin) || ORIGINS.includes("*"),
});

const wsIpLimiter = new KeyedRateLimiter(20, 0.5);

wss.on("connection", (ws: WebSocket, req) => {
  if (!wsIpLimiter.take(clientIp(req))) return ws.close(4029, "rate limited");
  const limiter = new RateLimiter(60, 30); // 30 msgs/s sustained, bursts of 60
  let alive = true;
  ws.on("pong", () => (alive = true));

  const conn: Conn = {
    send(msg: ServerMsg) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
    close(code, reason) {
      ws.close(code, reason);
    },
  };

  ws.on("message", (raw) => {
    if (!limiter.take()) return conn.send({ t: "error", code: "rate_limited" });
    let parsed;
    try {
      parsed = ClientMsg.safeParse(JSON.parse(raw.toString()));
    } catch {
      return conn.send({ t: "error", code: "invalid" });
    }
    if (!parsed.success) return conn.send({ t: "error", code: "invalid" });
    const msg = parsed.data;

    if (msg.t === "ping") return conn.send({ t: "pong", c: msg.c, s: Date.now() });

    if (msg.t === "join") {
      if (conn.room) return;
      const room = rooms.get(msg.roomId);
      if (!room) return conn.send({ t: "error", code: "not_found", message: "This invitation doesn't lead anywhere.", fatal: true });
      room.join(conn, msg);
      return;
    }
    conn.room?.handle(conn, msg);
  });

  ws.on("close", () => conn.room?.disconnect(conn));

  const hb = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 15_000);
  ws.on("close", () => clearInterval(hb));
});

loadRooms();
server.listen(PORT, () => console.log(`[afterhours] signalling server on :${PORT} (origins: ${ORIGINS.join(", ")})`));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    saveRooms();
    process.exit(0);
  });
}
