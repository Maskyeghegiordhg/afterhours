"use client";
import type { ChatMessage, MediaSource, PeerInfo, PlaybackState, QueueItem, RoomSettings, ServerMsg, StreamKind } from "@afterhours/protocol";
import { signalUrl } from "./config";
import { Mesh, type LinkStats } from "./rtc";
import { SignalClient, type SignalStatus } from "./signal";
import {
  AUDIO_PROFILES,
  LevelMeter,
  amplitudeToMeter,
  capabilities,
  audioConstraints,
  effectivePreset,
  getScreen,
  preferredVideoCodecs,
  SHARE_MODES,
  stopStream,
  type ScreenPreset,
  type ShareMode,
} from "./media";
import { getPrefs, rememberRoom } from "./prefs";
import { desktop } from "./desktop";
import type { RemoteInput } from "@afterhours/protocol";

export interface Reaction {
  key: number;
  emoji: string;
  from: string;
  x: number;
}

export interface Toast {
  key: number;
  text: string;
  tone?: "info" | "warn" | "error";
}

export interface SessionState {
  phase: "connecting" | "waiting" | "joined" | "error" | "left";
  error?: { code: string; message?: string };
  signal: SignalStatus;
  selfId: string;
  isHost: boolean;
  settings: RoomSettings | null;
  peers: Record<string, PeerInfo>;
  /** peerId → streamId → stream. `streamsVersion` bumps when tracks change inside a stream. */
  remote: Record<string, Record<string, MediaStream>>;
  streamsVersion: number;
  links: Record<string, RTCPeerConnectionState>;
  chat: ChatMessage[];
  typing: Record<string, number>;
  playback: PlaybackState | null;
  queue: QueueItem[];
  waitingList: { id: string; name: string }[];
  mic: boolean;
  cam: boolean;
  deafened: boolean;
  screen: { stream: MediaStream; preset: ScreenPreset; mode: ShareMode; fromFile?: boolean; browser?: boolean } | null;
  /** Host lets friends click/scroll/type in the shared browser */
  browserControl: boolean;
  camStream: MediaStream | null;
  speaking: Record<string, boolean>;
  reactions: Reaction[];
  toasts: Toast[];
  stats: Record<string, LinkStats>;
  rtt: number;
  unread: number;
}

const initial = (): SessionState => ({
  phase: "connecting",
  signal: "connecting",
  selfId: "",
  isHost: false,
  settings: null,
  peers: {},
  remote: {},
  streamsVersion: 0,
  links: {},
  chat: [],
  typing: {},
  playback: null,
  queue: [],
  waitingList: [],
  mic: false,
  cam: false,
  deafened: false,
  screen: null,
  browserControl: false,
  camStream: null,
  speaking: {},
  reactions: [],
  toasts: [],
  stats: {},
  rtt: 0,
  unread: 0,
});

export interface JoinOptions {
  roomId: string;
  name: string;
  password?: string;
  hostKey?: string;
  /** Tracks already acquired in the lobby (so we don't prompt twice). */
  micTrack?: MediaStreamTrack | null;
  camTrack?: MediaStreamTrack | null;
  micOn: boolean;
  camOn: boolean;
}

export class Session {
  state: SessionState = initial();
  private listeners = new Set<() => void>();
  readonly signal: SignalClient;
  readonly mesh: Mesh;
  private resumeToken?: string;
  /** Only used for our own mic before anyone else is connected, and never on Safari/iOS. */
  private selfMeter: LevelMeter | null = null;
  private selfLevel = 0;
  /** Audio levels live outside the main state so they don't re-render the whole room 10×/s. */
  levels: Record<string, number> = {};
  private levelListeners = new Set<() => void>();
  subscribeLevels = (fn: () => void) => {
    this.levelListeners.add(fn);
    return () => this.levelListeners.delete(fn);
  };
  private meterTimer?: ReturnType<typeof setInterval>;
  private selfLevelTimer?: ReturnType<typeof setInterval>;
  private statsTimer?: ReturnType<typeof setInterval>;
  private speakingHold = new Map<string, number>();
  private camStream = new MediaStream();
  private micTrack: MediaStreamTrack | null = null;
  private camTrack: MediaStreamTrack | null = null;
  private pttHeld = false;
  private seq = 0;
  chatOpen = false;
  /** Recent media events, for diagnostics. */
  debug: string[] = [];

