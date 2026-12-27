"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { CreateRoomResponse } from "@afterhours/protocol";
import { Icon, Logo } from "@/components/Icon";
import { signalUrl } from "@/lib/config";
import { normaliseCode } from "@afterhours/protocol";
import { desktop, type LanHost } from "@/lib/desktop";
import { getPrefs } from "@/lib/prefs";
import { SetupWizard } from "@/components/SetupWizard";
import { forgetRoom, getRecentRooms, rememberRoom, type RecentRoom } from "@/lib/prefs";
import { usePrefs, useReducedMotion } from "@/lib/hooks";

const Theatre3D = dynamic(() => import("@/components/Theatre3D").then((m) => m.Theatre3D), { ssr: false });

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

/** An invite can be a full link, a /j/CODE short link, a bare room id or a room code. */
function parseInvite(input: string): { id?: string; code?: string; url?: string } | null {
  const s = input.trim();
  const m = s.match(/\/r\/([\w-]{8,64})/);
  if (m) {
    try {
      const u = new URL(s);
      if (u.origin !== location.origin) return { url: u.toString() };
    } catch {
      /* relative */
    }
    return { id: m[1]! };
  }
  const j = s.match(/\/j\/([\w-]{4,12})/);
  if (j && /^https?:/.test(s)) return { url: s };
  if (s.startsWith("afterhours://")) return { url: s };
  const code = normaliseCode(s);
  if (code) return { code };
  return /^[\w-]{16,64}$/.test(s) ? { id: s } : null;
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
  const [setup, setSetup] = useState(false);
  const [lanHosts, setLanHosts] = useState<LanHost[]>([]);
  const [lanPick, setLanPick] = useState<LanHost | null>(null);
  const [lanCode, setLanCode] = useState("");
  const [update, setUpdate] = useState<{ version: string; url: string } | null>(null);
  const [remote, setRemote] = useState(false);
  const effects = usePrefs().effects;
  const [hall, setHall] = useState(true);

  useEffect(() => {
    setRecent(getRecentRooms());
    if (!getPrefs().onboarded) setSetup(true);
    if (new URLSearchParams(location.search).get("missing")) setErr("That room code didn't match a room. It may have ended.");
    try {
      if (!sessionStorage.getItem("ah.intro")) {
        setIntro(!reduced);
        sessionStorage.setItem("ah.intro", "1");
      }
    } catch {
      /* */
    }
    fetch(`${signalUrl()}/health`)
      .then((r) => setOnline(r.ok))
      .catch(() => setOnline(false));
    const d = desktop();
    if (d) {
      d.setDiscoverable(getPrefs().discoverable, getPrefs().name || "AfterHours");
      d.info().then((i) => setRemote(!!i && !i.local));
      const offs = [d.onLanHosts(setLanHosts), d.onUpdate(setUpdate)];
      return () => offs.forEach((f) => f());
    }
  }, [reduced]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`${signalUrl()}/rooms`, {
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

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const inv = parseInvite(invite);
    if (!inv) return setErr("That doesn't look like an AfterHours invite link or room code.");
    if (inv.url) return void (location.href = inv.url);
    if (inv.id) return router.push(`/r/${inv.id}`);
    try {
      const r = await fetch(`${signalUrl()}/code/${inv.code}`);
      if (!r.ok) throw new Error();
      router.push(`/r/${((await r.json()) as { roomId: string }).roomId}`);
    } catch {
      setErr(`No room with code ${inv.code} on this server. If your friend hosts on their computer, pick them under “On your network”, or ask for their link.`);
    }
  }

  async function joinLan(e: React.FormEvent) {
    e.preventDefault();
    const code = normaliseCode(lanCode);
    if (!lanPick || !code) return setErr("Enter the 6-character room code your friend sees in their invite panel.");
    const base = lanPick.urls[0]!;
    if (lanPick.fp) await desktop()?.pin(new URL(base).origin, lanPick.fp);
    location.href = `${base}/j/${code}`;
  }

  const toggleFav = (r: RecentRoom) => {
    rememberRoom({ roomId: r.roomId, favourite: !r.favourite, lastJoined: r.lastJoined });
    setRecent(getRecentRooms());
  };
  const sorted = [...recent].sort((a, b) => Number(!!b.favourite) - Number(!!a.favourite) || b.lastJoined - a.lastJoined);

  return (
    <>
      <AnimatePresence>{intro && <Intro onDone={() => setIntro(false)} />}</AnimatePresence>
      <AnimatePresence>{setup && !intro && <SetupWizard onDone={() => setSetup(false)} />}</AnimatePresence>
      <AnimatePresence>
        {(update || remote) && (
          <motion.div initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -40, opacity: 0 }} className="fixed left-1/2 top-3 z-40 -translate-x-1/2">
            <div className="mat-thick flex items-center gap-3 rounded-full py-1.5 pl-4 pr-1.5 text-label">
              {remote ? (
                <>
                  <span className="text-fg-2">You're on a friend's AfterHours</span>
                  <button className="btn-ghost rounded-full px-3 py-1.5" onClick={() => desktop()?.goHome()}>
                    Back to mine
                  </button>
                </>
              ) : (
                <>
                  <span className="size-1.5 rounded-full bg-accent" />
                  <span>AfterHours {update!.version} is available</span>
                  <button className="btn-primary rounded-full px-3 py-1.5" onClick={() => desktop()?.openExternal(update!.url)}>
                    Get it
                  </button>
                  <button className="grid size-7 place-items-center rounded-full text-fg-3 hover:text-fg" onClick={() => setUpdate(null)} aria-label="Dismiss">
                    <Icon name="close" size={14} />
                  </button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* The page is set inside a live 3D cinema; without WebGL or with reduced effects the plain backdrop stays. */}
      {effects === "full" && hall && (
        <div className="fixed inset-0" aria-hidden="true">
          <Theatre3D backdrop seat="back" className="absolute inset-0" onFailed={() => setHall(false)} />
          <div className="absolute inset-0 bg-gradient-to-r from-ink-0/75 via-ink-0/10 to-ink-0/20" />
          <div className="absolute inset-0 bg-gradient-to-t from-ink-0/80 via-transparent to-ink-0/30" />
        </div>
      )}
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
            <Link href="/library" className="rounded-lg px-3 py-2 transition hover:bg-white/5 hover:text-fg">
              My films
            </Link>
            <Link href="/download" className="rounded-lg px-3 py-2 transition hover:bg-white/5 hover:text-fg">
              Download
            </Link>
          </nav>
        </header>

        <section className="grid flex-1 items-center gap-12 py-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease, delay: intro ? 1.5 : 0.05 }}>
            <h1 className="max-w-[14ch] text-[clamp(2.6rem,5.4vw,4.4rem)] font-semibold leading-[0.98] tracking-[-0.04em]">
              The screening room is open after hours.
            </h1>
            <p className="mt-6 max-w-md text-[17px] leading-relaxed text-fg/80">
              Play the films on your own device in a cinema that's yours, then bring up to 8 friends in to watch, talk and share screens in 4K. Free, open source, no ads.
            </p>
            <Link href="/library" className="btn-primary mt-8 px-6 py-3.5 text-[15px]" data-testid="open-library">
              <Icon name="film" size={18} /> Open my films
            </Link>
            <ul className="mt-9 grid max-w-md grid-cols-2 gap-x-6 gap-y-4 text-label text-fg-2">
              {[
                ["seats", "Sit in a 3D cinema"],
                ["screen", "Screen share up to 4K60"],
                ["youtube", "Synced YouTube & queues"],
                ["leaf", "Your films work offline"],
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
                placeholder="Invite link or room code"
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

            {lanHosts.length > 0 && (
              <div className="pt-4" data-testid="lan-hosts">
                <p className="meta mb-2 px-1">On your network</p>
                <ul className="space-y-1">
                  {lanHosts.map((h) => (
                    <li key={h.id} className="rounded-xl bg-white/[0.03] ring-1 ring-white/[0.05]">
                      <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left" onClick={() => setLanPick(lanPick?.id === h.id ? null : h)}>
                        <span className="relative grid size-8 place-items-center rounded-full bg-accent-2/15 text-accent-2">
                          <Icon name="signal" size={15} />
                          <span className="absolute -right-0.5 -top-0.5 size-2 animate-pulse rounded-full bg-ok" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-label">{h.name}&apos;s AfterHours</span>
                        <span className="stat">{new URL(h.urls[0]!).hostname}</span>
                      </button>
                      <AnimatePresence>
                        {lanPick?.id === h.id && (
                          <motion.form initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} onSubmit={joinLan} className="flex gap-2 overflow-hidden px-3 pb-3">
                            <input className="field py-2 font-mono uppercase tracking-widest" placeholder="ROOM CODE" value={lanCode} onChange={(e) => setLanCode(e.target.value)} maxLength={8} autoFocus />
                            <button className="btn-primary">Join</button>
                          </motion.form>
                        )}
                      </AnimatePresence>
                    </li>
                  ))}
                </ul>
              </div>
            )}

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
