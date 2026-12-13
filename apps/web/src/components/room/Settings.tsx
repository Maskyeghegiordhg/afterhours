"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Icon } from "../Icon";
import { Switch } from "./Panels";
import { usePrefs, useSession } from "@/lib/hooks";
import { AUDIO_PROFILES, capabilities } from "@/lib/media";
import { setPrefs, type AudioProfile, type Layout } from "@/lib/prefs";
import type { Session } from "@/lib/session";

const TABS = ["Audio", "Video", "Appearance", "Network", "Shortcuts", "About"] as const;
const ACCENTS = [
  ["Lilac", "169 155 255"],
  ["Lagoon", "121 220 232"],
  ["Ember", "255 160 122"],
  ["Mint", "85 214 160"],
  ["Rose", "255 130 170"],
];
export const LAYOUTS: { id: Layout; label: string; icon: any }[] = [
  { id: "cinema", label: "Cinema", icon: "film" },
  { id: "lounge", label: "Lounge", icon: "sofa" },
  { id: "gaming", label: "Gaming", icon: "gamepad" },
  { id: "face", label: "Face to face", icon: "grid" },
  { id: "minimal", label: "Minimal", icon: "leaf" },
];

export function Settings({ session, onClose }: { session: Session; onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Audio");
  const prefs = usePrefs();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(() => {});
  }, []);

  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        role="dialog"
        aria-label="Settings"
        onClick={(e) => e.stopPropagation()}
        initial={{ y: 30, opacity: 0, scale: 0.98 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 20, opacity: 0, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 380, damping: 34 }}
        className="mat-thick flex h-[85dvh] w-full flex-col overflow-hidden rounded-t-[28px] sm:h-[600px] sm:max-w-3xl sm:flex-row sm:rounded-[28px]"
      >
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/[0.06] p-3 sm:w-48 sm:flex-col sm:border-b-0 sm:border-r">
          <h2 className="hidden px-3 pb-3 pt-1 text-heading sm:block">Settings</h2>
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`whitespace-nowrap rounded-xl px-3 py-2 text-left text-label transition ${tab === t ? "bg-white/10 text-fg" : "text-fg-2 hover:text-fg"}`}>
              {t}
            </button>
          ))}
        </nav>
        <div className="scroll-thin relative flex-1 overflow-y-auto p-6">
          <button onClick={onClose} className="absolute right-4 top-4 grid size-9 place-items-center rounded-full text-fg-2 hover:bg-white/10" aria-label="Close settings">
            <Icon name="close" size={18} />
          </button>
          <h3 className="mb-5 text-heading">{tab}</h3>

          {tab === "Audio" && (
            <div className="space-y-5">
              <Field label="Microphone">
                <select
                  className="field"
                  value={prefs.micId ?? ""}
                  onChange={(e) => {
                    setPrefs({ micId: e.target.value });
                    session.switchMic(e.target.value).catch(() => {});
                  }}
                >
                  <option value="">System default</option>
                  {devices.filter((d) => d.kind === "audioinput" && d.deviceId).map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || "Microphone"}
                    </option>
                  ))}
                </select>
              </Field>
              {"setSinkId" in HTMLMediaElement.prototype && (
                <Field label="Speakers">
                  <select className="field" value={prefs.speakerId ?? ""} onChange={(e) => setPrefs({ speakerId: e.target.value })}>
                    <option value="">System default</option>
                    {devices.filter((d) => d.kind === "audiooutput" && d.deviceId).map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || "Speaker"}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Voice profile">
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {(Object.keys(AUDIO_PROFILES) as AudioProfile[]).map((p) => (
                    <button
                      key={p}
                      onClick={() => {
                        setPrefs({ audioProfile: p });
                        session.switchMic(prefs.micId ?? "").catch(() => {});
                      }}
                      className={`rounded-xl px-3 py-2.5 text-left ring-1 transition ${prefs.audioProfile === p ? "bg-white/10 ring-white/15" : "ring-white/[0.05] hover:bg-white/5"}`}
                    >
                      <span className="block text-label">{AUDIO_PROFILES[p].label}</span>
                      <span className="block text-[11px] text-fg-3">{AUDIO_PROFILES[p].hint}</span>
                    </button>
                  ))}
                </div>
              </Field>
              <div className="space-y-1">
                <Switch label="Push to talk" hint="Hold V to speak" on={prefs.pushToTalk} set={(v) => setPrefs({ pushToTalk: v })} />
                <Switch label="Lower the film when friends talk" hint="Audio ducking" on={prefs.ducking} set={(v) => setPrefs({ ducking: v })} />
              </div>
            </div>
          )}

          {tab === "Video" && (
            <div className="space-y-5">
              <Field label="Camera">
                <select
                  className="field"
                  value={prefs.camId ?? ""}
                  onChange={(e) => {
                    setPrefs({ camId: e.target.value });
                    session.switchCamera(e.target.value).catch(() => {});
                  }}
                >
                  <option value="">System default</option>
                  {devices.filter((d) => d.kind === "videoinput" && d.deviceId).map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || "Camera"}
                    </option>
                  ))}
                </select>
              </Field>
              {capabilities().isIOS || /Android/.test(navigator.userAgent) ? (
                <div className="flex gap-2">
                  <button className="btn-ghost" onClick={() => session.switchCamera(undefined, "user")}>
                    Front camera
                  </button>
                  <button className="btn-ghost" onClick={() => session.switchCamera(undefined, "environment")}>
                    Rear camera
                  </button>
                </div>
              ) : null}
              <Switch label="Mirror my camera" hint="Only affects your own preview" on={prefs.mirror} set={(v) => setPrefs({ mirror: v })} />
            </div>
          )}

          {tab === "Appearance" && (
            <div className="space-y-5">
              <Field label="Room layout">
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {LAYOUTS.map((l) => (
                    <button key={l.id} onClick={() => setPrefs({ layout: l.id })} className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-label ring-1 transition ${prefs.layout === l.id ? "bg-white/10 ring-white/15" : "ring-white/[0.05] hover:bg-white/5"}`}>
                      <Icon name={l.icon} size={16} /> {l.label}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Accent">
                <div className="flex gap-2">
                  {ACCENTS.map(([name, rgb]) => (
                    <button
                      key={name}
                      title={name}
                      onClick={() => setPrefs({ accent: rgb })}
                      className={`size-8 rounded-full ring-offset-2 ring-offset-ink-1 transition ${prefs.accent === rgb ? "ring-2 ring-fg" : ""}`}
                      style={{ background: `rgb(${rgb})` }}
                    />
                  ))}
                </div>
              </Field>
              <Switch label="Reduced effects" hint="Solid surfaces, no blur or ambient light. Saves battery on older devices" on={prefs.effects === "reduced"} set={(v) => setPrefs({ effects: v ? "reduced" : "full" })} />
            </div>
          )}

          {tab === "Network" && <Diagnostics session={session} />}

          {tab === "Shortcuts" && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-label">
              {[
                ["M", "Mute / unmute"],
                ["E", "Camera on / off"],
                ["D", "Deafen"],
                ["V (hold)", "Push to talk"],
                ["Space / K", "Play / pause"],
                ["← →", "Seek 10 seconds"],
                ["F", "Fullscreen"],
                ["T", "Toggle chat"],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt>
                    <kbd className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[12px]">{k}</kbd>
                  </dt>
                  <dd className="font-normal text-fg-2">{v}</dd>
                </div>
              ))}
            </dl>
          )}

          {tab === "About" && (
            <div className="space-y-3 text-label font-normal leading-relaxed text-fg-2">
              <p>
                Media travels directly between participants (peer-to-peer WebRTC) and is encrypted in transit with DTLS-SRTP. If a direct path fails it is relayed through a TURN server, still encrypted in transit, but the relay is a server, so this is
                <strong className="font-medium text-fg"> not end-to-end encryption</strong> in the strict sense, and AfterHours doesn't claim it is.
              </p>
              <p>Chat and playback state pass through the signalling server and are kept in memory only, unless the host made the room persistent. Nothing is recorded.</p>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="meta mb-2">{label}</p>
      {children}
    </div>
  );
}

function Diagnostics({ session }: { session: Session }) {
  const stats = useSession(session, (s) => s.stats);
  const peers = useSession(session, (s) => s.peers);
  const links = useSession(session, (s) => s.links);
  const rtt = useSession(session, (s) => s.rtt);
  const signal = useSession(session, (s) => s.signal);
  const entries = Object.entries(stats);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Signalling" value={signal} />
        <Stat label="Server round trip" value={`${Math.round(rtt)} ms`} />
      </div>
      {entries.length === 0 && <p className="text-label font-normal text-fg-3">Media statistics appear once you're connected to someone.</p>}
      {entries.map(([id, s]) => (
        <div key={id} className="rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.05]">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-label">{peers[id]?.name ?? "Peer"}</span>
            <span className="stat">{links[id] ?? "new"} · {s.relay ? "relayed (TURN)" : "direct"}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="RTT" value={s.rtt !== undefined ? `${Math.round(s.rtt)} ms` : "–"} />
            <Stat label="Upload" value={`${Math.round(s.outKbps)} kbps`} />
            <Stat label="Download" value={`${Math.round(s.inKbps)} kbps`} />
            <Stat label="Loss" value={`${(s.loss * 100).toFixed(1)}%`} />
          </div>
          {[...s.outbound.map((o) => ({ ...o, dir: "Sending" })), ...s.inbound.map((o) => ({ ...o, dir: "Receiving" }))]
            .filter((v) => v.width)
            .map((v, i) => (
              <p key={i} className="stat mt-2">
                {v.dir} {v.width}×{v.height} @ {Math.round(v.fps ?? 0)} fps · {v.codec ?? "?"}
                {"limited" in v && v.limited && v.limited !== "none" ? ` · limited by ${v.limited}` : ""}
              </p>
            ))}
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/[0.03] px-3 py-2">
      <p className="meta">{label}</p>
      <p className="stat mt-0.5 !text-[13px] !text-fg">{value}</p>
    </div>
  );
}
