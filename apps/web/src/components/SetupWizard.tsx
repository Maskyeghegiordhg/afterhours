"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon, Logo, type IconName } from "./Icon";
import { getPrefs, setPrefs, type Prefs } from "@/lib/prefs";
import { audioConstraints, capabilities, LevelMeter, stopStream } from "@/lib/media";
import { customServer, setCustomServer } from "@/lib/config";
import { desktop } from "@/lib/desktop";

const AVATARS = ["🌙", "🍿", "🎬", "🎧", "🦊", "🐼", "🐙", "🌵", "🔥", "👾", "🌸", "⚡"];
const ACCENTS: [string, string][] = [
  ["Lilac", "169 155 255"],
  ["Lagoon", "121 220 232"],
  ["Ember", "255 160 122"],
  ["Mint", "85 214 160"],
  ["Rose", "255 130 170"],
];
export const THEMES: { id: Prefs["theme"]; label: string; ambient: string }[] = [
  { id: "midnight", label: "Midnight", ambient: "121 220 232" },
  { id: "ocean", label: "Deep ocean", ambient: "90 150 255" },
  { id: "ember", label: "Ember", ambient: "255 140 90" },
];
const STEPS = ["Welcome", "You", "Devices", "Connection", "Ready"] as const;
const ease = [0.22, 1, 0.36, 1] as const;

