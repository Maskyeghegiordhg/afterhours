"use client";
import type { ClientMsg, ServerMsg } from "@afterhours/protocol";
import { SIGNAL_WS } from "./config";

type Listener = (msg: ServerMsg) => void;
export type SignalStatus = "connecting" | "open" | "reconnecting" | "closed";

/**
 * WebSocket client with automatic reconnection (exponential backoff + jitter),
 * session resume and server clock estimation (NTP-style, best RTT sample wins).
 */
export class SignalClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<(s: SignalStatus) => void>();
  private attempt = 0;
  private stopped = false;
  private pingTimer?: ReturnType<typeof setInterval>;
  private bestRtt = Infinity;
  /** serverTime ≈ Date.now() + offset */
  offset = 0;
  rtt = 0;
  status: SignalStatus = "connecting";

  constructor(private joinMsg: () => Extract<ClientMsg, { t: "join" }>) {}

  connect() {
    this.stopped = false;
    const ws = new WebSocket(SIGNAL_WS);
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.setStatus("open");
      this.send(this.joinMsg());
      this.bestRtt = Infinity;
      for (let i = 0; i < 4; i++) setTimeout(() => this.ping(), i * 250);
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.ping(), 10_000);
    };
    ws.onmessage = (e) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.t === "pong") {
        const now = Date.now();
        const rtt = now - msg.c;
        this.rtt = rtt;
        if (rtt <= this.bestRtt) {
          this.bestRtt = rtt;
          this.offset = msg.s + rtt / 2 - now;
        }
        return;
      }
      if (msg.t === "joined") this.offset = msg.serverTime - Date.now();
      if (msg.t === "error" && msg.fatal) this.stopped = true;
      this.listeners.forEach((l) => l(msg));
    };
    ws.onclose = (e) => {
      clearInterval(this.pingTimer);
      if (this.ws !== ws) return;
      // 4000 replaced by another tab, 4001 rejected, 4002 kicked: don't come back.
      if (this.stopped || [1000, 4000, 4001, 4002].includes(e.code)) {
        this.setStatus("closed");
        return;
      }
      this.setStatus("reconnecting");
      const delay = Math.min(10_000, 500 * 2 ** this.attempt++) * (0.75 + Math.random() * 0.5);
      setTimeout(() => !this.stopped && this.connect(), delay);
    };
  }

  serverNow() {
    return Date.now() + this.offset;
  }

  private ping() {
    this.send({ t: "ping", c: Date.now() });
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  on(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  onStatus(l: (s: SignalStatus) => void) {
    this.statusListeners.add(l);
    return () => this.statusListeners.delete(l);
  }
  private setStatus(s: SignalStatus) {
    this.status = s;
    this.statusListeners.forEach((l) => l(s));
  }

  close() {
    this.stopped = true;
    clearInterval(this.pingTimer);
    this.ws?.close(1000);
  }
}
