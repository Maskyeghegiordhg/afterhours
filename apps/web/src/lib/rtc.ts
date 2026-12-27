"use client";
import { sortCodecs } from "./media";

/**
 * Full-mesh WebRTC for small rooms (2–6 people), using the "perfect negotiation"
 * pattern so either side can add or remove tracks at any time without glare.
 *
 * Every signal carries the sender's session id (sid). When a peer reloads the
 * page it gets a new sid, and the other side tears down the stale connection.
 */

export type TrackKey = "mic" | "cam" | "screenVideo" | "screenAudio";

interface LocalTrack {
  track: MediaStreamTrack;
  stream: MediaStream;
  maxBitrate?: number;
  maxFramerate?: number;
  degradation?: RTCDegradationPreference;
  codecOrder?: string[];
}

interface Signal {
  sid: string;
  hello?: boolean;
  /** Ask the peer to discard its connection to us and start over. */
  reset?: boolean;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit | null;
}

export interface LinkStats {
  rtt?: number;
  outKbps: number;
  inKbps: number;
  loss: number;
  inbound: { width?: number; height?: number; fps?: number; codec?: string }[];
  outbound: { width?: number; height?: number; fps?: number; codec?: string; limited?: string }[];
  relay: boolean;
}

class Link {
  pc: RTCPeerConnection;
  makingOffer = false;
  ignoreOffer = false;
  senders = new Map<TrackKey, RTCRtpSender>();
  remoteSid?: string;
  lastBytes = { out: 0, in: 0, lost: 0, recv: 0, at: 0 };

