/**
 * The AfterHours room server as a library.
 *
 * The same code runs as:
 *  - the desktop app's embedded server (started from Electron, serves the bundled web app, LAN HTTPS),
 *  - a self-hosted server (CLI / Docker, optional web app, TLS via a reverse proxy),
 *  - the cloud deployment (signalling only, web app on Vercel).
 */
import { createServer as createHttp, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { createServer as createHttps } from "node:https";
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, createReadStream } from "node:fs";
import { dirname, join, normalize, extname } from "node:path";
import { networkInterfaces } from "node:os";
import { createHash, X509Certificate } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { ClientMsg, CreateRoomBody, normaliseCode, type ServerMsg, type ServedConfig } from "@afterhours/protocol";
import { Room, type Conn, type StoredRoom } from "./room.ts";
import { KeyedRateLimiter, RateLimiter, secureId, turnCredentials, verifyToken } from "./security.ts";

export const SERVER_VERSION = "0.2.0";

export interface AfterHoursConfig {
  port: number;
  host?: string;
  secret?: string;
  /** Extra allowed web origins (same-origin is always allowed). "*" allows any. */
  origins?: string[];
  maxRoomSize?: number;
  /** Where persistent rooms are saved; empty = memory only. */
  dataFile?: string;
  stunUrls?: string[];
  turnUrls?: string[];
  turnSecret?: string;
  cfTurnKeyId?: string;
  cfTurnKeyToken?: string;
  /** Metered / Open Relay TURN: your app's domain (e.g. "yourapp.metered.live") and API key. Free tier needs no card. */
  meteredTurnDomain?: string;
  meteredTurnApiKey?: string;
  youtubeApiKey?: string;
  /** Directory with the static web app export; when set the server also serves the UI. */
  webDir?: string;
  mode?: "desktop" | "server";
  /** Serve HTTPS with a self-signed certificate on this port, for phones/laptops on the same network. */
  lanHttps?: { port: number; certDir: string } | null;
  /** Public URL if the server is reachable from the internet (tunnel or real domain). */
  publicUrl?: string;
  trustProxy?: boolean;
  log?: (msg: string) => void;
}

export interface AfterHoursServer {
  readonly port: number;
  readonly lanHttpsPort?: number;
  info(): ServedConfig & { rooms: number; participants: number };
  setPublicUrl(url: string | undefined): void;
  /** Tell everyone the host closed the app, persist rooms, stop listening. */
  stop(): Promise<void>;
}

const TEMP_ROOM_IDLE_MS = 15 * 60_000;
const PERSISTENT_ROOM_IDLE_MS = 30 * 24 * 60 * 60_000;
const DEFAULT_STUN = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** Private IPv4 addresses of this machine, most likely Wi-Fi/Ethernet first. */
export function lanAddresses(): string[] {
  // Override for unusual networks (and tests): AH_LAN_IPS=192.168.1.20,10.0.0.5
  const forced = process.env.AH_LAN_IPS?.split(",").map((s) => s.trim()).filter(Boolean);
  if (forced?.length) return forced;
  const out: string[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    if (/vethernet|virtualbox|vmware|docker|br-|wsl|hyper-v|loopback/i.test(name)) continue;
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out.push(a.address);
    }
  }
  return [...new Set(out)];
}

function securityHeaders(res: ServerResponse) {
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://i.ytimg.com https://*.ytimg.com",
      "media-src 'self' blob:",
      "font-src 'self'",
      // same-origin signalling, plus a user-chosen custom server
      "connect-src 'self' ws: wss: https: http://localhost:* http://127.0.0.1:*",
      "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
      "worker-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), display-capture=(self), fullscreen=(self), picture-in-picture=(self)");
}

