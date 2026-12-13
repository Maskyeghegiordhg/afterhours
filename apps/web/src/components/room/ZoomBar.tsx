"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Icon } from "../Icon";
import { hueFor, initials, useLevel, useSession } from "@/lib/hooks";
import type { Session } from "@/lib/session";

const QUICK = ["❤️", "😂", "🔥", "👏"] as const;

/**
 * Floating control bar for Zoom view: the video fills the screen, and the
 * essentials (talk, listen, react, chat, who's speaking) stay one tap away.
 * Fades back when the pointer is idle so it never sits on the film.
 */
export function ZoomBar({ session, chatOpen, toggleChat, exit }: { session: Session; chatOpen: boolean; toggleChat: () => void; exit: () => void }) {
  const mic = useSession(session, (s) => s.mic);
  const deafened = useSession(session, (s) => s.deafened);
  const level = useLevel(session, useSession(session, (s) => s.selfId));
  const unread = useSession(session, (s) => s.unread);
  const peers = useSession(session, (s) => s.peers);
  const speaking = useSession(session, (s) => s.speaking);
  const selfId = useSession(session, (s) => s.selfId);
  const [active, setActive] = useState(true);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const poke = () => {
      setActive(true);
      clearTimeout(t);
      t = setTimeout(() => setActive(false), 3000);
    };
    poke();
    window.addEventListener("pointermove", poke);
    window.addEventListener("pointerdown", poke);
    window.addEventListener("keydown", poke);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointermove", poke);
      window.removeEventListener("pointerdown", poke);
      window.removeEventListener("keydown", poke);
    };
  }, []);

  const others = Object.values(peers).filter((p) => p.connected);
  const btn = "relative grid size-10 place-items-center rounded-xl transition active:scale-90";

  return (
    <motion.div
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: active ? 1 : 0.28, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="mat-thick fixed left-3 z-40 flex max-w-[calc(100vw-24px)] items-center gap-1 overflow-x-auto rounded-2xl p-1.5"
      style={{ top: "max(env(safe-area-inset-top), 12px)" }}
      data-testid="zoom-bar"
    >
      <button onClick={exit} className={`${btn} text-fg hover:bg-white/10`} aria-label="Exit zoom (Esc)" title="Exit zoom (Esc)">
        <Icon name="shrink" size={19} />
      </button>
      <span className="mx-0.5 h-6 w-px bg-white/10" />
      <button
        onClick={() => session.toggleMic()}
        className={`${btn} ${mic ? "text-fg hover:bg-white/10" : "bg-bad/90 text-white"}`}
        aria-label={mic ? "Mute (M)" : "Unmute (M)"}
        title={mic ? "Mute (M)" : "Unmute (M)"}
        data-testid="zoom-mic"
      >
        <Icon name={mic ? "mic" : "micOff"} size={19} />
        {mic && <span className="absolute inset-1 rounded-lg ring-2 ring-ok transition-opacity" style={{ opacity: Math.min(1, level * 1.6) }} />}
      </button>
      <button
        onClick={() => session.toggleDeafen()}
        className={`${btn} ${deafened ? "bg-fg text-ink-0" : "text-fg hover:bg-white/10"}`}
        aria-label={deafened ? "Undeafen (D)" : "Deafen (D)"}
        title={deafened ? "Undeafen (D)" : "Deafen (D)"}
      >
        <Icon name={deafened ? "deafen" : "headphones"} size={19} />
      </button>
      <span className="mx-0.5 h-6 w-px bg-white/10" />
      {QUICK.map((e) => (
        <motion.button key={e} whileTap={{ scale: 0.8 }} onClick={() => session.react(e)} className="grid size-9 place-items-center rounded-xl text-[19px] hover:bg-white/10" aria-label={`React ${e}`}>
          {e}
        </motion.button>
      ))}
      <span className="mx-0.5 h-6 w-px bg-white/10" />
      <button onClick={toggleChat} className={`${btn} ${chatOpen ? "bg-fg text-ink-0" : "text-fg hover:bg-white/10"}`} aria-label="Chat (T)" title="Chat (T)" data-testid="zoom-chat">
        <Icon name="chat" size={19} />
        {!chatOpen && unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-accent px-1 font-mono text-[10px] font-semibold text-ink-0">{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      {others.length > 0 && (
        <div className="ml-1 hidden items-center -space-x-1.5 pr-1 sm:flex" aria-label="People in the room">
          {others.slice(0, 6).map((p) => (
            <span
              key={p.id}
              title={`${p.id === selfId ? "You" : p.name}${p.mic ? "" : " (muted)"}`}
              className={`relative grid size-7 place-items-center rounded-full text-[10px] font-semibold ring-2 transition-shadow ${speaking[p.id] ? "ring-ok" : "ring-ink-1"}`}
              style={{ background: `hsl(${hueFor(p.id)} 45% 36%)` }}
            >
              {initials(p.name)}
              {!p.mic && <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-bad ring-2 ring-ink-1" />}
            </span>
          ))}
        </div>
      )}
    </motion.div>
  );
}