  constructor(
    readonly peerId: string,
    readonly polite: boolean,
    private mesh: Mesh,
  ) {
    this.pc = new RTCPeerConnection({ iceServers: mesh.iceServers, bundlePolicy: "max-bundle" });
    const pc = this.pc;
    pc.onnegotiationneeded = () => this.negotiate();
    this.armIceWatchdog();
    // Safety net: if a negotiation was swallowed by an offer collision, any
    // transceiver we want to send on is still un-negotiated once we're stable.
    pc.onsignalingstatechange = () => {
      if (pc.signalingState === "stable") setTimeout(() => this.renegotiateIfNeeded(), 50);
    };
    pc.onicecandidate = ({ candidate }) => (mesh.log.push("tx cand"), 0) || mesh.send(peerId, { sid: mesh.sid, candidate: candidate?.toJSON() ?? null });
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed") pc.restartIce();
    };
    pc.onconnectionstatechange = () => {
      mesh.events.onState(peerId, pc.connectionState);
      if (pc.connectionState === "connected") this.applyParams();
    };
    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      mesh.events.onTrack(peerId, stream);
      stream.onremovetrack = () => {
        if (stream.getTracks().length === 0) mesh.events.onRemoveStream(peerId, stream.id);
        else mesh.events.onTrack(peerId, stream);
      };
      ev.track.onunmute = () => mesh.events.onTrack(peerId, stream);
    };
  }

  private async negotiate() {
    const pc = this.pc;
    // Only offer from a stable state; otherwise an implicit setLocalDescription()
    // would produce an answer and the negotiation would be lost.
    if (this.makingOffer || pc.signalingState !== "stable") return;
    try {
      this.makingOffer = true;
      await pc.setLocalDescription();
      this.mesh.log.push(`neg ${pc.localDescription?.type}`);
      if (pc.localDescription?.type === "offer") this.mesh.send(this.peerId, { sid: this.mesh.sid, description: pc.localDescription.toJSON() });
    } catch (e) {
      console.warn("[rtc] negotiation failed", e);
    } finally {
      this.makingOffer = false;
    }
  }

  private renegotiateIfNeeded() {
    const pc = this.pc;
    if (pc.signalingState !== "stable" || pc.connectionState === "closed") return;
    const pending = pc.getTransceivers().some((t) => (t.currentDirection as string) !== "stopped" && t.sender.track && (t.currentDirection === null || t.currentDirection === "recvonly" || t.currentDirection === "inactive"));
    if (pending) this.negotiate();
  }

  /** Signals are applied strictly in order: a candidate must never race its description. */
  private chain: Promise<void> = Promise.resolve();
  handle(sig: Signal) {
    this.chain = this.chain.then(() => this.apply(sig)).catch((e) => console.warn("[rtc] signal error", e));
    return this.chain;
  }

  private async apply(sig: Signal) {
    const pc = this.pc;
    if (sig.description) {
      const offerCollision = sig.description.type === "offer" && (this.makingOffer || pc.signalingState !== "stable");
      this.ignoreOffer = !this.polite && offerCollision;
      this.mesh.log.push(`rx ${sig.description.type}${this.ignoreOffer ? " IGNORED" : ""}${offerCollision ? " collision" : ""} polite=${this.polite}`);
      if (this.ignoreOffer) return;
      await pc.setRemoteDescription(sig.description);
      await this.flushCandidates();
      this.armIceWatchdog();
      if (sig.description.type === "offer") {
        await pc.setLocalDescription();
        this.mesh.send(this.peerId, { sid: this.mesh.sid, description: pc.localDescription!.toJSON() });
      }
    } else if (sig.candidate !== undefined) {
      // Candidates can belong to an offer we ignored during a collision; the peer
      // reuses that ICE session after rolling back, so keep them and retry later.
      this.mesh.log.push(`rx cand ${pc.remoteDescription ? "" : "pending"}`);
      if (!pc.remoteDescription) return void this.pendingCandidates.push(sig.candidate);
      try {
        await pc.addIceCandidate(sig.candidate ?? undefined);
      } catch {
        this.pendingCandidates.push(sig.candidate);
      }
    }
  }

  private pendingCandidates: (RTCIceCandidateInit | null)[] = [];
  private async flushCandidates() {
    const list = this.pendingCandidates.splice(0);
    for (const c of list) await this.pc.addIceCandidate(c ?? undefined).catch(() => {});
  }

  /** If ICE never starts (all remote candidates lost), restart it with fresh credentials. */
  private iceWatchdog?: ReturnType<typeof setTimeout>;
  private restarts = 0;
  private armIceWatchdog() {
    clearTimeout(this.iceWatchdog);
    this.iceWatchdog = setTimeout(() => {
      const st = this.pc.iceConnectionState;
      if (this.pc.connectionState === "closed") return;
      // Nothing negotiated yet (no one is sending): nothing to repair.
      if (!this.pc.remoteDescription) return this.armIceWatchdog();
      if (st === "new" || st === "failed" || st === "disconnected") {
        this.mesh.log.push(`watchdog ice=${st} gathering=${this.pc.iceGatheringState} restarts=${this.restarts}`);
        // First try an ICE restart; if the connection is still wedged, rebuild it on both sides.
        if (this.restarts++ < 1 && this.pc.signalingState === "stable") {
          this.pc.restartIce();
          this.armIceWatchdog();
        } else if (!this.polite) this.mesh.rebuild(this.peerId);
        else this.armIceWatchdog();
      }
    }, 4000);
  }

  setTrack(key: TrackKey, local: LocalTrack | null) {
    const existing = this.senders.get(key);
    if (local && existing?.track && existing.track.kind === local.track.kind) {
      existing.replaceTrack(local.track).catch(() => {});
      this.applyParams();
      return;
    }
    if (existing) {
      try {
        this.pc.removeTrack(existing);
      } catch {
        /* closed */
      }
      this.senders.delete(key);
    }
    if (!local) return;
    const tr = this.pc.addTransceiver(local.track, {
      direction: "sendrecv",
      streams: [local.stream],
      sendEncodings: [
        local.track.kind === "audio"
          ? // Voice wins over video when the connection is tight.
            ({ maxBitrate: local.maxBitrate, priority: "high", networkPriority: "high" } as RTCRtpEncodingParameters)
          : { maxBitrate: local.maxBitrate, maxFramerate: local.maxFramerate },
      ],
    });
    if (local.codecOrder && local.track.kind === "video" && "setCodecPreferences" in tr) {
      const caps = RTCRtpReceiver.getCapabilities("video")?.codecs ?? [];
      try {
        tr.setCodecPreferences(sortCodecs(caps, local.codecOrder));
      } catch {
        /* Safari/Firefox may reject some orders */
      }
    }
    this.senders.set(key, tr.sender);
    this.applyParams();
  }

  /** Bitrate / framerate / degradation preference. Retried after connect, since some browsers need negotiated encodings. */
  applyParams() {
    for (const [key, sender] of this.senders) {
      const local = this.mesh.local.get(key);
      if (!local || !sender.track) continue;
      const p = sender.getParameters();
      if (!p.encodings?.length) continue;
      p.encodings[0]!.maxBitrate = local.maxBitrate;
      if (local.maxFramerate) p.encodings[0]!.maxFramerate = local.maxFramerate;
      if (local.degradation) (p as any).degradationPreference = local.degradation;
      sender.setParameters(p).catch(() => {});
    }
  }

  async stats(): Promise<LinkStats> {
    const report = await this.pc.getStats();
    let out = 0, inn = 0, lost = 0, recv = 0, rtt: number | undefined, relay = false;
    const codecs = new Map<string, string>();
    const inbound: LinkStats["inbound"] = [];
    const outbound: LinkStats["outbound"] = [];
    const pairs: any[] = [];
    const locals = new Map<string, any>();
    report.forEach((s: any) => {
      if (s.type === "codec") codecs.set(s.id, s.mimeType?.replace("video/", "").replace("audio/", ""));
    });
    report.forEach((s: any) => {
      if (s.type === "outbound-rtp") {
        out += s.bytesSent ?? 0;
        if (s.kind === "video") outbound.push({ width: s.frameWidth, height: s.frameHeight, fps: s.framesPerSecond, codec: codecs.get(s.codecId), limited: s.qualityLimitationReason });
      }
      if (s.type === "inbound-rtp") {
        inn += s.bytesReceived ?? 0;
        lost += s.packetsLost ?? 0;
        recv += s.packetsReceived ?? 0;
        if (s.kind === "video") inbound.push({ width: s.frameWidth, height: s.frameHeight, fps: s.framesPerSecond, codec: codecs.get(s.codecId) });
      }
      if (s.type === "candidate-pair" && s.nominated && s.state === "succeeded") pairs.push(s);
      if (s.type === "local-candidate") locals.set(s.id, s);
    });
    const pair = pairs[0];
    if (pair) {
      rtt = pair.currentRoundTripTime !== undefined ? pair.currentRoundTripTime * 1000 : undefined;
      relay = locals.get(pair.localCandidateId)?.candidateType === "relay";
    }
    const now = performance.now();
    const dt = this.lastBytes.at ? (now - this.lastBytes.at) / 1000 : 0;
    const res: LinkStats = {
      rtt,
      outKbps: dt ? ((out - this.lastBytes.out) * 8) / 1000 / dt : 0,
      inKbps: dt ? ((inn - this.lastBytes.in) * 8) / 1000 / dt : 0,
      loss: recv - this.lastBytes.recv > 0 ? Math.max(0, (lost - this.lastBytes.lost) / (recv - this.lastBytes.recv + lost - this.lastBytes.lost)) : 0,
      inbound,
      outbound,
      relay,
    };
    this.lastBytes = { out, in: inn, lost, recv, at: now };
    return res;
  }

  close() {
    clearTimeout(this.iceWatchdog);
    this.pc.getReceivers().forEach((r) => r.track?.stop());
    this.pc.close();
  }
}