/** Load or create a self-signed certificate for LAN HTTPS. Kept on disk so its fingerprint stays stable. */
async function lanCertificate(dir: string, ips: string[]) {
  const certPath = join(dir, "lan-cert.pem");
  const keyPath = join(dir, "lan-key.pem");
  const ipsPath = join(dir, "lan-ips.json");
  let reuse = existsSync(certPath) && existsSync(keyPath);
  if (reuse) {
    try {
      const old = JSON.parse(readFileSync(ipsPath, "utf8")) as string[];
      reuse = ips.every((ip) => old.includes(ip));
      const c = new X509Certificate(readFileSync(certPath));
      if (new Date(c.validTo).getTime() < Date.now() + 7 * 86400_000) reuse = false;
    } catch {
      reuse = false;
    }
  }
  if (!reuse) {
    const selfsigned = await import("selfsigned");
    const pems = (selfsigned.default ?? selfsigned).generate([{ name: "commonName", value: "AfterHours LAN" }], {
      keySize: 2048,
      days: 825,
      algorithm: "sha256",
      extensions: [{ name: "subjectAltName", altNames: [{ type: 2, value: "localhost" }, ...[...ips, "127.0.0.1"].map((ip) => ({ type: 7, ip }))] }],
    });
    mkdirSync(dir, { recursive: true });
    writeFileSync(certPath, pems.cert);
    writeFileSync(keyPath, pems.private, { mode: 0o600 });
    writeFileSync(ipsPath, JSON.stringify(ips));
  }
  const cert = readFileSync(certPath);
  const fingerprint = new X509Certificate(cert).fingerprint256;
  return { cert, key: readFileSync(keyPath), fingerprint };
}

