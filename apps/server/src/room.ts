import {
  LIMITS,
  type ChatMessage,
  type ClientMsg,
  type ErrorCode,
  type PeerInfo,
  type PlaybackState,
  type QueueItem,
  type RoomSettings,
  type ServerMsg,
  type RoomPreview,
  expectedPosition,
} from "@afterhours/protocol";
import { secureId, safeEqual, signToken, verifyPassword, verifyToken, hashPassword, roomCode } from "./security.ts";

export interface Conn {
  send(msg: ServerMsg): void;
  close(code?: number, reason?: string): void;
  peerId?: string;
  room?: Room;
  waiting?: boolean;
}

interface Member {
  info: PeerInfo;
  conn: Conn | null;
  graceTimer?: NodeJS.Timeout;
  joinedAt: number;
}

export interface RoomInit {
  name: string;
  password?: string;
  waitingRoom: boolean;
  persistent: boolean;
  keepChat: boolean;
}

export interface StoredRoom {
  id: string;
  hostKey: string;
  passwordHash?: string;
  settings: RoomSettings;
  createdAt: number;
  lastActive: number;
}

export const RESUME_GRACE_MS = 30_000;
const RESUME_TTL_S = 6 * 60 * 60;

type JoinMsg = Extract<ClientMsg, { t: "join" }>;

export class Room {
  static newCode = roomCode;
  readonly id: string;
  readonly hostKey: string;
  passwordHash?: string;
  settings: RoomSettings;
  createdAt: number;
  lastActive = Date.now();
  hostId: string | null = null;
  members = new Map<string, Member>();
  waiting = new Map<string, { name: string; avatar?: string; conn: Conn }>();
  chat: ChatMessage[] = [];
  queue: QueueItem[] = [];
  playback: PlaybackState = { source: null, playing: false, position: 0, rate: 1, updatedAt: Date.now(), autoplay: true };
  private lastLoadAt = 0;

  constructor(
    private secret: string,
    init: RoomInit | StoredRoom,
    private maxSize: number = LIMITS.maxRoomSize,
  ) {
    if ("hostKey" in init) {
      this.id = init.id;
      this.hostKey = init.hostKey;
      this.passwordHash = init.passwordHash;
      this.settings = { ...init.settings, code: init.settings.code || roomCode() };
      this.createdAt = init.createdAt;
      this.lastActive = init.lastActive;
    } else {
      this.id = secureId(16);
      this.hostKey = secureId(24);
      this.passwordHash = init.password ? hashPassword(init.password) : undefined;
      this.createdAt = Date.now();
      this.settings = {
        name: init.name,
        code: roomCode(),
        locked: false,
        waitingRoom: init.waitingRoom,
        hasPassword: !!init.password,
        everyoneControlsPlayback: true,
        persistent: init.persistent,
        keepChat: init.keepChat,
      };
    }
  }

  toStored(): StoredRoom {
    return {
      id: this.id,
      hostKey: this.hostKey,
      passwordHash: this.passwordHash,
      settings: this.settings,
      createdAt: this.createdAt,
      lastActive: this.lastActive,
    };
  }

  preview(): RoomPreview {
    return {
      roomId: this.id,
      code: this.settings.code,
      name: this.settings.name,
      hasPassword: this.settings.hasPassword,
      waitingRoom: this.settings.waitingRoom,
      locked: this.settings.locked,
      participants: this.connectedCount(),
      maxParticipants: this.maxSize,
    };
  }

  connectedCount() {
    let n = 0;
    for (const m of this.members.values()) if (m.conn) n++;
    return n;
  }

  isEmpty() {
    return this.members.size === 0 && this.waiting.size === 0;
  }

  /* ------------------------------------------------------------------ */
  /* Join / leave                                                        */
  /* ------------------------------------------------------------------ */

