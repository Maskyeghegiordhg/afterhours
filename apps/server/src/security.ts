import { createHmac, randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";

/** 128 bits of CSPRNG output, URL-safe. Used for room IDs, host keys, peer IDs. */
export function secureId(bytes = 16): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `${salt.toString("base64url")}.${hash.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltB64, hashB64] = stored.split(".");
  if (!saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64url");
  const actual = scryptSync(password, Buffer.from(saltB64, "base64url"), expected.length);
  return timingSafeEqual(expected, actual);
}

export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Signed, expiring token: base64url(payload).base64url(hmac).
 * Used for session resume tokens so a dropped connection can rejoin
 * as the same participant without re-entering the password or waiting room.
 */
export function signToken(secret: string, payload: Record<string, unknown>, ttlSeconds: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString("base64url");
  const mac = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verifyToken<T extends Record<string, unknown>>(secret: string, token: string): T | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  if (!safeEqual(mac, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp: number };
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Time-limited TURN credentials for coturn's `use-auth-secret` mode
 * (draft-uberti-behave-turn-rest). The shared secret never leaves the server.
 */
export function turnCredentials(secret: string, user: string, ttlSeconds: number) {
  const username = `${Math.floor(Date.now() / 1000) + ttlSeconds}:${user}`;
  const credential = createHmac("sha1", secret).update(username).digest("base64");
  return { username, credential };
}

/** Simple token bucket per connection / IP. */
export class RateLimiter {
  private tokens: number;
  private last = Date.now();
  constructor(private capacity: number, private refillPerSec: number) {
    this.tokens = capacity;
  }
  take(cost = 1): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSec);
    this.last = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

export class KeyedRateLimiter {
  private buckets = new Map<string, RateLimiter>();
  constructor(private capacity: number, private refillPerSec: number) {
    setInterval(() => this.buckets.clear(), 10 * 60_000).unref();
  }
  take(key: string, cost = 1): boolean {
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = new RateLimiter(this.capacity, this.refillPerSec)));
    return b.take(cost);
  }
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
/** Short room code like "K7P-2QX" (~30 bits). Lookups are rate-limited; rooms keep their passwords/waiting rooms. */
export function roomCode(): string {
  const bytes = randomBytes(6);
  let c = "";
  for (const b of bytes) c += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return `${c.slice(0, 3)}-${c.slice(3)}`;
}
