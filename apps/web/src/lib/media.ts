"use client";
import type { AudioProfile } from "./prefs";

/* ------------------------------------------------------------------ */
/* Capability detection                                               */
/* ------------------------------------------------------------------ */

export function capabilities() {
  const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Mac") && typeof document !== "undefined" && "ontouchend" in document);
  const isFirefox = /Firefox\//.test(ua);
  const isSafari = /^((?!chrome|android).)*safari/i.test(ua);
  return {
    webrtc: typeof RTCPeerConnection !== "undefined",
    camera: !!md?.getUserMedia,
    // iOS Safari has no getDisplayMedia; screen broadcast needs a native ReplayKit app.
    screenShare: !!md && "getDisplayMedia" in md && !isIOS,
    // Tab/system audio capture is Chromium-only (and system audio Windows/ChromeOS only).
    systemAudio: !isFirefox && !isSafari && !isIOS,
    pip: typeof document !== "undefined" && "pictureInPictureEnabled" in document && (document as any).pictureInPictureEnabled,
    captureStream: typeof HTMLVideoElement !== "undefined" && ("captureStream" in HTMLVideoElement.prototype || "mozCaptureStream" in HTMLVideoElement.prototype),
    isIOS,
    isSafari,
    isFirefox,
  };
}

/* ------------------------------------------------------------------ */
/* Audio                                                              */
/* ------------------------------------------------------------------ */

export const AUDIO_PROFILES: Record<AudioProfile, { label: string; hint: string; bitrate: number }> = {
  natural: { label: "Natural voice", hint: "Balanced processing for everyday talk", bitrate: 64_000 },
  strong: { label: "Strong noise suppression", hint: "Fans, keyboards, busy rooms", bitrate: 48_000 },
  music: { label: "Music mode", hint: "No processing. Use headphones", bitrate: 128_000 },
  low: { label: "Low bandwidth", hint: "Mobile data or weak Wi-Fi", bitrate: 24_000 },
  studio: { label: "Studio", hint: "Raw signal from a good mic, at a high bitrate", bitrate: 192_000 },
};

export function audioConstraints(profile: AudioProfile, deviceId?: string): MediaTrackConstraints {
  const supported = navigator.mediaDevices.getSupportedConstraints() as Record<string, boolean>;
  const processed = profile === "natural" || profile === "strong" || profile === "low";
  const c: MediaTrackConstraints & Record<string, unknown> = {
    deviceId: deviceId ? { ideal: deviceId } : undefined,
    echoCancellation: processed,
    noiseSuppression: processed,
    autoGainControl: processed,
  };
  // Safari (and every iOS browser) degrades capture when asked for a specific
  // channel count or sample rate, so only request those elsewhere.
  if (!capabilities().isSafari && !capabilities().isIOS) {
    c.channelCount = { ideal: profile === "music" || profile === "studio" ? 2 : 1 };
    c.sampleRate = { ideal: 48_000 };
  }
  if (profile === "strong" && supported.voiceIsolation) c.voiceIsolation = true;
  return c;
}

/* ------------------------------------------------------------------ */
/* Screen-share presets and optimisation profiles                     */
/* ------------------------------------------------------------------ */

export type ScreenPreset = "480p30" | "720p30" | "720p60" | "1080p30" | "1080p60" | "1440p60" | "2160p30" | "2160p60";
export type ShareMode = "movie" | "gaming" | "presentation" | "low";

export const SCREEN_PRESETS: Record<ScreenPreset, { label: string; width: number; height: number; fps: number; kbps: number }> = {
  "480p30": { label: "480p · 30", width: 854, height: 480, fps: 30, kbps: 1_200 },
  "720p30": { label: "720p · 30", width: 1280, height: 720, fps: 30, kbps: 2_500 },
  "720p60": { label: "720p · 60", width: 1280, height: 720, fps: 60, kbps: 4_000 },
  "1080p30": { label: "1080p · 30", width: 1920, height: 1080, fps: 30, kbps: 4_500 },
  "1080p60": { label: "1080p · 60", width: 1920, height: 1080, fps: 60, kbps: 8_000 },
  "1440p60": { label: "1440p · 60", width: 2560, height: 1440, fps: 60, kbps: 14_000 },
  "2160p30": { label: "4K · 30", width: 3840, height: 2160, fps: 30, kbps: 16_000 },
  "2160p60": { label: "4K · 60", width: 3840, height: 2160, fps: 60, kbps: 25_000 },
};

export const SHARE_MODES: Record<
  ShareMode,
  { label: string; hint: string; contentHint: string; degradation: RTCDegradationPreference; fpsCap?: number; kbpsScale: number; maxPreset?: ScreenPreset }
> = {
  movie: { label: "Movie", hint: "Image quality and steady playback", contentHint: "motion", degradation: "balanced", kbpsScale: 1.15 },
  gaming: { label: "Gaming", hint: "Frame rate and low latency first", contentHint: "motion", degradation: "maintain-framerate", kbpsScale: 1 },
  presentation: { label: "Presentation", hint: "Sharp text, lower frame rate", contentHint: "detail", degradation: "maintain-resolution", fpsCap: 15, kbpsScale: 0.6 },
  low: { label: "Low bandwidth", hint: "Usable on weak connections", contentHint: "motion", degradation: "balanced", fpsCap: 20, kbpsScale: 0.5, maxPreset: "720p30" },
};