  join(conn: Conn, msg: JoinMsg) {
    this.lastActive = Date.now();

    // 1. Resume a previous session (dropped connection, page reload).
    if (msg.resumeToken) {
      const tok = verifyToken<{ room: string; peer: string }>(this.secret, msg.resumeToken);
      if (tok && tok.room === this.id) {
        const existing = this.members.get(tok.peer);
        if (existing) {
          if (existing.graceTimer) clearTimeout(existing.graceTimer);
          existing.conn?.close(4000, "replaced");
          existing.conn = conn;
          existing.info.connected = true;
          existing.info.name = msg.name;
          existing.info.avatar = msg.avatar;
          conn.peerId = tok.peer;
          conn.room = this;
          this.sendJoined(conn, tok.peer);
          this.broadcast({ t: "peer-update", peer: existing.info }, tok.peer);
          return;
        }
        if (this.connectedCount() < this.maxSize) {
          this.admit(conn, msg.name, tok.peer, false, msg.avatar);
          return;
        }
      }
    }

    const isHostKey = !!msg.hostKey && safeEqual(msg.hostKey, this.hostKey);

    if (!isHostKey) {
      if (this.settings.locked) return this.reject(conn, "locked", "This room is locked by the host.");
      if (this.passwordHash && !(msg.password && verifyPassword(msg.password, this.passwordHash))) {
        return this.reject(conn, "bad_password", msg.password ? "That password isn't right." : "This room needs a password.", false);
      }
    }
    if (this.connectedCount() >= this.maxSize) return this.reject(conn, "full", `This room is full (${this.maxSize} people).`);

    if (!isHostKey && this.settings.waitingRoom) {
      const wid = secureId(12);
      conn.peerId = wid;
      conn.room = this;
      conn.waiting = true;
      this.waiting.set(wid, { name: msg.name, avatar: msg.avatar, conn });
      conn.send({ t: "waiting" });
      this.sendWaitingList();
      return;
    }

    this.admit(conn, msg.name, undefined, isHostKey, msg.avatar);
  }

  private reject(conn: Conn, code: ErrorCode, message: string, fatal = true) {
    conn.send({ t: "error", code, message, fatal });
  }

  private admit(conn: Conn, name: string, peerId = secureId(12), claimHost = false, avatar?: string) {
    const info: PeerInfo = { id: peerId, name, avatar, isHost: false, mic: false, cam: false, screen: false, streams: {}, connected: true };
    this.members.set(peerId, { info, conn, joinedAt: Date.now() });
    conn.peerId = peerId;
    conn.room = this;
    conn.waiting = false;
    if (claimHost || !this.hostId || !this.members.has(this.hostId)) this.setHost(peerId, false);
    this.sendJoined(conn, peerId);
    this.broadcast({ t: "peer-join", peer: info }, peerId);
    this.systemMessage(`${name} joined`);
  }

  private sendJoined(conn: Conn, peerId: string) {
    conn.send({
      t: "joined",
      you: peerId,
      resumeToken: signToken(this.secret, { room: this.id, peer: peerId }, RESUME_TTL_S),
      settings: this.settings,
      peers: [...this.members.values()].map((m) => m.info),
      chat: this.chat,
      playback: this.playback,
      queue: this.queue,
      serverTime: Date.now(),
    });
    if (peerId === this.hostId) this.sendWaitingList();
  }

  /** Connection dropped: keep the seat for a grace period so the client can resume. */
  disconnect(conn: Conn) {
    const pid = conn.peerId;
    if (!pid) return;
    if (conn.waiting) {
      this.waiting.delete(pid);
      this.sendWaitingList();
      return;
    }
    const m = this.members.get(pid);
    if (!m || m.conn !== conn) return;
    m.conn = null;
    m.info.connected = false;
    m.info.mic = m.info.cam = m.info.screen = false;
    m.info.browserControl = false;
    m.info.streams = {};
    this.broadcast({ t: "peer-update", peer: m.info });
    m.graceTimer = setTimeout(() => this.remove(pid), RESUME_GRACE_MS);
  }