export async function startAfterHours(cfg: AfterHoursConfig): Promise<AfterHoursServer> {
  const log = cfg.log ?? ((m: string) => console.log(`[afterhours] ${m}`));
  const secret = cfg.secret || secureId(32);
  const origins = cfg.origins ?? [];
  const maxRoom = cfg.maxRoomSize ?? 8;
  const stun = cfg.stunUrls ?? DEFAULT_STUN;
  const mode = cfg.mode ?? "server";
  let publicUrl = cfg.publicUrl;
  const rooms = new Map<string, Room>();
  const codes = new Map<string, string>(); // code → roomId

  /* ---------------- persistence ---------------- */
  const register = (room: Room) => {
    while (codes.has(room.settings.code) && codes.get(room.settings.code) !== room.id) room.settings.code = Room.newCode();
    rooms.set(room.id, room);
    codes.set(room.settings.code, room.id);
  };
  if (cfg.dataFile) {
    try {
      const stored = JSON.parse(readFileSync(cfg.dataFile, "utf8")) as StoredRoom[];
      for (const s of stored) register(new Room(secret, s, maxRoom));
      log(`restored ${stored.length} persistent room(s)`);
    } catch {
      /* first run */
    }
  }
  const save = () => {
    if (!cfg.dataFile) return;
    const persistent = [...rooms.values()].filter((r) => r.settings.persistent).map((r) => r.toStored());
    mkdirSync(dirname(cfg.dataFile), { recursive: true });
    writeFileSync(cfg.dataFile, JSON.stringify(persistent));
  };
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [id, room] of rooms) {
      if (!room.isEmpty()) continue;
      const limit = room.settings.persistent ? PERSISTENT_ROOM_IDLE_MS : TEMP_ROOM_IDLE_MS;
      if (now - room.lastActive > limit) {
        room.closeAll();
        rooms.delete(id);
        codes.delete(room.settings.code);
      }
    }
    save();
  }, 60_000);
  sweeper.unref();

  /* ---------------- LAN HTTPS ---------------- */
  const lanIps = lanAddresses();
  let lanTls: { cert: Buffer; key: Buffer; fingerprint: string } | null = null;
  if (cfg.lanHttps && lanIps.length) {
    try {
      lanTls = await lanCertificate(cfg.lanHttps.certDir, lanIps);
    } catch (e) {
      log(`LAN HTTPS disabled: ${(e as Error).message}`);
    }
  }
  const lanUrls = () => (lanTls && cfg.lanHttps ? lanIps.map((ip) => `https://${ip}:${cfg.lanHttps!.port}`) : []);

  const servedConfig = (): ServedConfig => ({
    signalUrl: "",
    mode,
    lanUrls: lanUrls(),
    lanFingerprint: lanTls?.fingerprint,
    publicUrl,
    version: SERVER_VERSION,
  });

  /* ---------------- HTTP ---------------- */
  const apiLimiter = new KeyedRateLimiter(40, 1);
  const createLimiter = new KeyedRateLimiter(10, 10 / 3600);
  const codeLimiter = new KeyedRateLimiter(10, 0.2);
  const ytCache = new Map<string, string>();
  let cfCache: { servers: IceServer[]; until: number } | null = null;

  const clientIp = (req: IncomingMessage) => {
    if (cfg.trustProxy) {
      const fwd = String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress || "unknown";
  };
  const originAllowed = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    if (!origin || origins.includes("*") || origins.includes(origin)) return true;
    try {
      return new URL(origin).host === req.headers.host; // same origin
    } catch {
      return false;
    }
  };
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(JSON.stringify(body));
  };
  const readBody = async (req: IncomingMessage, limit = 8192) => {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > limit) throw new Error("too large");
      chunks.push(c as Buffer);
    }
    return JSON.parse(Buffer.concat(chunks).toString() || "{}");
  };

  type IceServer = { urls: string[]; username?: string; credential?: string };
  async function cloudflareIce(): Promise<IceServer[] | null> {
    if (cfCache && cfCache.until > Date.now()) return cfCache.servers;
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfg.cfTurnKeyId!)}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.cfTurnKeyToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: 8 * 3600 }),
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) throw new Error(`cloudflare turn ${r.status}`);
      const { iceServers } = (await r.json()) as { iceServers: { urls: string | string[]; username?: string; credential?: string }[] };
      const servers = iceServers.filter((s) => s.username).map((s) => ({ urls: Array.isArray(s.urls) ? s.urls : [s.urls], username: s.username, credential: s.credential }));
      cfCache = { servers, until: Date.now() + 2 * 3600_000 };
      return servers;
    } catch (e) {
      log(`could not get Cloudflare TURN credentials: ${(e as Error).message}`);
      return null;
    }
  }
  let meteredCache: { servers: IceServer[]; until: number } | null = null;
  async function meteredIce(): Promise<IceServer[] | null> {
    if (meteredCache && meteredCache.until > Date.now()) return meteredCache.servers;
    try {
      const domain = cfg.meteredTurnDomain!.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      const r = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(cfg.meteredTurnApiKey!)}`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) throw new Error(`metered turn ${r.status}`);
      const list = (await r.json()) as { urls: string | string[]; username?: string; credential?: string }[];
      const servers = list.filter((s) => s.username).map((s) => ({ urls: Array.isArray(s.urls) ? s.urls : [s.urls], username: s.username, credential: s.credential }));
      meteredCache = { servers, until: Date.now() + 2 * 3600_000 };
      return servers;
    } catch (e) {
      log(`could not get Metered TURN credentials: ${(e as Error).message}`);
      return null;
    }
  }
  const hasTurn = () =>
    (!!cfg.turnUrls?.length && !!cfg.turnSecret) || (!!cfg.cfTurnKeyId && !!cfg.cfTurnKeyToken) || (!!cfg.meteredTurnDomain && !!cfg.meteredTurnApiKey);

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const p = url.pathname;
    const isApi = p === "/health" || p === "/rooms" || p.startsWith("/rooms/") || p.startsWith("/code/") || p === "/ice" || p.startsWith("/yt/");
    if (!isApi) return false;
    const origin = req.headers.origin;
    if (origin && originAllowed(req)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }
    if (req.method === "OPTIONS") return res.writeHead(204).end(), true;
    const ip = clientIp(req);
    if (!apiLimiter.take(ip)) return json(res, 429, { error: "rate_limited" }), true;

    if (p === "/health") {
      json(res, 200, { ok: true, version: SERVER_VERSION, mode, rooms: rooms.size, ytSearch: !!cfg.youtubeApiKey, turn: hasTurn(), lan: lanUrls().length > 0, public: !!publicUrl });
      return true;
    }
    if (p === "/rooms" && req.method === "POST") {
      if (!originAllowed(req)) return json(res, 403, { error: "forbidden" }), true;
      if (!createLimiter.take(ip)) return json(res, 429, { error: "rate_limited" }), true;
      let body;
      try {
        body = CreateRoomBody.parse(await readBody(req));
      } catch {
        return json(res, 400, { error: "invalid" }), true;
      }
      const room = new Room(secret, { ...body, password: body.password || undefined }, maxRoom);
      register(room);
      if (room.settings.persistent) save();
      json(res, 201, { roomId: room.id, hostKey: room.hostKey, code: room.settings.code });
      return true;
    }
    const m = p.match(/^\/rooms\/([\w-]{8,64})$/);
    if (m && req.method === "GET") {
      const room = rooms.get(m[1]!);
      room ? json(res, 200, room.preview()) : json(res, 404, { error: "not_found" });
      return true;
    }
    const cm = p.match(/^\/code\/([\w-]{4,12})$/);
    if (cm) {
      if (!codeLimiter.take(ip)) return json(res, 429, { error: "rate_limited" }), true;
      const code = normaliseCode(cm[1]!);
      const id = code ? codes.get(code) : undefined;
      id && rooms.has(id) ? json(res, 200, { roomId: id }) : json(res, 404, { error: "not_found" });
      return true;
    }
    if (p === "/ice") {
      const tok = verifyToken<{ room: string; peer: string }>(secret, url.searchParams.get("token") ?? "");
      if (!tok || !rooms.get(tok.room)?.members.has(tok.peer)) return json(res, 403, { error: "forbidden" }), true;
      const iceServers: IceServer[] = stun.length ? [{ urls: stun }] : [];
      if (cfg.turnUrls?.length && cfg.turnSecret) iceServers.push({ urls: cfg.turnUrls, ...turnCredentials(cfg.turnSecret, tok.peer, 6 * 3600) });
      else if (cfg.cfTurnKeyId && cfg.cfTurnKeyToken) {
        const cf = await cloudflareIce();
        if (cf) iceServers.push(...cf);
      } else if (cfg.meteredTurnDomain && cfg.meteredTurnApiKey) {
        const m = await meteredIce();
        if (m) iceServers.push(...m);
      }
      json(res, 200, { iceServers });
      return true;
    }
    if (p === "/yt/title") {
      const id = url.searchParams.get("id") ?? "";
      if (!/^[\w-]{11}$/.test(id)) return json(res, 400, { error: "invalid" }), true;
      if (ytCache.has(id)) return json(res, 200, { title: ytCache.get(id) }), true;
      try {
        const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(4000) });
        if (!r.ok) return json(res, 404, { error: "not_embeddable" }), true;
        const { title } = (await r.json()) as { title: string };
        if (ytCache.size > 2000) ytCache.clear();
        ytCache.set(id, title);
        json(res, 200, { title });
      } catch {
        json(res, 502, { error: "upstream" });
      }
      return true;
    }
    if (p === "/yt/playlist" || p === "/yt/search") {
      const key = cfg.youtubeApiKey;
      if (!key) return json(res, 501, { error: "not_configured" }), true;
      try {
        if (p === "/yt/playlist") {
          const list = url.searchParams.get("list") ?? "";
          if (!/^[\w-]{10,64}$/.test(list)) return json(res, 400, { error: "invalid" }), true;
          const r = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${list}&key=${key}`);
          const data = (await r.json()) as any;
          json(res, 200, { items: (data.items ?? []).map((i: any) => ({ videoId: i.snippet?.resourceId?.videoId, title: i.snippet?.title })).filter((i: any) => i.videoId) });
        } else {
          const q = (url.searchParams.get("q") ?? "").slice(0, 100);
          if (!q) return json(res, 400, { error: "invalid" }), true;
          const r = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=12&q=${encodeURIComponent(q)}&key=${key}`);
          const data = (await r.json()) as any;
          json(res, 200, {
            items: (data.items ?? []).map((i: any) => ({ videoId: i.id?.videoId, title: i.snippet?.title, channel: i.snippet?.channelTitle, thumb: i.snippet?.thumbnails?.medium?.url })),
          });
        }
      } catch {
        json(res, 502, { error: "upstream" });
      }
      return true;
    }
    json(res, 404, { error: "not_found" });
    return true;
  }

  function serveStatic(req: IncomingMessage, res: ServerResponse, url: URL) {
    // Short invite links: /j/K7P-2QX → the room (or home with a notice if it's gone).
    const jm = url.pathname.match(/^\/j\/([\w-]{4,12})\/?$/);
    if (jm) {
      if (!codeLimiter.take(clientIp(req))) return json(res, 429, { error: "rate_limited" });
      const code = normaliseCode(jm[1]!);
      const id = code ? codes.get(code) : undefined;
      res.writeHead(302, { Location: id && rooms.has(id) ? `/r/${id}` : "/?missing=1", "Cache-Control": "no-store" });
      return res.end();
    }
    if (url.pathname === "/ah-config.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      res.end(`window.__AH_CONFIG__=${JSON.stringify(servedConfig())};`);
      return;
    }
    if (!cfg.webDir) return json(res, 404, { error: "not_found" });
    let rel = decodeURIComponent(url.pathname);
    // Every room URL is served by the one static room page; the client reads the id from the path.
    if (/^\/r\/[\w-]{1,64}\/?$/.test(rel)) rel = "/r/_/";
    if (rel.endsWith("/")) rel += "index.html";
    const file = normalize(join(cfg.webDir, rel));
    if (!file.startsWith(normalize(cfg.webDir))) return json(res, 403, { error: "forbidden" });
    let target = file;
    if (!existsSync(target) || statSync(target).isDirectory()) {
      const html = existsSync(`${file}.html`) ? `${file}.html` : join(file, "index.html");
      target = existsSync(html) ? html : join(cfg.webDir, "404.html");
      if (!existsSync(target)) return json(res, 404, { error: "not_found" });
      res.statusCode = target.endsWith("404.html") ? 404 : 200;
    }
    securityHeaders(res);
    res.setHeader("Content-Type", MIME[extname(target)] ?? "application/octet-stream");
    res.setHeader("Cache-Control", rel.startsWith("/_next/static/") ? "public, max-age=31536000, immutable" : "no-cache");
    createReadStream(target).pipe(res);
  }

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://x");
    api(req, res, url)
      .then((handled) => {
        if (!handled) serveStatic(req, res, url);
      })
      .catch(() => {
        if (!res.headersSent) json(res, 500, { error: "internal" });
      });
  };

  /* ---------------- WebSocket signalling ---------------- */
  const wsIpLimiter = new KeyedRateLimiter(20, 0.5);
  const conns = new Set<WebSocket>();
  const attachWs = (server: Server) => {
    const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 64 * 1024, verifyClient: ({ req }: { req: IncomingMessage }) => originAllowed(req) });
    wss.on("connection", (ws: WebSocket, req) => {
      if (!wsIpLimiter.take(clientIp(req))) return ws.close(4029, "rate limited");
      conns.add(ws);
      const limiter = new RateLimiter(60, 30);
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
      ws.on("close", () => {
        conns.delete(ws);
        conn.room?.disconnect(conn);
      });
      const hb = setInterval(() => {
        if (!alive) return ws.terminate();
        alive = false;
        ws.ping();
      }, 15_000);
      ws.on("close", () => clearInterval(hb));
    });
    return wss;
  };

  /* ---------------- listen ---------------- */
  const listen = (server: Server, port: number) =>
    new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, cfg.host ?? "0.0.0.0", () => resolve((server.address() as { port: number }).port));
    });

  const http = createHttp(handler);
  const wssHttp = attachWs(http);
  const port = await listen(http, cfg.port);
  let https: Server | null = null;
  let wssHttps: WebSocketServer | null = null;
  let lanHttpsPort: number | undefined;
  if (lanTls && cfg.lanHttps) {
    https = createHttps({ cert: lanTls.cert, key: lanTls.key }, handler) as unknown as Server;
    wssHttps = attachWs(https);
    try {
      lanHttpsPort = await listen(https, cfg.lanHttps.port);
      cfg.lanHttps.port = lanHttpsPort;
    } catch (e) {
      log(`LAN HTTPS could not listen: ${(e as Error).message}`);
      https = null;
      lanTls = null;
    }
  }
  log(`listening on :${port}${lanHttpsPort ? ` (LAN https :${lanHttpsPort})` : ""}`);

  return {
    port,
    lanHttpsPort,
    info: () => {
      let participants = 0;
      for (const r of rooms.values()) participants += r.connectedCount();
      return { ...servedConfig(), rooms: rooms.size, participants };
    },
    setPublicUrl(url) {
      publicUrl = url;
    },
    async stop() {
      clearInterval(sweeper);
      for (const room of rooms.values()) room.closeAll(true);
      save();
      for (const ws of conns) ws.terminate();
      wssHttp.close();
      wssHttps?.close();
      await Promise.all([new Promise((r) => http.close(() => r(null))), https ? new Promise((r) => https!.close(() => r(null))) : null]);
    },
  };
}

/** Fingerprint helper for tests and the desktop app (formats like Chromium: AA:BB:…). */
export function sha256Fingerprint(pem: string | Buffer) {
  return new X509Certificate(pem).fingerprint256 || createHash("sha256").update(pem).digest("hex");
}