export function effectivePreset(preset: ScreenPreset, mode: ShareMode) {
  const m = SHARE_MODES[mode];
  const p = SCREEN_PRESETS[m.maxPreset && SCREEN_PRESETS[preset].height > SCREEN_PRESETS[m.maxPreset].height ? m.maxPreset : preset];
  return { ...p, fps: Math.min(p.fps, m.fpsCap ?? p.fps), kbps: Math.round(p.kbps * m.kbpsScale) };
}

/**
 * Codec order for a given mode. AV1/VP9 are only preferred when the browser
 * reports power-efficient (hardware) encoding for them; otherwise H.264/VP8,
 * which are hardware-accelerated almost everywhere. Never force an expensive codec.
 */
export async function preferredVideoCodecs(mode: ShareMode, width: number, height: number, fps: number): Promise<string[]> {
  const candidates = ["video/AV1", "video/VP9", "video/H264", "video/VP8"];
  const efficient: string[] = [];
  const mc = (navigator as any).mediaCapabilities;
  if (mc?.encodingInfo) {
    for (const contentType of candidates) {
      try {
        const info = await mc.encodingInfo({ type: "webrtc", video: { contentType, width, height, framerate: fps, bitrate: 4_000_000 } });
        if (info.supported && info.powerEfficient) efficient.push(contentType);
      } catch {
        /* unsupported query */
      }
    }
  }
  const base = mode === "presentation" ? ["video/VP9", "video/AV1", "video/H264", "video/VP8"] : ["video/H264", "video/VP8", "video/VP9", "video/AV1"];
  // power-efficient codecs first, in compression order
  const ordered = [...candidates.filter((c) => efficient.includes(c)), ...base.filter((c) => !efficient.includes(c))];
  return ordered;
}

export function sortCodecs(codecs: RTCRtpCodec[], order: string[]): RTCRtpCodec[] {
  const rank = (c: RTCRtpCodec) => {
    const i = order.indexOf(c.mimeType);
    return i === -1 ? 99 : i;
  };
  return [...codecs].sort((a, b) => rank(a) - rank(b));
}

export async function getScreen(preset: ScreenPreset, mode: ShareMode, withAudio: boolean): Promise<MediaStream> {
  const p = effectivePreset(preset, mode);
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { ideal: p.width }, height: { ideal: p.height }, frameRate: { ideal: p.fps, max: p.fps } },
    audio: withAudio
      ? ({ echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false } as MediaTrackConstraints)
      : false,
    // Chromium hints: offer tabs/windows/screens, allow system audio.
    ...({ selfBrowserSurface: "exclude", systemAudio: "include", surfaceSwitching: "include" } as object),
  });
  const v = stream.getVideoTracks()[0];
  if (v) (v as any).contentHint = SHARE_MODES[mode].contentHint;
  return stream;
}

/* ------------------------------------------------------------------ */
/* Level metering & speaking detection                                */
/* ------------------------------------------------------------------ */

let ctx: AudioContext | null = null;
export function audioContext() {
  if (!ctx) ctx = new AudioContext({ latencyHint: "interactive" });
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/** Linear amplitude (0..1, as WebRTC reports audioLevel) to the 0..1 meter scale used in the UI. */
export function amplitudeToMeter(a: number) {
  const db = 20 * Math.log10(a + 1e-8);
  return Math.max(0, Math.min(1, (db + 60) / 50));
}

/** Release the shared AudioContext (used after the lobby mic test on Safari/iOS). */
export function closeAudioContext() {
  ctx?.close().catch(() => {});
  ctx = null;
}

export class LevelMeter {
  private analyser: AnalyserNode;
  private src: MediaStreamAudioSourceNode;
  private buf: Float32Array<ArrayBuffer>;
  constructor(stream: MediaStream) {
    const ac = audioContext();
    this.src = ac.createMediaStreamSource(stream);
    this.analyser = ac.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.4;
    this.buf = new Float32Array(this.analyser.fftSize) as Float32Array<ArrayBuffer>;
    this.src.connect(this.analyser);
  }
  /** 0..1, perceptual-ish */
  level() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i]! * this.buf[i]!;
    const rms = Math.sqrt(sum / this.buf.length);
    const db = 20 * Math.log10(rms + 1e-8);
    return Math.max(0, Math.min(1, (db + 60) / 50));
  }
  dispose() {
    try {
      this.src.disconnect();
    } catch {
      /* */
    }
  }
}

/* ------------------------------------------------------------------ */
/* Local file fingerprint (same file on every device)                 */
/* ------------------------------------------------------------------ */

export async function fingerprintFile(file: File): Promise<string> {
  const CHUNK = 2 * 1024 * 1024;
  const head = await file.slice(0, CHUNK).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - CHUNK)).arrayBuffer();
  const sizeBytes = new TextEncoder().encode(String(file.size));
  const joined = new Uint8Array(head.byteLength + tail.byteLength + sizeBytes.byteLength);
  joined.set(new Uint8Array(head), 0);
  joined.set(new Uint8Array(tail), head.byteLength);
  joined.set(sizeBytes, head.byteLength + tail.byteLength);
  const hash = await crypto.subtle.digest("SHA-256", joined);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function stopStream(s: MediaStream | null | undefined) {
  s?.getTracks().forEach((t) => t.stop());
}
