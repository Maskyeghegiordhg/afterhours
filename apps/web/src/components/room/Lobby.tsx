"use client";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import type { RoomPreview } from "@afterhours/protocol";
import { Icon, Logo } from "../Icon";
import { audioConstraints, capabilities, closeAudioContext, LevelMeter, stopStream } from "@/lib/media";
import { getPrefs, setPrefs } from "@/lib/prefs";
import { usePrefs } from "@/lib/hooks";
import type { JoinOptions } from "@/lib/session";

const ease = [0.22, 1, 0.36, 1] as const;

export function Lobby({ preview, onJoin, error }: { preview: RoomPreview; onJoin: (o: Omit<JoinOptions, "roomId" | "hostKey">) => void; error: string | null }) {
  const prefs = usePrefs();
  const [name, setName] = useState(prefs.name);
  const [password, setPassword] = useState("");
  const [cam, setCam] = useState<MediaStreamTrack | null>(null);
  const [mic, setMic] = useState<MediaStreamTrack | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [denied, setDenied] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const handedOff = useRef(false);
  const caps = capabilities();

  useEffect(() => setName(getPrefs().name), []);

  const refreshDevices = () => navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(() => {});

  async function enableCam(deviceId = prefs.camId) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { ideal: deviceId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } } });
      cam?.stop();
      setCam(s.getVideoTracks()[0]!);
      setDenied(null);
      refreshDevices();
    } catch (e: any) {
      setDenied(e?.name === "NotAllowedError" ? "Camera access was blocked. Allow it in your browser's site settings." : "No camera found.");
    }
  }
  async function enableMic(deviceId = prefs.micId) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(prefs.audioProfile, deviceId) });
      mic?.stop();
      setMic(s.getAudioTracks()[0]!);
      setDenied(null);
      refreshDevices();
    } catch (e: any) {
      setDenied(e?.name === "NotAllowedError" ? "Microphone access was blocked. Allow it in your browser's site settings." : "No microphone found.");
    }
  }

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = cam ? new MediaStream([cam]) : null;
  }, [cam]);

  useEffect(() => {
    if (!mic) return setLevel(0);
    const m = new LevelMeter(new MediaStream([mic]));
    let raf = 0;
    const tick = () => {
      setLevel(m.level());
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      m.dispose();
    };
  }, [mic]);

  // Release devices if the user navigates away without joining.
  const live = useRef<{ cam: MediaStreamTrack | null; mic: MediaStreamTrack | null }>({ cam: null, mic: null });
  live.current = { cam, mic };
  useEffect(
    () => () => {
      if (!handedOff.current) {
        const { cam: c, mic: m } = live.current;
        stopStream(new MediaStream([c, m].filter(Boolean) as MediaStreamTrack[]));
      }
    },
    [],
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim() || "Guest";
    setPrefs({ name: n });
    handedOff.current = true;
    // On Safari/iOS, don't leave Web Audio attached to the mic once the call starts.
    if (caps.isSafari || caps.isIOS) closeAudioContext();
    onJoin({ name: n, password: password || undefined, micTrack: mic, camTrack: cam, micOn: !!mic, camOn: !!cam });
  }

  const cams = devices.filter((d) => d.kind === "videoinput" && d.deviceId);
  const mics = devices.filter((d) => d.kind === "audioinput" && d.deviceId);

  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl items-center gap-8 px-5 py-10 safe-t lg:grid-cols-[1.25fr_1fr]">
      <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease }}>
        <div className="relative aspect-video overflow-hidden rounded-[26px] bg-ink-1 ring-1 ring-white/[0.06]">
          <video ref={videoRef} autoPlay playsInline muted className={`size-full object-cover ${prefs.mirror ? "-scale-x-100" : ""} ${cam ? "" : "hidden"}`} />
          {!cam && (
            <div className="absolute inset-0 grid place-items-center">
              <div className="text-center">
                <div className="mx-auto grid size-20 place-items-center rounded-full bg-white/[0.04] text-2xl font-semibold text-fg-2 ring-1 ring-white/[0.06]">
                  {(name.trim() || "?").slice(0, 1).toUpperCase()}
                </div>
                <p className="mt-3 text-label text-fg-3">Camera is off</p>
              </div>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 p-4">
            <button type="button" onClick={() => (mic ? (mic.stop(), setMic(null)) : enableMic())} className={`mat-regular grid size-12 place-items-center rounded-full transition active:scale-95 ${mic ? "" : "!bg-bad/80"}`} aria-label={mic ? "Turn microphone off" : "Turn microphone on"}>
              <Icon name={mic ? "mic" : "micOff"} />
            </button>
            <button type="button" onClick={() => (cam ? (cam.stop(), setCam(null)) : enableCam())} className={`mat-regular grid size-12 place-items-center rounded-full transition active:scale-95 ${cam ? "" : "!bg-bad/80"}`} aria-label={cam ? "Turn camera off" : "Turn camera on"}>
              <Icon name={cam ? "cam" : "camOff"} />
            </button>
          </div>
          {mic && (
            <div className="absolute left-4 top-4 flex h-6 items-end gap-[3px]" aria-label="Microphone level">
              {Array.from({ length: 5 }, (_, i) => (
                <span key={i} className="w-[3px] rounded-full bg-ok transition-[height] duration-75" style={{ height: `${Math.max(3, Math.min(24, (level * 5 - i) * 24))}px`, opacity: level * 5 > i ? 1 : 0.25 }} />
              ))}
            </div>
          )}
        </div>
        {denied && <p className="mt-3 px-1 text-label text-bad">{denied}</p>}
        {(cams.length > 0 || mics.length > 0) && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {mics.length > 0 && (
              <select className="field text-label" value={prefs.micId ?? ""} onChange={(e) => (setPrefs({ micId: e.target.value }), enableMic(e.target.value))} aria-label="Microphone">
                {mics.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || "Microphone"}
                  </option>
                ))}
              </select>
            )}
            {cams.length > 0 && (
              <select className="field text-label" value={prefs.camId ?? ""} onChange={(e) => (setPrefs({ camId: e.target.value }), enableCam(e.target.value))} aria-label="Camera">
                {cams.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || "Camera"}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {!caps.webrtc && <p className="mt-3 text-label text-warn">This browser doesn't support real-time calls. You can still chat and watch.</p>}
      </motion.div>

      <motion.form onSubmit={submit} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease, delay: 0.08 }} className="mat-regular rounded-[26px] p-7">
        <div className="flex items-center gap-2 text-fg-3">
          <Logo size={18} />
          <span className="meta">You're invited to</span>
        </div>
        <h1 className="mt-3 text-title">{preview.name}</h1>
        <p className="mt-1.5 text-label font-normal text-fg-2">
          {preview.participants === 0 ? "Nobody's here yet" : `${preview.participants} ${preview.participants === 1 ? "person" : "people"} inside`}
          {preview.waitingRoom && " · host approves entry"}
        </p>
        <div className="mt-6 space-y-3">
          <label className="block">
            <span className="meta mb-1.5 block">Your name</span>
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="How friends see you" autoFocus required />
          </label>
          {preview.hasPassword && (
            <label className="block">
              <span className="meta mb-1.5 block">Room password</span>
              <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={128} autoComplete="off" />
            </label>
          )}
        </div>
        {error && <p className="mt-3 text-label text-bad" role="alert">{error}</p>}
        <button className="btn-primary mt-6 w-full py-3" disabled={preview.locked || preview.participants >= preview.maxParticipants}>
          {preview.locked ? "Room is locked" : preview.participants >= preview.maxParticipants ? "Room is full" : "Join room"}
        </button>
        <p className="mt-4 text-center text-[12px] text-fg-3">Camera and microphone stay off until you turn them on.</p>
      </motion.form>
    </main>
  );
}