  constructor(readonly opts: JoinOptions) {
    try {
      this.resumeToken = sessionStorage.getItem(`ah.resume.${opts.roomId}`) ?? undefined;
    } catch {
      /* */
    }
    this.signal = new SignalClient(() => ({
      t: "join",
      roomId: opts.roomId,
      name: opts.name,
      avatar: getPrefs().avatar || undefined,
      password: opts.password || undefined,
      hostKey: opts.hostKey,
      resumeToken: this.resumeToken,
    }));
    this.mesh = new Mesh("", (to, data) => this.signal.send({ t: "signal", to, data }), {
      onTrack: (peerId, stream) => {
        this.debug.push(`track ${peerId} ${stream.id} ${stream.getTracks().length}`);
        const remote = { ...this.state.remote, [peerId]: { ...this.state.remote[peerId], [stream.id]: stream } };
        this.set({ remote, streamsVersion: this.state.streamsVersion + 1 });
      },
      onRemoveStream: (peerId, streamId) => {
        this.debug.push(`remove ${peerId} ${streamId}`);
        const mine = { ...this.state.remote[peerId] };
        delete mine[streamId];
        this.set({ remote: { ...this.state.remote, [peerId]: mine }, streamsVersion: this.state.streamsVersion + 1 });
      },
      onPeerReset: (peerId) => (this.debug.push(`reset ${peerId}`), this.dropRemote(peerId)),
      onState: (peerId, s) => this.set({ links: { ...this.state.links, [peerId]: s } }),
    });
    this.micTrack = opts.micTrack ?? null;
    this.camTrack = opts.camTrack ?? null;
  }

