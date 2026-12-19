"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ReactionEmojis } from "@afterhours/protocol";
import { Icon, type IconName } from "../Icon";
import { useLevel, usePrefs, useSession } from "@/lib/hooks";
import { setPrefs } from "@/lib/prefs";
import { capabilities, SCREEN_PRESETS, SHARE_MODES, type ScreenPreset, type ShareMode } from "@/lib/media";
import type { Session } from "@/lib/session";

export type PanelId = "chat" | "queue" | "people" | null;

function DockButton({ icon, label, active, danger, onClick, badge, children, testId }: {
  icon: IconName;
  label: string;
  active?: boolean;
  danger?: boolean;
  onClick: () => void;
  badge?: number;
  children?: React.ReactNode;
  testId?: string;
}) {
  return (
    <div className="group/btn relative">
      <motion.button
        whileTap={{ scale: 0.88 }}
        transition={{ type: "spring", stiffness: 700, damping: 30 }}
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        data-testid={testId}
        className={`relative grid size-10 place-items-center rounded-2xl transition-colors duration-200 sm:size-12 ${
          danger ? "bg-bad/90 text-white hover:bg-bad" : active ? "bg-fg text-ink-0" : "text-fg hover:bg-white/10"
        }`}
      >
        <Icon name={icon} size={21} />
        {children}
        {!!badge && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-accent px-1 font-mono text-[10px] font-semibold text-ink-0">{badge > 9 ? "9+" : badge}</span>
        )}
      </motion.button>
      <span className="pointer-events-none absolute -top-9 left-1/2 hidden -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-lg bg-ink-3 px-2 py-1 text-[11px] text-fg opacity-0 shadow-lg transition duration-150 group-hover/btn:translate-y-0 group-hover/btn:opacity-100 sm:block">
        {label}
      </span>
    </div>
  );
}