  /** Explicit leave or grace expiry. */
  remove(peerId: string, silent = false) {
    const m = this.members.get(peerId);
    if (!m) return;
    if (m.graceTimer) clearTimeout(m.graceTimer);
    this.members.delete(peerId);
    this.broadcast({ t: "peer-leave", id: peerId });
    if (!silent) this.systemMessage(`${m.info.name} left`);
    if (this.hostId === peerId) {
      this.hostId = null;
      const next = [...this.members.values()].filter((x) => x.conn).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) this.setHost(next.info.id);
    }
    if (this.members.size === 0 && !this.settings.keepChat) this.chat = [];
  }

  private setHost(peerId: string, announce = true) {
    if (this.hostId && this.members.has(this.hostId)) {
      const old = this.members.get(this.hostId)!;
      old.info.isHost = false;
      this.broadcast({ t: "peer-update", peer: old.info });
    }
    this.hostId = peerId;
    const m = this.members.get(peerId);
    if (m) {
      m.info.isHost = true;
      this.broadcast({ t: "peer-update", peer: m.info });
      if (announce) this.systemMessage(`${m.info.name} is now the host`);
      if (m.conn) this.sendWaitingList();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Messages from admitted members                                     */
  /* ------------------------------------------------------------------ */

  handle(conn: Conn, msg: ClientMsg) {
    const me = conn.peerId ? this.members.get(conn.peerId) : undefined;
    if (!me || me.conn !== conn) return; // waiting-room or stale connections can't act
    this.lastActive = Date.now();
    const isHost = this.hostId === me.info.id;
    const canControl = isHost || this.settings.everyoneControlsPlayback;
    const deny = () => conn.send({ t: "error", code: "forbidden", message: "Only the host can do that." });

    switch (msg.t) {
      case "signal": {
        const target = this.members.get(msg.to);
        target?.conn?.send({ t: "signal", from: me.info.id, data: msg.data });
        return;
      }
      case "media": {
        Object.assign(me.info, { mic: msg.mic, cam: msg.cam, screen: msg.screen, streams: msg.streams, browserControl: !!msg.browserControl && msg.screen });
        this.broadcast({ t: "peer-update", peer: me.info });
        return;
      }
      case "remote-input": {
        // Only reaches a peer that is sharing a built-in browser AND has allowed friends to control it.
        const target = this.members.get(msg.to);
        if (!target?.conn || !target.info.browserControl || target.info.id === me.info.id) return;
        target.conn.send({ t: "remote-input", from: me.info.id, input: msg.input });
        return;
      }
      case "typing":
        this.broadcast({ t: "typing", id: me.info.id, typing: msg.typing }, me.info.id);
        return;
      case "reaction":
        this.broadcast({ t: "reaction", from: me.info.id, emoji: msg.emoji });
        return;

      case "chat": {
        const message: ChatMessage = {
          id: secureId(9),
          from: me.info.id,
          fromName: me.info.name,
          text: msg.text,
          ts: Date.now(),
          replyTo: msg.replyTo && this.chat.some((c) => c.id === msg.replyTo) ? msg.replyTo : undefined,
          reactions: {},
        };
        this.pushChat(message);
        return;
      }
      case "chat-edit":
      case "chat-delete": {
        const m = this.chat.find((c) => c.id === msg.id);
        if (!m || m.system) return;
        if (m.from !== me.info.id && !(msg.t === "chat-delete" && isHost)) return deny();
        if (msg.t === "chat-edit") Object.assign(m, { text: msg.text, edited: true });
        else Object.assign(m, { text: "", deleted: true, reactions: {} });
        this.broadcast({ t: "chat-update", message: m });
        return;
      }
      case "chat-react": {
        const m = this.chat.find((c) => c.id === msg.id);
        if (!m || m.deleted) return;
        const list = (m.reactions[msg.emoji] ??= []);
        const i = list.indexOf(me.info.id);
        if (i >= 0) list.splice(i, 1);
        else if (Object.keys(m.reactions).length <= 12) list.push(me.info.id);
        if (!list.length) delete m.reactions[msg.emoji];
        this.broadcast({ t: "chat-update", message: m });
        return;
      }
      case "chat-pin": {
        const m = this.chat.find((c) => c.id === msg.id);
        if (!m) return;
        m.pinned = msg.pinned;
        this.broadcast({ t: "chat-update", message: m });
        return;
      }

      /* ---- playback ---- */
      case "pb-load":
        if (!canControl) return deny();
        this.load(msg.source, me.info.id);
        return;
      case "pb-play":
      case "pb-pause":
      case "pb-seek": {
        if (!canControl) return deny();
        if (!this.playback.source) return;
        const playing = msg.t === "pb-play" ? true : msg.t === "pb-pause" ? false : this.playback.playing;
        this.setPlayback({ playing, position: msg.position }, me.info.id, msg.t.slice(3));
        return;
      }
      case "pb-rate": {
        if (!canControl) return deny();
        const pos = expectedPosition(this.playback, Date.now());
        this.setPlayback({ rate: msg.rate, position: pos }, me.info.id, "rate");
        return;
      }
      case "pb-autoplay":
        if (!canControl) return deny();
        this.setPlayback({ autoplay: msg.autoplay }, me.info.id, "autoplay");
        return;
      case "pb-ended": {
        // Every client reports "ended"; only the first one after a load counts.
        if (!this.playback.source || Date.now() - this.lastLoadAt < 5000) return;
        if (this.playback.autoplay && this.queue.length) this.next(me.info.id);
        else this.setPlayback({ playing: false }, undefined, "ended");
        return;
      }

      /* ---- queue ---- */
      case "q-add": {
        if (this.queue.length >= LIMITS.maxQueue) return;
        this.queue.push({ id: secureId(9), source: msg.source, addedBy: me.info.name, votes: [] });
        if (!this.playback.source && canControl) this.next(me.info.id);
        else this.broadcastQueue();
        return;
      }
      case "q-remove": {
        const item = this.queue.find((q) => q.id === msg.id);
        if (!item) return;
        if (!canControl && item.addedBy !== me.info.name) return deny();
        this.queue = this.queue.filter((q) => q.id !== msg.id);
        this.broadcastQueue();
        return;
      }
      case "q-move": {
        if (!canControl) return deny();
        const i = this.queue.findIndex((q) => q.id === msg.id);
        if (i < 0) return;
        const [item] = this.queue.splice(i, 1);
        this.queue.splice(Math.min(msg.to, this.queue.length), 0, item!);
        this.broadcastQueue();
        return;
      }
      case "q-vote": {
        const item = this.queue.find((q) => q.id === msg.id);
        if (!item) return;
        const i = item.votes.indexOf(me.info.id);
        if (i >= 0) item.votes.splice(i, 1);
        else item.votes.push(me.info.id);
        this.broadcastQueue();
        return;
      }
      case "q-next":
        if (!canControl) return deny();
        this.next(me.info.id);
        return;

      /* ---- host ---- */
      case "host-admit":
      case "host-reject": {
        if (!isHost) return deny();
        const w = this.waiting.get(msg.peerId);
        if (!w) return;
        this.waiting.delete(msg.peerId);
        if (msg.t === "host-admit") {
          if (this.connectedCount() >= this.maxSize) this.reject(w.conn, "full", "This room is full.");
          else this.admit(w.conn, w.name, undefined, false, w.avatar);
        } else {
          this.reject(w.conn, "rejected", "The host didn't let you in this time.");
          w.conn.close(4001, "rejected");
        }
        this.sendWaitingList();
        return;
      }
      case "host-kick": {
        if (!isHost || msg.peerId === me.info.id) return deny();
        const target = this.members.get(msg.peerId);
        if (!target) return;
        target.conn?.send({ t: "error", code: "kicked", message: "You were removed from the room.", fatal: true });
        target.conn?.close(4002, "kicked");
        this.remove(msg.peerId, true);
        this.systemMessage(`${target.info.name} was removed`);
        return;
      }
      case "host-transfer": {
        if (!isHost) return deny();
        if (!this.members.get(msg.peerId)?.conn) return;
        this.setHost(msg.peerId);
        return;
      }
      case "host-settings": {
        if (!isHost) return deny();
        const { t: _t, ...patch } = msg;
        for (const [k, v] of Object.entries(patch)) if (v !== undefined) (this.settings as any)[k] = v;
        this.broadcast({ t: "settings", settings: this.settings });
        return;
      }
      case "leave":
        this.remove(me.info.id);
        conn.close(1000, "left");
        return;
    }
  }

  /* ------------------------------------------------------------------ */

  private load(source: PlaybackState["source"], by?: string) {
    this.lastLoadAt = Date.now();
    this.playback = { ...this.playback, source, playing: true, position: 0, rate: 1, updatedAt: Date.now() };
    this.broadcast({ t: "playback", playback: this.playback, by, action: "load" });
  }

  private next(by?: string) {
    if (!this.queue.length) {
      this.setPlayback({ playing: false }, by, "ended");
      return;
    }
    // Highest-voted item wins; ties go to queue order.
    let best = 0;
    this.queue.forEach((q, i) => {
      if (q.votes.length > this.queue[best]!.votes.length) best = i;
    });
    const [item] = this.queue.splice(best, 1);
    this.load(item!.source, by);
    this.broadcastQueue();
  }

  private setPlayback(patch: Partial<PlaybackState>, by?: string, action?: string) {
    const now = Date.now();
    const position = patch.position ?? expectedPosition(this.playback, now);
    this.playback = { ...this.playback, ...patch, position, updatedAt: now };
    this.broadcast({ t: "playback", playback: this.playback, by, action });
  }

  private pushChat(message: ChatMessage) {
    this.chat.push(message);
    if (this.chat.length > LIMITS.chatHistory) this.chat.splice(0, this.chat.length - LIMITS.chatHistory);
    this.broadcast({ t: "chat", message });
  }

  private systemMessage(text: string) {
    this.pushChat({ id: secureId(9), from: "system", fromName: "", text, ts: Date.now(), reactions: {}, system: true });
  }

  private sendWaitingList() {
    const host = this.hostId ? this.members.get(this.hostId) : undefined;
    host?.conn?.send({ t: "waiting-list", waiting: [...this.waiting.entries()].map(([id, w]) => ({ id, name: w.name })) });
  }

  private broadcastQueue() {
    this.broadcast({ t: "queue", queue: this.queue });
  }

  broadcast(msg: ServerMsg, except?: string) {
    for (const [id, m] of this.members) if (id !== except) m.conn?.send(msg);
  }

  /** Close every connection. With `hostClosed`, participants are told the host shut AfterHours down. */
  closeAll(hostClosed = false) {
    for (const m of this.members.values()) {
      if (m.graceTimer) clearTimeout(m.graceTimer);
      if (hostClosed) m.conn?.send({ t: "error", code: "host_closed", message: "The host closed AfterHours, so this room has ended.", fatal: true });
      m.conn?.close(1001, "room closed");
    }
    for (const w of this.waiting.values()) w.conn.close(1001, "room closed");
  }
}