export interface MeshEvents {
  onTrack(peerId: string, stream: MediaStream): void;
  onRemoveStream(peerId: string, streamId: string): void;
  onPeerReset(peerId: string): void;
  onState(peerId: string, state: RTCPeerConnectionState): void;
}

export class Mesh {
  readonly sid = crypto.randomUUID();
  links = new Map<string, Link>();
  local = new Map<TrackKey, LocalTrack>();
  /** Recent negotiation events, for diagnostics. */
  log: string[] = [];
  iceServers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302"] }];
  /** Resolves once the ICE server list (incl. TURN credentials) is known, so every connection uses it. */
  private readyResolve!: () => void;
  ready = new Promise<void>((r) => (this.readyResolve = r));
  setIceServers(servers: RTCIceServer[] | null) {
    if (servers) this.iceServers = servers;
    this.readyResolve();
  }

  constructor(
    private selfId: string,
    private sendSignal: (to: string, data: Signal) => void,
    readonly events: MeshEvents,
  ) {}

  setSelf(id: string) {
    this.selfId = id;
  }

  send(to: string, data: Signal) {
    this.sendSignal(to, data);
  }

  ensure(peerId: string): Link {
    let link = this.links.get(peerId);
    if (link) return link;
    // The peer with the larger id is "polite" and yields on offer collisions.
    link = new Link(peerId, this.selfId > peerId, this);
    this.links.set(peerId, link);
    for (const [key, local] of this.local) link.setTrack(key, local);
    this.send(peerId, { sid: this.sid, hello: true });
    return link;
  }

