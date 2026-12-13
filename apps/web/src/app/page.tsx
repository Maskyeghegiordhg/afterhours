"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { CreateRoomResponse } from "@afterhours/protocol";
import { Icon, Logo } from "@/components/Icon";
import { SIGNAL_URL } from "@/lib/config";
import { forgetRoom, getRecentRooms, rememberRoom, type RecentRoom } from "@/lib/prefs";
import { useReducedMotion } from "@/lib/hooks";

const ease = [0.22, 1, 0.36, 1] as const;

function Intro({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 1700);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <motion.div
      className="fixed inset-0 z-50 grid cursor-pointer place-items-center bg-ink-0"
      onClick={onDone}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.6, ease } }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.92, filter: "blur(8px)" }}
        animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
        exit={{ scale: 1.6, opacity: 0 }}
        transition={{ duration: 1, ease }}
        className="flex flex-col items-center gap-4"
      >
        <Logo size={56} />
        <span className="text-[13px] font-medium tracking-[0.4em] text-fg-2">AFTERHOURS</span>
      </motion.div>
    </motion.div>
  );
}

function parseInvite(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/r\/([\w-]{8,64})/);
  if (m) return m[1]!;
  return /^[\w-]{16,64}$/.test(s) ? s : null;
}

export default function Home() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [intro, setIntro] = useState(false);
  const [recent, setRecent] = useState<RecentRoom[]>([]);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [persistent, setPersistent] = useState(false);
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);

  useEffect(() => {
    setRecent(getRecentRooms());
    try {
      if (!sessionStorage.getItem("ah.intro")) {
        setIntro(!reduced);
        sessionStorage.setItem("ah.intro", "1");
      }
    } catch {
      /* */
    }
    fetch(`${SIGNAL_URL}/health`)
      .then((r) => setOnline(r.ok))
      .catch(() => setOnline(false));
  }, [reduced]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`${SIGNAL_URL}/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "Movie night", password: password || undefined, waitingRoom, persistent }),
      });
      if (r.status === 429) throw new Error("You're creating rooms quickly. Try again in a minute.");
      if (!r.ok) throw new Error("Couldn't create the room.");
      const data = (await r.json()) as CreateRoomResponse;
      rememberRoom({ roomId: data.roomId, name: name.trim() || "Movie night", hostKey: data.hostKey });
      router.push(`/r/${data.roomId}`);
    } catch (e: any) {
      setErr(e?.message === "Failed to fetch" ? "Can't reach the AfterHours server." : e.message);
      setBusy(false);
    }
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    const id = parseInvite(invite);
    if (!id) return setErr("That doesn't look like an AfterHours invite link.");
    router.push(`/r/${id}`);
  }

  const toggleFav = (r: RecentRoom) => {
    rememberRoom({ roomId: r.roomId, favourite: !r.favourite, lastJoined: r.lastJoined });
    setRecent(getRecentRooms());
  };
  const sorted = [...recent].sort((a, b) => Number(!!b.favourite) - Number(!!a.favourite) || b.lastJoined - a.lastJoined);

  return (
    <>
      <AnimatePresence>{intro && <Intro onDone={() => setIntro(false)} />}</AnimatePresence>
      <main className="relative z-10 mx-auto flex min-h-dvh max-w-6xl flex-col px-5 safe-t sm:px-8">
        <header className="flex items-center justify-between py-5">
          <div className="flex items-center gap-2.5">
            <Logo size={26} />
            <span className="text-[15px] font-semibold tracking-tight">AfterHours</span>
          </div>
          <nav className="flex items-center gap-1 text-label text-fg-2">
            <span className="mr-3 hidden items-center gap-1.5 sm:flex" title="Signalling server status">
              <span className={`size-1.5 rounded-full ${online === null ? "bg-fg-3" : online ? "bg-ok" : "bg-bad"}`} />
              {online === null ? "Checking" : online ? "Online" : "Server offline"}
            </span>
            <Link href="/download" className="rounded-lg px-3 py-2 transition hover:bg-white/5 hover:text-fg">
              Download
            </Link>
          </nav>
        </header>

        <section className="grid flex-1 items-center gap-12 py-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease, delay: intro ? 1.5 : 0.05 }}>
            <p className="meta mb-5 text-accent">Private rooms · up to 8 friends</p>
            <h1 className="max-w-[14ch] text-[clamp(2.6rem,5.4vw,4.4rem)] font-semibold leading-[0.98] tracking-[-0.04em]">
              The screening room is open after hours.
            </h1>
            <p className="mt-6 max-w-md text-[17px] leading-relaxed text-fg-2">
              Watch YouTube or your own films in sync, share a screen in sharp detail, and talk like you're on the same sofa. No public servers to browse, no ads.
            </p>
            <ul className="mt-10 grid max-w-md grid-cols-2 gap-x-6 gap-y-4 text-label text-fg-2">
              {[
                ["youtube", "Synced YouTube & queues"],
                ["screen", "Screen share up to 4K60"],
                ["mic", "Clear voice, noise suppression"],
                ["lock", "Passwords & waiting rooms"],
              ].map(([icon, label]) => (
                <li key={label} className="flex items-center gap-2.5">
                  <Icon name={icon as any} size={17} className="text-fg-3" />
                  {label}
                </li>
              ))}
            </ul>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.9, ease, delay: intro ? 1.6 : 0.15 }}
            className="space-y-3"
          >
            <form onSubmit={create} className="mat-regular rounded-[26px] p-6 sm:p-7">
              <h2 className="text-heading">Open a room</h2>
              <p className="mt-1 text-label font-normal text-fg-2">You'll be the host. Share the link with friends.</p>
              <div className="mt-5 space-y-3">
                <input className="field" placeholder="Movie night" maxLength={48} value={name} onChange={(e) => setName(e.target.value)} aria-label="Room name" />
                <input
                  className="field"
                  type="password"
                  placeholder="Password (optional)"
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-label="Room password"
                  autoComplete="new-password"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  <Toggle on={waitingRoom} set={setWaitingRoom} label="Waiting room" />
                  <Toggle on={persistent} set={setPersistent} label="Keep room for later" />
                </div>
              </div>
              <button className="btn-primary mt-6 w-full py-3" disabled={busy}>
                {busy ? "Opening…" : "Create room"}
                {!busy && <Icon name="arrow" size={17} />}
              </button>
            </form>

            <form onSubmit={join} className="mat-thin flex items-center gap-2 rounded-[20px] p-2 pl-4">
              <Icon name="link" size={18} className="shrink-0 text-fg-3" />
              <input
                className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none placeholder:text-fg-3"
                placeholder="Paste an invite link"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                aria-label="Invite link"
              />
              <button className="btn-ghost">Join</button>
            </form>
            <AnimatePresence>
              {err && (
                <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="px-2 text-label text-bad" role="alert">
                  {err}
                </motion.p>
              )}
            </AnimatePresence>

            {sorted.length > 0 && (
              <div className="pt-4">
                <p className="meta mb-2 px-1">Your rooms</p>
                <ul className="space-y-1">
                  {sorted.slice(0, 6).map((r) => (
                    <li key={r.roomId} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-white/[0.04]">
                      <button
                        onClick={() => toggleFav(r)}
                        aria-label={r.favourite ? "Unfavourite" : "Favourite"}
                        className={`text-[15px] transition ${r.favourite ? "text-warn" : "text-fg-3 opacity-0 group-hover:opacity-100"}`}
                      >
                        ★
                      </button>
                      <Link href={`/r/${r.roomId}`} className="min-w-0 flex-1 truncate text-label">
                        {r.name}
                        {r.hostKey && <span className="ml-2 text-fg-3">host</span>}
                      </Link>
                      <span className="stat">{new Date(r.lastJoined).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                      <button
                        onClick={() => {
                          forgetRoom(r.roomId);
                          setRecent(getRecentRooms());
                        }}
                        className="text-fg-3 opacity-0 transition hover:text-fg group-hover:opacity-100"
                        aria-label="Forget room"
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </motion.div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.05] py-6 text-label font-normal text-fg-3 safe-b">
          <span>Open source · self-hostable · no tracking</span>
          <span>Rooms are invite-only. Nobody can find yours without the link.</span>
        </footer>
      </main>
    </>
  );
}

function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => set(!on)}
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-label ring-1 transition ${
        on ? "bg-accent/15 text-fg ring-accent/40" : "bg-white/[0.03] text-fg-2 ring-white/[0.07] hover:text-fg"
      }`}
    >
      <span className={`relative h-3.5 w-6 rounded-full transition ${on ? "bg-accent" : "bg-white/15"}`}>
        <motion.span layout transition={{ type: "spring", stiffness: 600, damping: 35 }} className={`absolute top-0.5 size-2.5 rounded-full bg-white ${on ? "right-0.5" : "left-0.5"}`} />
      </span>
      {label}
    </button>
  );
}