  /* ---------------- store ---------------- */
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  private set(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  /** Native notification when the window isn't visible (desktop app, or a browser that already granted it). */
  notify(text: string) {
    try {
      if (typeof document !== "undefined" && document.visibilityState === "hidden" && "Notification" in window && Notification.permission === "granted") {
        new Notification(this.state.settings?.name ?? "AfterHours", { body: text, silent: false });
      }
    } catch {
      /* notifications unavailable */
    }
  }

  toast(text: string, tone: Toast["tone"] = "info") {
    const t = { key: ++this.seq, text, tone };
    this.set({ toasts: [...this.state.toasts, t].slice(-4) });
    setTimeout(() => this.set({ toasts: this.state.toasts.filter((x) => x.key !== t.key) }), 4200);
  }

  /* ---------------- lifecycle ---------------- */

  start() {
    // Exposed for diagnostics and automated tests only; holds no secrets beyond what the page already has.
    (window as any).__ahSession = this;
    this.signal.onStatus((s) => this.set({ signal: s }));
    this.signal.on((m) => this.onServer(m));
    this.signal.connect();

    // Local media from the lobby
    if (this.micTrack) {
      this.camStream.addTrack(this.micTrack);
      this.micTrack.enabled = this.opts.micOn && !getPrefs().pushToTalk;
      this.meterSelf();
    }
    if (this.camTrack && this.opts.camOn) this.camStream.addTrack(this.camTrack);
    else this.camTrack?.stop();
    this.set({ mic: !!this.micTrack && this.opts.micOn, cam: !!this.camTrack && this.opts.camOn, camStream: this.camStream });
    this.publishCamStream();

    this.meterTimer = setInterval(() => this.tickMeters(), 120);
    this.selfLevelTimer = setInterval(async () => {
      const l = await this.mesh.localAudioLevel();
      if (l !== null) this.selfLevel = amplitudeToMeter(l);
      else this.selfLevel = this.selfMeter ? this.selfMeter.level() : 0;
    }, 200);
    this.statsTimer = setInterval(async () => {
      // keep diagnostic logs bounded
      if (this.debug.length > 100) this.debug.splice(0, this.debug.length - 100);
      if (this.mesh.log.length > 200) this.mesh.log.splice(0, this.mesh.log.length - 200);
      const stats = await this.mesh.stats();
      this.set({ stats, rtt: this.signal.rtt });
    }, 2000);

    const onHide = () => {
      // Save battery: stop sending our camera while the app is in the background on mobile.
      if (document.visibilityState === "hidden" && /Mobi/.test(navigator.userAgent) && this.camTrack) this.camTrack.enabled = false;
      if (document.visibilityState === "visible" && this.camTrack) this.camTrack.enabled = this.state.cam;
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", this.leave);
    const d = desktop();
    if (d) {
      this.offTray = d.onTray((a) => a === "toggle-mic" && this.toggleMic());
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    }
  }
  private offTray?: () => void;

  leave = () => {
    if (this.state.phase === "left") return;
    this.signal.send({ t: "leave" });
    this.destroy();
    this.set({ phase: "left" });
  };

  /** Release every device and connection. */
  destroy() {
    this.offTray?.();
    desktop()?.setRoomState({ inRoom: false });
    if (this.state.screen?.browser) desktop()?.browser({ action: "close" });
    clearInterval(this.meterTimer);
    clearInterval(this.selfLevelTimer);
    clearInterval(this.statsTimer);
    this.signal.close();
    this.mesh.close();
    stopStream(this.camStream);
    this.micTrack?.stop();
    this.camTrack?.stop();
    stopStream(this.state.screen?.stream);
    this.selfMeter?.dispose();
    this.selfMeter = null;
    window.removeEventListener("pagehide", this.leave);
  }

  /* ---------------- server messages ---------------- */

  private onServer(m: ServerMsg) {
    switch (m.t) {
      case "joined": {
        this.resumeToken = m.resumeToken;
        try {
          sessionStorage.setItem(`ah.resume.${this.opts.roomId}`, m.resumeToken);
        } catch {
          /* */
        }
        this.mesh.setSelf(m.you);
        const peers = Object.fromEntries(m.peers.map((p) => [p.id, p]));
        const me = peers[m.you];
        this.set({
          phase: "joined",
          selfId: m.you,
          isHost: !!me?.isHost,
          settings: m.settings,
          peers,
          chat: m.chat,
          playback: m.playback,
          queue: m.queue,
        });
        rememberRoom({ roomId: this.opts.roomId, name: m.settings.name, ...(this.opts.hostKey ? { hostKey: this.opts.hostKey } : {}) });
        this.fetchIce().then(() => {
          for (const p of m.peers) if (p.id !== m.you && p.connected) this.mesh.ensure(p.id);
        });
        this.announceMedia();
        desktop()?.setRoomState({ inRoom: true, inviteUrl: undefined });
        return;
      }
      case "waiting":
        this.set({ phase: "waiting" });
        return;
      case "error":
        if (m.fatal || m.code === "bad_password") {
          this.set({ phase: "error", error: { code: m.code, message: m.message } });
          if (m.fatal) this.destroy();
        } else if (m.code !== "invalid") this.toast(m.message ?? "Something went wrong.", "warn");
        return;
      case "peer-join":
        this.set({ peers: { ...this.state.peers, [m.peer.id]: m.peer } });
        this.mesh.ensure(m.peer.id);
        this.toast(`${m.peer.name} joined`);
        this.notify(`${m.peer.name} joined the room`);
        return;
      case "peer-update": {
        const prev = this.state.peers[m.peer.id];
        this.set({ peers: { ...this.state.peers, [m.peer.id]: m.peer } });
        if (m.peer.id === this.state.selfId) {
          if (m.peer.isHost && !this.state.isHost) this.toast("You're the host now");
          this.set({ isHost: m.peer.isHost });
        } else if (prev && !prev.connected && m.peer.connected) {
          this.mesh.ensure(m.peer.id);
        } else if (!m.peer.connected) {
          this.mesh.remove(m.peer.id);
          this.dropRemote(m.peer.id);
        }
        return;
      }
      case "peer-leave": {
        const peers = { ...this.state.peers };
        delete peers[m.id];
        this.mesh.remove(m.id);
        this.dropRemote(m.id);
        this.set({ peers });
        return;
      }
      case "signal":
        this.mesh.handleSignal(m.from, m.data);
        return;
      case "settings":
        this.set({ settings: m.settings });
        return;
      case "waiting-list":
        if (m.waiting.length > this.state.waitingList.length) {
          this.toast(`${m.waiting.at(-1)!.name} is waiting to join`);
          this.notify(`${m.waiting.at(-1)!.name} is waiting to join`);
        }
        this.set({ waitingList: m.waiting });
        return;
      case "chat": {
        const me = this.state.peers[this.state.selfId]?.name;
        if (!m.message.system && m.message.from !== this.state.selfId && (!this.chatOpen || document.visibilityState === "hidden")) {
          if (me && new RegExp(`@${me.split(/\s/)[0]}`, "i").test(m.message.text)) this.notify(`${m.message.fromName} mentioned you: ${m.message.text.slice(0, 80)}`);
          else if (document.visibilityState === "hidden") this.notify(`${m.message.fromName}: ${m.message.text.slice(0, 80)}`);
        }
        this.set({ chat: [...this.state.chat, m.message].slice(-300), unread: this.chatOpen || m.message.system ? this.state.unread : this.state.unread + 1 });
        return;
      }
      case "remote-input":
        // A friend clicked/typed on the browser we share. Only applied while we allow it.
        if (this.state.screen?.browser && this.state.browserControl) desktop()?.remoteInput(m.input);
        return;
      case "chat-update":
        this.set({ chat: this.state.chat.map((c) => (c.id === m.message.id ? m.message : c)) });
        return;
      case "typing": {
        const typing = { ...this.state.typing };
        if (m.typing) typing[m.id] = Date.now();
        else delete typing[m.id];
        this.set({ typing });
        return;
      }
      case "reaction": {
        const r = { key: ++this.seq, emoji: m.emoji, from: m.from, x: 0.08 + Math.random() * 0.3 };
        this.set({ reactions: [...this.state.reactions, r].slice(-24) });
        setTimeout(() => this.set({ reactions: this.state.reactions.filter((x) => x.key !== r.key) }), 2600);
        return;
      }
      case "playback":
        this.set({ playback: m.playback });
        return;
      case "queue":
        this.set({ queue: m.queue });
        return;
    }
  }

  private async fetchIce() {
    let servers: RTCIceServer[] | null = null;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4000);
      const r = await fetch(`${signalUrl()}/ice?token=${encodeURIComponent(this.resumeToken ?? "")}`, { signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) servers = (await r.json()).iceServers;
    } catch {
      /* keep defaults */
    }
    this.mesh.setIceServers(servers);
  }

  private dropRemote(peerId: string) {
    this.debug.push(`drop ${peerId}`);
    const remote = { ...this.state.remote };
    delete remote[peerId];
    this.set({ remote, streamsVersion: this.state.streamsVersion + 1 });
  }

  /* ---------------- local media ---------------- */

  private streamsMap(): Record<string, StreamKind> {
    const map: Record<string, StreamKind> = { [this.camStream.id]: "camera" };
    if (this.state.screen) map[this.state.screen.stream.id] = "screen";
    return map;
  }

  private announceMedia() {
    this.signal.send({
      t: "media",
      mic: this.state.mic,
      cam: this.state.cam,
      screen: !!this.state.screen,
      streams: this.streamsMap(),
      browserControl: !!this.state.screen?.browser && this.state.browserControl,
    });
  }

  private publishCamStream() {
    const profile = AUDIO_PROFILES[getPrefs().audioProfile];
    this.mesh.setLocal("mic", this.micTrack ? { track: this.micTrack, stream: this.camStream, maxBitrate: profile.bitrate } : null);
    this.mesh.setLocal(
      "cam",
      this.camTrack && this.state.cam ? { track: this.camTrack, stream: this.camStream, maxBitrate: 1_500_000, degradation: "balanced" } : null,
    );
  }

  async toggleMic() {
    if (!this.micTrack) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(getPrefs().audioProfile, getPrefs().micId) });
        this.micTrack = s.getAudioTracks()[0]!;
        this.camStream.addTrack(this.micTrack);
        this.meterSelf();
        this.set({ mic: true });
        this.publishCamStream();
        this.announceMedia();
      } catch {
        this.toast("Microphone permission was blocked. Allow it in your browser's site settings.", "error");
      }
      return;
    }
    const on = !this.state.mic;
    this.micTrack.enabled = on && !getPrefs().pushToTalk;
    this.set({ mic: on, deafened: on ? false : this.state.deafened });
    this.announceMedia();
  }

  setPushToTalk(held: boolean) {
    if (!getPrefs().pushToTalk || !this.micTrack) return;
    this.pttHeld = held;
    this.micTrack.enabled = held;
    if (this.state.mic !== held) {
      this.set({ mic: held });
      this.announceMedia();
    }
  }

  toggleDeafen() {
    const deafened = !this.state.deafened;
    if (deafened && this.micTrack) this.micTrack.enabled = false;
    if (!deafened && this.micTrack) this.micTrack.enabled = this.state.mic;
    this.set({ deafened, mic: deafened ? false : this.state.mic });
    this.announceMedia();
  }

  async toggleCam() {
    if (this.state.cam) {
      if (this.camTrack) {
        this.camStream.removeTrack(this.camTrack);
        this.camTrack.stop(); // release the camera, light goes off
        this.camTrack = null;
      }
      this.set({ cam: false, camStream: this.camStream });
      this.publishCamStream();
      this.announceMedia();
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: getPrefs().camId ? { ideal: getPrefs().camId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      });
      this.camTrack = s.getVideoTracks()[0]!;
      this.camStream.addTrack(this.camTrack);
      this.set({ cam: true, camStream: this.camStream });
      this.publishCamStream();
      this.announceMedia();
    } catch {
      this.toast("Camera permission was blocked. Allow it in your browser's site settings.", "error");
    }
  }

  async switchCamera(deviceId?: string, facing?: "user" | "environment") {
    if (!this.state.cam) return;
    const s = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: deviceId ? { exact: deviceId } : undefined, facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    const track = s.getVideoTracks()[0]!;
    if (this.camTrack) {
      this.camStream.removeTrack(this.camTrack);
      this.camTrack.stop();
    }
    this.camTrack = track;
    this.camStream.addTrack(track);
    this.mesh.setLocal("cam", { track, stream: this.camStream, maxBitrate: 1_500_000, degradation: "balanced" });
    this.set({ camStream: this.camStream, streamsVersion: this.state.streamsVersion + 1 });
  }

  async switchMic(deviceId: string) {
    const s = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(getPrefs().audioProfile, deviceId) });
    const track = s.getAudioTracks()[0]!;
    track.enabled = this.state.mic;
    if (this.micTrack) {
      this.camStream.removeTrack(this.micTrack);
      this.micTrack.stop();
    }
    this.micTrack = track;
    this.camStream.addTrack(track);
    this.meterSelf();
    this.publishCamStream();
  }

  async startScreen(preset: ScreenPreset, mode: ShareMode, audio: boolean, existing?: MediaStream, browser = false) {
    let stream: MediaStream;
    try {
      // In the desktop app the next capture request is answered with the shared browser itself.
      if (browser) await desktop()?.browser({ action: "capture-next" });
      stream = existing ?? (await getScreen(preset, mode, audio));
    } catch (e: any) {
      if (e?.name !== "NotAllowedError" && e?.name !== "AbortError") this.toast("Screen sharing isn't available here.", "error");
      return;
    }
    this.stopScreen(false);
    const video = stream.getVideoTracks()[0];
    if (!video) return;
    video.addEventListener("ended", () => this.stopScreen());
    this.set({ screen: { stream, preset, mode, fromFile: !!existing, browser } });
    await this.applyScreen(preset, mode);
    const a = stream.getAudioTracks()[0];
    this.mesh.setLocal("screenAudio", a ? { track: a, stream, maxBitrate: 128_000 } : null);
    this.announceMedia();
  }

  private async applyScreen(preset: ScreenPreset, mode: ShareMode) {
    const s = this.state.screen;
    if (!s) return;
    const video = s.stream.getVideoTracks()[0]!;
    const p = effectivePreset(preset, mode);
    (video as any).contentHint = SHARE_MODES[mode].contentHint;
    if (!s.fromFile) {
      await video
        .applyConstraints({ width: { ideal: p.width }, height: { ideal: p.height }, frameRate: { ideal: p.fps, max: p.fps } })
        .catch(() => {});
    }
    const codecOrder = await preferredVideoCodecs(mode, p.width, p.height, p.fps);
    // In a mesh every viewer receives a separate encode, so the uplink cost scales with viewers.
    this.mesh.setLocal("screenVideo", {
      track: video,
      stream: s.stream,
      maxBitrate: p.kbps * 1000,
      maxFramerate: p.fps,
      degradation: SHARE_MODES[mode].degradation,
      codecOrder,
    });
  }

  async setScreenQuality(preset: ScreenPreset, mode: ShareMode) {
    if (!this.state.screen) return;
    this.set({ screen: { ...this.state.screen, preset, mode } });
    const s = this.state.screen!;
    const video = s.stream.getVideoTracks()[0]!;
    const p = effectivePreset(preset, mode);
    (video as any).contentHint = SHARE_MODES[mode].contentHint;
    if (!s.fromFile) await video.applyConstraints({ width: { ideal: p.width }, height: { ideal: p.height }, frameRate: { ideal: p.fps, max: p.fps } }).catch(() => {});
    this.mesh.updateParams("screenVideo", { maxBitrate: p.kbps * 1000, maxFramerate: p.fps, degradation: SHARE_MODES[mode].degradation });
  }

  stopScreen(announce = true) {
    const s = this.state.screen;
    if (!s) return;
    if (!s.fromFile) stopStream(s.stream);
    this.mesh.setLocal("screenVideo", null);
    this.mesh.setLocal("screenAudio", null);
    this.set({ screen: null, browserControl: false });
    if (announce) this.announceMedia();
  }

  setBrowserControl(on: boolean) {
    this.set({ browserControl: on });
    this.announceMedia();
  }

  sendRemoteInput(to: string, input: RemoteInput) {
    this.signal.send({ t: "remote-input", to, input });
  }

  /* ---------------- audio meters ---------------- */

  /**
   * Local meter via Web Audio only where it's safe (not Safari/iOS, where tapping the
   * live mic with an AudioContext can make the transmitted voice robotic).
   * Once connected we read our level from WebRTC stats instead.
   */
  private meterSelf() {
    this.selfMeter?.dispose();
    this.selfMeter = null;
    const c = capabilities();
    if (!this.micTrack || c.isSafari || c.isIOS) return;
    try {
      this.selfMeter = new LevelMeter(new MediaStream([this.micTrack]));
    } catch {
      /* AudioContext unavailable */
    }
  }

  private tickMeters() {
    const now = performance.now();
    const levels: Record<string, number> = {};
    // A shared film's soundtrack isn't its owner talking.
    const films = new Set<string>();
    for (const [pid, streams] of Object.entries(this.state.remote))
      for (const s of Object.values(streams)) if (this.state.peers[pid]?.streams[s.id] === "screen") s.getAudioTracks().forEach((t) => films.add(t.id));
    for (const [pid, a] of Object.entries(this.mesh.remoteAudioLevels(films))) levels[pid] = amplitudeToMeter(a);
    if (this.state.selfId) levels[this.state.selfId] = this.state.mic ? this.selfLevel : 0;
    for (const [pid, l] of Object.entries(levels)) if (l > 0.28) this.speakingHold.set(pid, now);
    const speaking: Record<string, boolean> = {};
    for (const [pid, at] of this.speakingHold) if (now - at < 450) speaking[pid] = true;
    let changed = false;
    for (const k of new Set([...Object.keys(speaking), ...Object.keys(this.state.speaking)])) if (!!speaking[k] !== !!this.state.speaking[k]) changed = true;
    if (changed) this.set({ speaking });
    this.levels = levels;
    this.levelListeners.forEach((l) => l());
  }

  /* ---------------- chat, reactions ---------------- */

  sendChat(text: string, replyTo?: string) {
    this.signal.send({ t: "chat", text, replyTo });
  }
  editChat(id: string, text: string) {
    this.signal.send({ t: "chat-edit", id, text });
  }
  deleteChat(id: string) {
    this.signal.send({ t: "chat-delete", id });
  }
  reactChat(id: string, emoji: string) {
    this.signal.send({ t: "chat-react", id, emoji });
  }
  pinChat(id: string, pinned: boolean) {
    this.signal.send({ t: "chat-pin", id, pinned });
  }
  setTyping(typing: boolean) {
    this.signal.send({ t: "typing", typing });
  }
  setChatOpen(open: boolean) {
    this.chatOpen = open;
    if (open) this.set({ unread: 0 });
  }
  react(emoji: (typeof import("@afterhours/protocol").ReactionEmojis)[number]) {
    this.signal.send({ t: "reaction", emoji });
  }

  /* ---------------- playback ---------------- */

  load(source: MediaSource) {
    this.signal.send({ t: "pb-load", source });
  }
  enqueue(source: MediaSource) {
    this.signal.send({ t: "q-add", source });
  }
  play(position: number) {
    this.signal.send({ t: "pb-play", position });
  }
  pause(position: number) {
    this.signal.send({ t: "pb-pause", position });
  }
  seek(position: number) {
    this.signal.send({ t: "pb-seek", position });
  }
  rate(rate: number) {
    this.signal.send({ t: "pb-rate", rate });
  }
  ended() {
    this.signal.send({ t: "pb-ended" });
  }
  autoplay(on: boolean) {
    this.signal.send({ t: "pb-autoplay", autoplay: on });
  }
  next() {
    this.signal.send({ t: "q-next" });
  }
  vote(id: string) {
    this.signal.send({ t: "q-vote", id });
  }
  removeQueued(id: string) {
    this.signal.send({ t: "q-remove", id });
  }
  moveQueued(id: string, to: number) {
    this.signal.send({ t: "q-move", id, to });
  }

  /* ---------------- host ---------------- */
  admit(id: string) {
    this.signal.send({ t: "host-admit", peerId: id });
  }
  rejectWaiting(id: string) {
    this.signal.send({ t: "host-reject", peerId: id });
  }
  kick(id: string) {
    this.signal.send({ t: "host-kick", peerId: id });
  }
  transfer(id: string) {
    this.signal.send({ t: "host-transfer", peerId: id });
  }
  updateSettings(patch: { name?: string; locked?: boolean; waitingRoom?: boolean; everyoneControlsPlayback?: boolean }) {
    this.signal.send({ t: "host-settings", ...patch });
  }

  canControl() {
    return this.state.isHost || !!this.state.settings?.everyoneControlsPlayback;
  }
}