export function SetupWizard({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const p = getPrefs();
  const [name, setName] = useState(p.name);
  const [avatar, setAvatar] = useState(p.avatar || "🌙");
  const [accent, setAccent] = useState(p.accent);
  const [theme, setTheme] = useState<Prefs["theme"]>(p.theme);
  const [connection, setConnection] = useState<Prefs["connection"]>(desktop() ? "local" : customServer() ? "custom" : "internet");
  const [server, setServer] = useState(customServer() ?? "");
  const [serverCheck, setServerCheck] = useState<"idle" | "checking" | "ok" | "bad">("idle");

  useEffect(() => {
    document.documentElement.style.setProperty("--accent", accent);
  }, [accent]);

  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(n);
  };
  const finish = () => {
    setPrefs({ name: name.trim(), avatar, accent, theme, connection, onboarded: true });
    if (connection === "custom" && server.trim()) setCustomServer(server.trim());
    if (connection !== "custom") setCustomServer(null);
    onDone();
  };

  async function testServer() {
    setServerCheck("checking");
    try {
      const u = new URL(server.trim());
      const r = await fetch(`${u.origin}/health`, { signal: AbortSignal.timeout(5000) });
      setServerCheck(r.ok && (await r.json()).ok ? "ok" : "bad");
    } catch {
      setServerCheck("bad");
    }
  }

  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-ink-0/80 p-4 backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} data-testid="setup">
      <motion.div
        initial={{ y: 24, scale: 0.97, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        transition={{ duration: 0.6, ease }}
        className="mat-thick relative flex min-h-[520px] w-full max-w-xl flex-col overflow-hidden rounded-[30px] p-7"
      >
        <div className="mb-6 flex items-center gap-1.5">
          {STEPS.map((s, i) => (
            <motion.span key={s} className="h-1 flex-1 rounded-full" animate={{ backgroundColor: i <= step ? "rgb(var(--accent))" : "rgba(255,255,255,0.12)" }} />
          ))}
        </div>

        <div className="relative flex-1">
          <AnimatePresence mode="wait" custom={dir}>
            <motion.div
              key={step}
              custom={dir}
              initial={{ opacity: 0, x: 30 * dir }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30 * dir }}
              transition={{ duration: 0.35, ease }}
              className="h-full"
            >
              {step === 0 && (
                <div className="flex h-full flex-col items-center justify-center pt-6 text-center">
                  <motion.div initial={{ scale: 0.6, opacity: 0, filter: "blur(10px)" }} animate={{ scale: 1, opacity: 1, filter: "blur(0px)" }} transition={{ duration: 1.1, ease }}>
                    <Logo size={64} />
                  </motion.div>
                  <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, duration: 0.6 }} className="mt-6 text-[34px] font-semibold tracking-[-0.03em]">
                    Welcome to AfterHours
                  </motion.h1>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="mt-3 max-w-sm text-[15px] leading-relaxed text-fg-2">
                    Your private screening room. Four quick steps and you're ready to invite friends.
                  </motion.p>
                </div>
              )}

              {step === 1 && (
                <div>
                  <h2 className="text-title">How friends see you</h2>
                  <input className="field mt-5" placeholder="Your name" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                  <p className="meta mb-2 mt-5">Avatar</p>
                  <div className="grid grid-cols-6 gap-2">
                    {AVATARS.map((a) => (
                      <motion.button
                        key={a}
                        whileTap={{ scale: 0.85 }}
                        onClick={() => setAvatar(a)}
                        className={`grid aspect-square place-items-center rounded-2xl text-[24px] ring-1 transition ${avatar === a ? "bg-accent/20 ring-accent" : "bg-white/[0.03] ring-white/[0.06] hover:bg-white/[0.07]"}`}
                        aria-label={`Avatar ${a}`}
                      >
                        {a}
                      </motion.button>
                    ))}
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-4">
                    <div>
                      <p className="meta mb-2">Accent</p>
                      <div className="flex gap-2">
                        {ACCENTS.map(([n, rgb]) => (
                          <button key={n} title={n} onClick={() => setAccent(rgb)} className={`size-7 rounded-full ring-offset-2 ring-offset-ink-1 ${accent === rgb ? "ring-2 ring-fg" : ""}`} style={{ background: `rgb(${rgb})` }} />
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="meta mb-2">Theme</p>
                      <div className="flex gap-1.5">
                        {THEMES.map((t) => (
                          <button key={t.id} onClick={() => setTheme(t.id)} className={`rounded-lg px-2.5 py-1.5 text-[12px] ring-1 ${theme === t.id ? "bg-white/10 ring-white/20" : "text-fg-2 ring-white/[0.06]"}`}>
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && <DeviceCheck />}

              {step === 3 && (
                <div>
                  <h2 className="text-title">How will friends join?</h2>
                  <p className="mt-1 text-label font-normal text-fg-2">You can change this any time in Settings → Connection.</p>
                  <div className="mt-5 space-y-2">
                    <Choice
                      icon="signal"
                      on={connection === "local"}
                      set={() => setConnection("local")}
                      title="Host on this computer"
                      body={desktop() ? "Rooms live on your PC. Friends on the same Wi-Fi join instantly; turn on “Invite over the internet” for everyone else." : "Needs the AfterHours desktop app. In a browser, use one of the other options."}
                      disabled={!desktop()}
                    />
                    <Choice
                      icon="globe"
                      on={connection === "internet"}
                      set={() => setConnection("internet")}
                      title="Use this site's server"
                      body="Rooms run on the server this page came from. Easiest when someone already set one up for you."
                    />
                    <Choice icon="settings" on={connection === "custom"} set={() => setConnection("custom")} title="My own server" body="Point AfterHours at a server you or a friend run (see the self-hosting guide)." />
                  </div>
                  {connection === "custom" && (
                    <div className="mt-3 flex gap-2">
                      <input className="field" placeholder="https://afterhours.example.com" value={server} onChange={(e) => (setServer(e.target.value), setServerCheck("idle"))} />
                      <button className="btn-ghost shrink-0" onClick={testServer} disabled={!server.trim()}>
                        {serverCheck === "checking" ? "…" : serverCheck === "ok" ? <><Icon name="check" size={15} /> Works</> : serverCheck === "bad" ? "Not reachable" : "Test"}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {step === 4 && (
                <div className="flex h-full flex-col items-center justify-center pt-6 text-center">
                  <motion.div initial={{ scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 260, damping: 14 }} className="grid size-24 place-items-center rounded-full bg-accent/15 text-[44px] ring-1 ring-accent/30">
                    {avatar}
                  </motion.div>
                  <h2 className="mt-6 text-title">You're all set{name.trim() ? `, ${name.trim().split(" ")[0]}` : ""}</h2>
                  <p className="mt-2 max-w-sm text-[15px] text-fg-2">Create a room, share the code or QR, and press play together.</p>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="mt-6 flex items-center gap-2">
          {step > 0 && step < 4 && (
            <button className="btn-ghost" onClick={() => go(step - 1)}>
              Back
            </button>
          )}
          {step < 4 && (
            <button className="ml-auto text-label text-fg-3 hover:text-fg" onClick={() => (step === 0 ? finish() : go(step + 1))}>
              {step === 0 ? "Skip setup" : "Skip"}
            </button>
          )}
          <button className={`btn-primary ${step === 4 ? "w-full py-3" : ""}`} onClick={() => (step === 4 ? finish() : go(step + 1))} data-testid="setup-next">
            {step === 0 ? "Get started" : step === 4 ? "Open AfterHours" : "Continue"}
            <Icon name="arrow" size={16} />
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

function Choice({ icon, on, set, title, body, disabled }: { icon: IconName; on: boolean; set: () => void; title: string; body: string; disabled?: boolean }) {
  return (
    <button disabled={disabled} onClick={set} className={`flex w-full items-start gap-3 rounded-2xl p-3.5 text-left ring-1 transition disabled:opacity-40 ${on ? "bg-white/[0.08] ring-accent/60" : "ring-white/[0.06] hover:bg-white/[0.04]"}`}>
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${on ? "bg-accent/20 text-fg" : "bg-white/[0.05] text-fg-2"}`}>
        <Icon name={icon} size={18} />
      </span>
      <span>
        <span className="block text-label">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-snug text-fg-2">{body}</span>
      </span>
    </button>
  );
}

/** Mic level, speaker test tone, camera preview and screen-capture capability. */
function DeviceCheck() {
  const [mic, setMic] = useState<MediaStreamTrack | null>(null);
  const [cam, setCam] = useState<MediaStreamTrack | null>(null);
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const caps = capabilities();
  const live = useRef<MediaStreamTrack[]>([]);

  useEffect(() => () => stopStream(new MediaStream(live.current)), []);
  useEffect(() => {
    if (video.current) video.current.srcObject = cam ? new MediaStream([cam]) : null;
  }, [cam]);
  useEffect(() => {
    if (!mic || caps.isSafari || caps.isIOS) return;
    const m = new LevelMeter(new MediaStream([mic]));
    const id = setInterval(() => setLevel(m.level()), 80);
    return () => (clearInterval(id), m.dispose());
  }, [mic, caps.isSafari, caps.isIOS]);

  const getMic = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(getPrefs().audioProfile) });
      live.current.push(...s.getTracks());
      setMic(s.getAudioTracks()[0]!);
    } catch {
      setErr("Microphone blocked or missing.");
    }
  };
  const getCam = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 } } });
      live.current.push(...s.getTracks());
      setCam(s.getVideoTracks()[0]!);
    } catch {
      setErr("Camera blocked or missing.");
    }
  };
  const tone = () => {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 523;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.65);
    setTimeout(() => ctx.close(), 800);
  };

  const Row = ({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) => (
    <div className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.05]">
      <Icon name={icon} size={18} className="shrink-0 text-fg-2" />
      <span className="flex-1 text-label">{label}</span>
      {children}
    </div>
  );

  return (
    <div>
      <h2 className="text-title">Check your devices</h2>
      <p className="mt-1 text-label font-normal text-fg-2">Optional. Nothing turns on until you tap.</p>
      <div className="mt-5 space-y-2">
        <Row icon="mic" label="Microphone">
          {mic ? (
            caps.isSafari || caps.isIOS ? (
              <span className="text-[12px] text-ok">Working</span>
            ) : (
              <span className="flex h-5 items-end gap-[3px]">
                {Array.from({ length: 6 }, (_, i) => (
                  <span key={i} className="w-[3px] rounded-full bg-ok transition-[height] duration-75" style={{ height: Math.max(3, Math.min(20, (level * 6 - i) * 20)), opacity: level * 6 > i ? 1 : 0.25 }} />
                ))}
              </span>
            )
          ) : (
            <button className="btn-ghost px-3 py-1.5" onClick={getMic}>
              Test
            </button>
          )}
        </Row>
        <Row icon="volume" label="Speakers">
          <button className="btn-ghost px-3 py-1.5" onClick={tone}>
            Play a tone
          </button>
        </Row>
        <Row icon="cam" label="Camera">
          {cam ? <video ref={video} autoPlay muted playsInline className="h-12 w-20 rounded-lg bg-black object-cover" /> : <button className="btn-ghost px-3 py-1.5" onClick={getCam}>Preview</button>}
        </Row>
        <Row icon="screen" label="Screen sharing">
          <span className={`text-[12px] ${caps.screenShare || desktop() ? "text-ok" : "text-warn"}`}>
            {desktop() ? "Screens, windows & computer sound" : caps.screenShare ? (caps.systemAudio ? "Supported, incl. tab sound" : "Supported (no sound)") : "Not on this device"}
          </span>
        </Row>
      </div>
      {err && <p className="mt-2 text-label text-warn">{err}</p>}
    </div>
  );
}
