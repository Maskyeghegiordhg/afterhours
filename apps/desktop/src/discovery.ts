/**
 * Local-network discovery: hosts announce "AfterHours is running here" over UDP broadcast,
 * so friends on the same Wi-Fi see each other without typing addresses.
 * Only the display name, LAN address and certificate fingerprint are announced, never rooms
 * or room ids: joining still needs the invite link or room code.
 */
import { createSocket, type Socket } from "node:dgram";
import { networkInterfaces } from "node:os";
import { randomUUID } from "node:crypto";

const PORT = 41234;
const MAGIC = "afterhours/1";

export interface LanHost {
  id: string;
  name: string;
  urls: string[];
  fp?: string;
  seen: number;
}

function broadcastAddresses() {
  const out = new Set<string>(["255.255.255.255"]);
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal || !a.netmask) continue;
      const ip = a.address.split(".").map(Number);
      const mask = a.netmask.split(".").map(Number);
      out.add(ip.map((b, i) => (b | (~mask[i]! & 255)) >>> 0).join("."));
    }
  }
  return [...out];
}

export class Discovery {
  private sock: Socket | null = null;
  private timer?: NodeJS.Timeout;
  private hosts = new Map<string, LanHost>();
  private advert: { name: string; urls: string[]; fp?: string } | null = null;
  readonly id = randomUUID();

  constructor(private onHosts: (hosts: LanHost[]) => void) {}

  start() {
    try {
      const sock = createSocket({ type: "udp4", reuseAddr: true });
      sock.on("error", () => this.stop());
      sock.on("message", (buf, rinfo) => {
        try {
          const m = JSON.parse(buf.toString());
          if (m.magic !== MAGIC || m.id === this.id || typeof m.name !== "string" || !Array.isArray(m.urls)) return;
          // Only accept addresses that point back at the sender.
          const urls = (m.urls as unknown[]).filter((u): u is string => typeof u === "string" && u.startsWith(`https://${rinfo.address}:`)).slice(0, 4);
          if (!urls.length) return;
          this.hosts.set(m.id, { id: m.id, name: m.name.slice(0, 40), urls, fp: typeof m.fp === "string" ? m.fp : undefined, seen: Date.now() });
          this.emit();
        } catch {
          /* not ours */
        }
      });
      sock.bind(PORT, () => {
        sock.setBroadcast(true);
      });
      this.sock = sock;
      this.timer = setInterval(() => this.tick(), 3000);
    } catch {
      /* discovery is best-effort */
    }
  }

  setAdvert(a: { name: string; urls: string[]; fp?: string } | null) {
    this.advert = a && a.urls.length ? a : null;
    this.tick();
  }

  private tick() {
    const now = Date.now();
    let changed = false;
    for (const [id, h] of this.hosts) if (now - h.seen > 10_000) (this.hosts.delete(id), (changed = true));
    if (changed) this.emit();
    if (!this.sock || !this.advert) return;
    const msg = Buffer.from(JSON.stringify({ magic: MAGIC, id: this.id, ...this.advert }));
    for (const addr of broadcastAddresses()) this.sock.send(msg, PORT, addr, () => {});
  }

  private emit() {
    this.onHosts([...this.hosts.values()]);
  }

  stop() {
    clearInterval(this.timer);
    try {
      this.sock?.close();
    } catch {
      /* closed */
    }
    this.sock = null;
  }
}