  async handleSignal(from: string, data: unknown) {
    const sig = data as Signal;
    if (!sig || typeof sig.sid !== "string") return;
    await this.ready;
    let link = this.links.get(from);
    if (link?.remoteSid && link.remoteSid !== sig.sid) {
      // The other side restarted (reload / new device session): start over.
      this.remove(from);
      this.events.onPeerReset(from);
      link = undefined;
    }
    if (link && sig.reset) {
      this.log.push("rx reset");
      this.remove(from);
      this.events.onPeerReset(from);
      link = undefined;
    }
    link ??= this.ensure(from);
    link.remoteSid = sig.sid;
    if (sig.hello || sig.reset) return;
    try {
      await link.handle(sig);
    } catch (e) {
      console.warn("[rtc] signal error", e);
    }
  }

  /** Tear down and recreate the connection to a peer, and ask them to do the same. */
  rebuild(peerId: string) {
    this.log.push("rebuild");
    this.remove(peerId);
    this.events.onPeerReset(peerId);
    this.send(peerId, { sid: this.sid, reset: true });
    this.ensure(peerId);
  }

  setLocal(key: TrackKey, local: LocalTrack | null) {
    if (local) this.local.set(key, local);
    else this.local.delete(key);
    for (const link of this.links.values()) link.setTrack(key, local);
  }

  updateParams(key: TrackKey, patch: Partial<LocalTrack>) {
    const l = this.local.get(key);
    if (!l) return;
    Object.assign(l, patch);
    for (const link of this.links.values()) link.applyParams();
  }

  remove(peerId: string) {
    this.links.get(peerId)?.close();
    this.links.delete(peerId);
  }

  /**
   * Remote speaking levels straight from the RTP receivers (0..1 linear amplitude).
   * No Web Audio involved, so nothing touches the microphone pipeline.
   */
  remoteAudioLevels(skip?: Set<string>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, link] of this.links) {
      let max = 0;
      for (const r of link.pc.getReceivers()) {
        if (r.track?.kind !== "audio" || skip?.has(r.track.id) || typeof r.getSynchronizationSources !== "function") continue;
        for (const src of r.getSynchronizationSources()) if (typeof src.audioLevel === "number") max = Math.max(max, src.audioLevel);
      }
      out[id] = max;
    }
    return out;
  }

  /** Our own outgoing mic level from the sender's media-source stats, or null if no connection yet. */
  async localAudioLevel(): Promise<number | null> {
    const link = [...this.links.values()].find((l) => l.senders.has("mic"));
    if (!link) return null;
    try {
      const report = await link.pc.getStats(link.senders.get("mic")!.track ?? undefined);
      let level: number | null = null;
      report.forEach((s: any) => {
        if (s.type === "media-source" && s.kind === "audio" && typeof s.audioLevel === "number") level = s.audioLevel;
      });
      return level;
    } catch {
      return null;
    }
  }

  async stats() {
    const out: Record<string, LinkStats> = {};
    await Promise.all([...this.links].map(async ([id, l]) => (out[id] = await l.stats().catch(() => ({ outKbps: 0, inKbps: 0, loss: 0, inbound: [], outbound: [], relay: false })))));
    return out;
  }

  close() {
    for (const id of [...this.links.keys()]) this.remove(id);
    this.local.clear();
  }
}