function Popover({ open, onClose, children, className = "" }: { open: boolean; onClose: () => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    setTimeout(() => window.addEventListener("pointerdown", onDown), 0);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          initial={{ opacity: 0, y: 10, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.12 } }}
          transition={{ type: "spring", stiffness: 520, damping: 34 }}
          style={{ transformOrigin: "bottom center" }}
          className={`mat-thick absolute bottom-[calc(100%+12px)] z-40 rounded-[22px] p-3 ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Dock({ session, panel, setPanel, openSettings, compact }: {
  session: Session;
  panel: PanelId;
  setPanel: (p: PanelId) => void;
  openSettings: () => void;
  compact?: boolean;
}) {
  const mic = useSession(session, (s) => s.mic);
  const cam = useSession(session, (s) => s.cam);
  const deafened = useSession(session, (s) => s.deafened);
  const screen = useSession(session, (s) => s.screen);
  const selfId = useSession(session, (s) => s.selfId);
  const level = useLevel(session, selfId);
  const unread = useSession(session, (s) => s.unread);
  const waiting = useSession(session, (s) => (s.isHost ? s.waitingList.length : 0));
  const prefs = usePrefs();
  const [shareOpen, setShareOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  // Remembered per device; starts at 4K 60 (the browser captures at most the screen's own resolution).
  const preset: ScreenPreset = prefs.screenPreset in SCREEN_PRESETS ? prefs.screenPreset : "2160p60";
  const mode: ShareMode = prefs.shareMode in SHARE_MODES ? prefs.shareMode : "movie";
  const setPreset = (screenPreset: ScreenPreset) => setPrefs({ screenPreset });
  const setMode = (shareMode: ShareMode) => setPrefs({ shareMode });
  const [audio, setAudio] = useState(true);
  const caps = capabilities();

  const togglePanel = (p: Exclude<PanelId, null>) => setPanel(panel === p ? null : p);

  return (
    <motion.div
      initial={{ y: 40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 30, delay: 0.25 }}
      className="mat-regular relative flex items-center gap-0.5 rounded-[24px] p-1.5 sm:gap-1"
      data-testid="dock"
    >
      <DockButton icon={mic ? "mic" : "micOff"} label={prefs.pushToTalk ? "Push to talk (hold V)" : mic ? "Mute (M)" : "Unmute (M)"} danger={!mic} onClick={() => session.toggleMic()} testId="mic">
        {mic && <span className="absolute inset-1 rounded-xl ring-2 ring-ok transition-opacity" style={{ opacity: Math.min(1, level * 1.6) }} />}
      </DockButton>
      <DockButton icon={cam ? "cam" : "camOff"} label={cam ? "Stop camera (E)" : "Start camera (E)"} danger={!cam} onClick={() => session.toggleCam()} testId="cam" />

      <div className="relative">
        <DockButton
          icon={screen ? "screenOff" : "screen"}
          label={screen ? "Screen sharing" : caps.screenShare ? "Share screen" : "Screen sharing needs a desktop browser"}
          active={!!screen}
          onClick={() => setShareOpen((o) => !o)}
          testId="share"
        />
        <Popover open={shareOpen} onClose={() => setShareOpen(false)} className="-left-24 w-[320px]">
          {!caps.screenShare ? (
            <p className="p-2 text-label font-normal text-fg-2">
              {caps.isIOS ? "iPhone and iPad browsers can't share their screen. A native iOS app with ReplayKit is needed for that. See the Download page." : "This browser can't share its screen."}
            </p>
          ) : (
            <>
              <p className="meta px-1 pb-2">Optimise for</p>
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(SHARE_MODES) as ShareMode[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => {
                      setMode(m);
                      if (screen) session.setScreenQuality(preset, m);
                    }}
                    className={`rounded-xl px-3 py-2 text-left transition ${mode === m ? "bg-white/10 ring-1 ring-white/15" : "hover:bg-white/5"}`}
                  >
                    <span className="block text-label">{SHARE_MODES[m].label}</span>
                    <span className="block text-[11px] leading-tight text-fg-3">{SHARE_MODES[m].hint}</span>
                  </button>
                ))}
              </div>
              <p className="meta px-1 pb-2 pt-3">Quality target</p>
              <div className="grid grid-cols-4 gap-1">
                {(Object.keys(SCREEN_PRESETS) as ScreenPreset[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      setPreset(p);
                      if (screen) session.setScreenQuality(p, mode);
                    }}
                    className={`rounded-lg py-1.5 font-mono text-[11px] transition ${preset === p ? "bg-fg text-ink-0" : "text-fg-2 hover:bg-white/5"}`}
                  >
                    {SCREEN_PRESETS[p].label.replace(" · ", "/")}
                  </button>
                ))}
              </div>
              <p className="px-1 pt-2 text-[11px] leading-snug text-fg-3">Targets, not guarantees. Quality adapts to your upload speed and each friend's connection.</p>
              {caps.systemAudio && !screen && (
                <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-label">
                  <input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} className="accent-[rgb(var(--accent))]" />
                  Share tab or system audio
                </label>
              )}
              <div className="mt-2 flex gap-2">
                {screen ? (
                  <button className="btn-danger flex-1" onClick={() => (session.stopScreen(), setShareOpen(false))}>
                    Stop sharing
                  </button>
                ) : (
                  <button className="btn-primary flex-1" onClick={() => (session.startScreen(preset, mode, audio), setShareOpen(false))} data-testid="start-share">
                    Choose what to share
                  </button>
                )}
              </div>
            </>
          )}
        </Popover>
      </div>

      {!compact && <DockButton icon={deafened ? "deafen" : "headphones"} label={deafened ? "Undeafen (D)" : "Deafen (D)"} active={deafened} onClick={() => session.toggleDeafen()} />}

      <div className="relative">
        <DockButton icon="smile" label="React" onClick={() => setReactOpen((o) => !o)} />
        <Popover open={reactOpen} onClose={() => setReactOpen(false)} className="-left-[120px] flex gap-0.5 !rounded-full !p-1.5">
          {ReactionEmojis.map((e) => (
            <motion.button key={e} whileHover={{ scale: 1.25, y: -2 }} whileTap={{ scale: 0.9 }} onClick={() => session.react(e)} className="grid size-10 place-items-center rounded-full text-[22px]">
              {e}
            </motion.button>
          ))}
        </Popover>
      </div>

      <span className="mx-1 hidden h-7 w-px bg-white/10 sm:block" />
      <DockButton icon="chat" label="Chat (T)" active={panel === "chat"} onClick={() => togglePanel("chat")} badge={panel === "chat" ? 0 : unread} testId="chat" />
      <DockButton icon="queue" label="Watch & queue" active={panel === "queue"} onClick={() => togglePanel("queue")} testId="queue" />
      {!compact && <DockButton icon="people" label="People" active={panel === "people"} onClick={() => togglePanel("people")} badge={waiting} testId="people" />}
      <DockButton icon="settings" label="Settings" onClick={openSettings} />
      <span className="mx-1 hidden h-7 w-px bg-white/10 sm:block" />
      <DockButton icon="leave" label="Leave" danger onClick={session.leave} testId="leave" />
    </motion.div>
  );
}
