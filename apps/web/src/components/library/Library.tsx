"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CreateRoomResponse } from "@afterhours/protocol";
import { Icon, Logo } from "../Icon";
import { signalUrl } from "@/lib/config";
import { formatTime } from "@/lib/hooks";
import {
  addDropped, addFiles, addFolder, pickFiles, canRememberFolders, getLibrary, loadLibrary, openFilm, removeFilm, removeFolder,
  rescan, setHandoff, subscribeLibrary, unlockFolders, updateFilm, type Film, type LibraryState, type PartyMode,
} from "@/lib/library";
import { capabilities } from "@/lib/media";
import { rememberRoom } from "@/lib/prefs";
import { qualityLabel } from "@/lib/titles";
import { FilmPlayer } from "./FilmPlayer";

const RoomEntry = dynamic(() => import("../room/RoomEntry").then((m) => m.RoomEntry), { ssr: false });

const ease = [0.22, 1, 0.36, 1] as const;
const EMPTY: LibraryState = { ready: false, films: [], folders: [], locked: [], scanning: false, pending: 0 };

export function Library() {
  const lib = useSyncExternalStore(subscribeLibrary, getLibrary, () => EMPTY);
  const [room, setRoom] = useState<string | null>(null);
  const [playing, setPlaying] = useState<Film | null>(null);
  const [party, setParty] = useState<Film | null>(null);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [manage, setManage] = useState(false);
  const [remembers, setRemembers] = useState(true);

  useEffect(() => {
    setRemembers(canRememberFolders());
    void loadLibrary().then(() => void rescan());
    // Fetch the 3D cinema early and keep everything this page uses for offline visits.
    void import("../Theatre3D").then(async () => {
      if (!("serviceWorker" in navigator) || location.protocol !== "https:") return;
      const reg = await navigator.serviceWorker.ready;
      const urls = performance.getEntriesByType("resource").map((r) => r.name);
      reg.active?.postMessage({ type: "keep", urls });
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);

  /* ---------- adding films ---------- */
  const report = (n: number | null | undefined) => n !== null && n !== undefined && setNote(n ? `Added ${n} film${n > 1 ? "s" : ""}.` : "No new films found there.");
  const pickFolder = async () => {
    try {
      report(await addFolder());
    } catch {
      setNote("That folder couldn't be opened. Try another one, or add single files.");
    }
  };
  const chooseFiles = async () => {
    try {
      report(await pickFiles());
    } catch {
      setNote("Those files couldn't be opened.");
    }
  };
  useEffect(() => {
    let depth = 0;
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => has(e) && (depth++, setDragging(true));
    const leave = (e: DragEvent) => has(e) && --depth <= 0 && ((depth = 0), setDragging(false));
    const over = (e: DragEvent) => has(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      void addDropped(e.dataTransfer!).then(report);
    };
    addEventListener("dragenter", enter);
    addEventListener("dragleave", leave);
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragleave", leave);
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, []);

  /* ---------- shelves ---------- */
  const films = lib.films;
  const { going, fresh, series, movies } = useMemo(() => {
    const going = films.filter((f) => (f.position ?? 0) > 0).sort((a, b) => (b.watchedAt ?? 0) - (a.watchedAt ?? 0));
    const bySeries = new Map<string, Film[]>();
    for (const f of films) if (f.season !== undefined) bySeries.set(f.title.toLowerCase(), [...(bySeries.get(f.title.toLowerCase()) ?? []), f]);
    const series = [...bySeries.values()].map((l) => l.sort(byEpisode)).sort((a, b) => a[0]!.title.localeCompare(b[0]!.title));
    const movies = films.filter((f) => f.season === undefined).sort((a, b) => a.title.localeCompare(b.title));
    const fresh = [...films].sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title)).slice(0, 12);
    return { going, fresh, series, movies };
  }, [films]);
  const q = query.trim().toLowerCase();
  const hits = q ? films.filter((f) => `${f.title} ${f.episodeTitle ?? ""} ${f.year ?? ""} ${f.fileName}`.toLowerCase().includes(q)) : [];
  const hero = going[0] ?? fresh.find((f) => f.art && f.probe === "ok") ?? films[0];
  const nextOf = (f: Film) => {
    const l = series.find((s) => s.includes(f) || s.some((x) => x.id === f.id));
    return l?.[l.findIndex((x) => x.id === f.id) + 1];
  };

  const play = useCallback((f: Film) => {
    setParty(null);
    // Read the newest progress; the list the click came from may be a moment old.
    setPlaying(getLibrary().films.find((x) => x.id === f.id) ?? f);
  }, []);

  /* ---------- watching together ---------- */
  async function startParty(f: Film, mode: PartyMode) {
    const r = await fetch(`${signalUrl()}/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: f.title.slice(0, 48) }),
    });
    if (!r.ok) throw new Error("room");
    const data = (await r.json()) as CreateRoomResponse;
    rememberRoom({ roomId: data.roomId, name: f.title.slice(0, 48), hostKey: data.hostKey });
    setHandoff({ roomId: data.roomId, filmId: f.id, mode });
    // Open the room inside this page: a full page load would forget files picked without a folder.
    history.pushState(null, "", `/r/${data.roomId}`);
    setParty(null);
    setRoom(data.roomId);
  }
  useEffect(() => {
    if (!room) return;
    const back = () => !location.pathname.startsWith("/r/") && setRoom(null);
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [room]);

  if (room) return <RoomEntry roomId={room} />;
  const empty = lib.ready && !films.length;
  const card = (f: Film) => <FilmCard key={f.id} film={f} onPlay={play} onParty={setParty} />;

  return (
    <>
      <main className="relative z-10 min-h-dvh pb-20" data-testid="library">
        {hero && !q && <Hero film={hero} onPlay={play} onParty={setParty} />}
        <header className={`relative z-20 flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-5 safe-t sm:px-10 ${hero && !q ? "-mt-[min(78vh,760px)]" : ""}`}>
          <Link href="/" className="flex items-center gap-2.5" aria-label="AfterHours home">
            <Logo size={26} />
            <span className="hidden text-[15px] font-semibold tracking-tight sm:inline">AfterHours</span>
          </Link>
          <span className="text-label text-fg">My films</span>
          <div className="ml-auto flex items-center gap-2">
            {films.length > 0 && (
              <label className="mat-thin flex items-center gap-2 rounded-xl px-3">
                <Icon name="search" size={16} className="text-fg-2" />
                <input className="w-28 bg-transparent py-2 text-[14px] outline-none placeholder:text-fg-3 sm:w-44" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search my films" />
              </label>
            )}
            {films.length > 0 && (
              <button className="btn-ghost py-2" onClick={() => setManage(true)}>
                <Icon name="plus" size={16} /> Add
              </button>
            )}
          </div>
        </header>
        {hero && !q && <div className="h-[calc(min(78vh,760px)-104px)]" />}

        {lib.locked.length > 0 && (
          <div className="relative z-20 mx-5 mb-8 flex flex-wrap items-center gap-3 rounded-2xl bg-warn/10 p-4 ring-1 ring-warn/25 sm:mx-10">
            <Icon name="lock" size={18} className="text-warn" />
            <p className="min-w-0 flex-1 text-label">Your browser asks again after a restart: allow AfterHours to read your film folder{lib.folders.length > 1 ? "s" : ""}.</p>
            <button className="btn-primary py-2" onClick={() => void unlockFolders()}>
              Allow
            </button>
          </div>
        )}

        {empty && <Empty remembers={remembers} onFolder={pickFolder} onPick={chooseFiles} onFiles={(f) => void addFiles(f).then(report)} />}

        {q ? (
          <Shelf title={hits.length ? `Results for “${query.trim()}”` : `Nothing called “${query.trim()}”`} grid>
            {hits.map(card)}
          </Shelf>
        ) : (
          <div className="relative z-10 space-y-10">
            {going.length > 0 && <Shelf title="Keep watching">{going.map(card)}</Shelf>}
            {films.length > 6 && <Shelf title="Just added">{fresh.map(card)}</Shelf>}
            {series.map((l) => (
              <Shelf key={l[0]!.title} title={l[0]!.title} count={`${l.length} episode${l.length > 1 ? "s" : ""}`}>
                {l.map(card)}
              </Shelf>
            ))}
            {movies.length > 0 && (
              <Shelf title={series.length ? "Films" : "All films"} count={String(movies.length)} grid>
                {movies.map(card)}
              </Shelf>
            )}
          </div>
        )}
        {(lib.scanning || lib.pending > 0) && (
          <p className="stat fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-full bg-black/70 px-4 py-2" role="status">
            {lib.scanning ? "Looking for films…" : `Making posters · ${lib.pending} left`}
          </p>
        )}
      </main>

      <AnimatePresence>{playing && <FilmPlayer key={playing.id} film={playing} next={nextOf(playing)} onClose={() => setPlaying(null)} onPlay={play} onParty={(f) => (setPlaying(null), setParty(f))} />}</AnimatePresence>
      <AnimatePresence>{party && <PartyDialog film={party} onClose={() => setParty(null)} onStart={startParty} />}</AnimatePresence>
      <AnimatePresence>
        {manage && (
          <Dialog title="Your films" onClose={() => setManage(false)}>
            <p className="mt-1 text-label font-normal text-fg-2">Films play from where they are. Nothing is copied or uploaded.</p>
            <ul className="mt-4 space-y-1.5">
              {lib.folders.map((f) => (
                <li key={f.id} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5">
                  <Icon name="folder" size={18} className="text-accent" />
                  <span className="min-w-0 flex-1 truncate text-label">{f.name}</span>
                  <span className="stat">{films.filter((x) => x.folderId === f.id).length}</span>
                  <button className="text-fg-3 hover:text-fg" onClick={() => void removeFolder(f.id)} aria-label={`Remove folder ${f.name} from the library`}>
                    <Icon name="close" size={15} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4">
              <AddButtons remembers={remembers} onFolder={() => (setManage(false), void pickFolder())} onPick={() => (setManage(false), void chooseFiles())} onFiles={(f) => (setManage(false), void addFiles(f).then(report))} />
            </div>
          </Dialog>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {dragging && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-ink-0/80 backdrop-blur-md">
            <div className="rounded-[32px] border-2 border-dashed border-accent px-16 py-14 text-center">
              <Icon name="film" size={40} className="mx-auto text-accent" />
              <p className="mt-3 text-title">Drop films or folders</p>
            </div>
          </motion.div>
        )}
        {note && (
          <motion.p key="note" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mat-thick !fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full px-5 py-2.5 text-label" role="status">
            {note}
          </motion.p>
        )}
      </AnimatePresence>
    </>
  );
}

const byEpisode = (a: Film, b: Film) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0);

function meta(f: Film) {
  return [f.season !== undefined && `S${f.season} E${f.episode}`, f.year, qualityLabel(f.height, f.width), f.duration && runtime(f.duration)].filter(Boolean) as string[];
}
function runtime(s: number) {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m ? `${m} min` : `${Math.round(s)} sec`;
}

/** Object URL for a poster blob, released with the component. */
function useArt(blob?: Blob) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function Hero({ film, onPlay, onParty }: { film: Film; onPlay: (f: Film) => void; onParty: (f: Film) => void }) {
  const art = useArt(film.art);
  const left = film.position && film.duration ? film.duration - film.position : 0;
  return (
    <section className="relative h-[min(78vh,760px)] overflow-hidden" data-testid="hero">
      {/* The picture fades out through a mask, so it melts into whatever the page background is. */}
      <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,rgb(0_0_0/.75),#000_25%,#000_45%,transparent)]">
      <AnimatePresence>
        {art && (
          <motion.img key={art} src={art} alt="" initial={{ opacity: 0, scale: 1.08 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ opacity: { duration: 1 }, scale: { duration: 9, ease: "easeOut" } }} className="absolute inset-0 size-full object-cover" />
        )}
      </AnimatePresence>
        <div className="absolute inset-0 bg-gradient-to-r from-ink-0/90 via-ink-0/35 to-transparent" />
      </div>
      <motion.div key={film.id} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease, delay: 0.15 }} className="absolute bottom-20 left-5 right-5 z-20 max-w-2xl sm:left-10">
        <h1 className="text-balance text-[clamp(2.4rem,6vw,5rem)] font-semibold leading-[0.95] tracking-[-0.04em]">{film.title}</h1>
        {film.episodeTitle && <p className="mt-3 text-[18px] text-fg">{film.episodeTitle}</p>}
        <p className="mt-4 flex flex-wrap items-center gap-2 text-label text-fg-2">
          {meta(film).map((m) => (
            <span key={m} className="rounded-md bg-white/10 px-2 py-1 text-fg">{m}</span>
          ))}
          {left > 60 && <span className="ml-1">{runtime(left)} left</span>}
        </p>
        <div className="mt-7 flex flex-wrap gap-2.5">
          <button className="btn-primary px-6 py-3 text-[15px]" onClick={() => onPlay(film)} data-testid="hero-play">
            <Icon name="play" size={18} /> {film.position ? `Resume from ${formatTime(film.position)}` : "Play"}
          </button>
          <button className="btn bg-white/15 px-5 py-3 text-[15px] backdrop-blur-md hover:bg-white/25" onClick={() => onParty(film)}>
            <Icon name="people" size={18} /> Watch with friends
          </button>
        </div>
      </motion.div>
    </section>
  );
}

function Shelf({ title, count, grid, children }: { title: string; count?: string; grid?: boolean; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const nudge = (d: number) => row.current?.scrollBy({ left: d * row.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <section className="group/shelf">
      <div className="flex items-baseline gap-3 px-5 sm:px-10">
        <h2 className="text-[19px] font-semibold tracking-tight">{title}</h2>
        {count && <span className="text-label font-normal text-fg-3">{count}</span>}
        {!grid && (
          <span className="ml-auto hidden gap-1 opacity-0 transition group-hover/shelf:opacity-100 sm:flex">
            <button className="grid size-8 place-items-center rounded-full bg-white/10 hover:bg-white/20" onClick={() => nudge(-1)} aria-label="Scroll left"><Icon name="arrow" size={15} className="rotate-180" /></button>
            <button className="grid size-8 place-items-center rounded-full bg-white/10 hover:bg-white/20" onClick={() => nudge(1)} aria-label="Scroll right"><Icon name="arrow" size={15} /></button>
          </span>
        )}
      </div>
      <div
        ref={row}
        className={
          grid
            ? "mt-4 grid grid-cols-2 gap-x-4 gap-y-6 px-5 sm:grid-cols-3 sm:px-10 lg:grid-cols-4 2xl:grid-cols-6"
            : "-my-3 mt-1 flex snap-x gap-4 overflow-x-auto px-5 py-3 [scrollbar-width:none] sm:px-10 [&>*]:w-[min(68vw,290px)] [&>*]:shrink-0 [&>*]:snap-start [&>*]:scroll-ml-10"
        }
      >
        {children}
      </div>
    </section>
  );
}

function FilmCard({ film, onPlay, onParty }: { film: Film; onPlay: (f: Film) => void; onParty: (f: Film) => void }) {
  const art = useArt(film.art);
  const [clip, setClip] = useState<string | null>(null);
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(false);
  const tilt = useRef<HTMLDivElement>(null);

  // Rest the pointer on a poster and the film starts playing inside it, silently, from the middle.
  const enter = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || film.probe === "error") return;
    live.current = true;
    hover.current = setTimeout(async () => {
      const f = await openFilm(film);
      if (f && live.current) setClip(URL.createObjectURL(f));
    }, 550);
  };
  const stop = useCallback(() => {
    live.current = false;
    clearTimeout(hover.current);
    if (tilt.current) tilt.current.style.transform = "";
    setClip(null);
  }, []);
  useEffect(() => stop, [stop]);
  useEffect(() => () => void (clip && URL.revokeObjectURL(clip)), [clip]);
  const move = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || !tilt.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    tilt.current.style.transform = `perspective(700px) rotateY(${x * 9}deg) rotateX(${-y * 9}deg) scale(1.045)`;
  };
  const progress = film.position && film.duration ? (film.position / film.duration) * 100 : 0;

  return (
    <article className="group/card relative" onPointerEnter={enter} onPointerLeave={stop} data-testid="film-card" style={{ ["--tint" as never]: film.tint ?? "120 125 150" }}>
      <div className="relative" onPointerMove={move}>
        <div ref={tilt} className="relative aspect-video overflow-hidden rounded-2xl bg-ink-2 shadow-lg ring-1 ring-white/10 transition-[transform,box-shadow] duration-200 ease-out group-hover/card:shadow-[0_24px_60px_-12px_rgb(var(--tint)/.45)] group-hover/card:ring-[rgb(var(--tint)/.6)]">
          {art ? (
            <img src={art} alt="" className="size-full object-cover" />
          ) : (
            <div className="grid size-full place-items-center bg-[radial-gradient(circle_at_30%_20%,rgb(var(--tint)/.3),transparent_70%)] text-fg-3">
              <Icon name="film" size={30} className={film.probe ? "" : "animate-pulse"} />
            </div>
          )}
          {clip && <video src={clip} muted autoPlay playsInline loop className="absolute inset-0 size-full bg-transparent object-cover" onLoadedMetadata={(e) => (e.currentTarget.currentTime = (e.currentTarget.duration || 0) * 0.3)} />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
          <button className="absolute inset-0 grid place-items-center" onClick={() => onPlay(film)} aria-label={`Play ${film.title}${film.season !== undefined ? ` season ${film.season} episode ${film.episode}` : ""}`}>
            <span className="grid size-13 scale-75 place-items-center rounded-full bg-white/90 p-3.5 text-ink-0 opacity-0 transition duration-200 group-hover/card:scale-100 group-hover/card:opacity-100 group-focus-within/card:opacity-100">
              <Icon name="play" size={20} />
            </span>
          </button>
          {film.probe === "error" && <span className="absolute left-2.5 top-2.5 rounded-md bg-black/70 px-2 py-1 text-[11px] text-warn">Format not supported here</span>}
          {film.finished && !progress && (
            <span className="absolute left-2.5 top-2.5 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px]">
              <Icon name="check" size={12} /> Watched
            </span>
          )}
          {progress > 0 && (
            <div className="pointer-events-none absolute inset-x-3 bottom-2.5 h-1 overflow-hidden rounded-full bg-white/25">
              <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
            </div>
          )}
        </div>
      </div>
      <div className="mt-2.5 flex items-start gap-1 px-0.5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-medium" title={film.fileName}>{film.season !== undefined ? film.episodeTitle ?? `Episode ${film.episode}` : film.title}</h3>
          <p className="mt-0.5 truncate text-[12px] text-fg-3">{meta(film).join(" · ") || "\u00a0"}</p>
        </div>
        <span className="flex opacity-0 transition group-focus-within/card:opacity-100 group-hover/card:opacity-100 [@media(pointer:coarse)]:opacity-100">
          <button className="grid size-8 place-items-center rounded-full text-fg-2 hover:bg-white/10 hover:text-fg" title="Watch with friends" aria-label={`Watch ${film.title} with friends`} onClick={() => onParty(film)}>
            <Icon name="people" size={16} />
          </button>
          <button
            className="grid size-8 place-items-center rounded-full text-fg-2 hover:bg-white/10 hover:text-fg"
            title={film.position || film.finished ? "Mark as unwatched" : film.folderId ? "Mark as watched" : "Remove from the library"}
            aria-label={film.position || film.finished ? "Mark as unwatched" : film.folderId ? "Mark as watched" : "Remove from the library"}
            onClick={() => void (film.position || film.finished ? updateFilm(film.id, { position: 0, finished: undefined }) : film.folderId ? updateFilm(film.id, { finished: true }) : removeFilm(film.id))}
          >
            <Icon name={film.position || film.finished || film.folderId ? "check" : "close"} size={16} />
          </button>
        </span>
      </div>
    </article>
  );
}

function AddButtons({ remembers, onFolder, onPick, onFiles }: { remembers: boolean; onFolder: () => void; onPick: () => void; onFiles: (f: File[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      {remembers ? (
        <button className="btn-primary px-5 py-3" onClick={onFolder}>
          <Icon name="folder" size={17} /> Choose a folder
        </button>
      ) : null}
      <label className={`${remembers ? "btn-ghost" : "btn-primary"} cursor-pointer px-5 py-3`}>
        <Icon name="film" size={17} /> Choose files
        <input
          type="file"
          multiple
          accept="video/*,.mkv,.mov,.avi,.srt,.vtt"
          className="hidden"
          data-testid="pick-files"
          onClick={(e) => remembers && (e.preventDefault(), onPick())}
          onChange={(e) => (onFiles([...(e.target.files ?? [])]), (e.target.value = ""))} />
      </label>
    </div>
  );
}

function Empty({ remembers, onFolder, onPick, onFiles }: { remembers: boolean; onFolder: () => void; onPick: () => void; onFiles: (f: File[]) => void }) {
  return (
    <motion.section initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease }} className="mx-auto mt-[14vh] max-w-2xl px-5 text-center" data-testid="library-empty">
      <span className="mx-auto grid size-20 place-items-center rounded-[26px] bg-accent/15 text-accent ring-1 ring-accent/30">
        <Icon name="film" size={36} />
      </span>
      <h1 className="mt-7 text-balance text-[clamp(2rem,5vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.035em]">Turn a folder of films into your own cinema</h1>
      <p className="mx-auto mt-5 max-w-lg text-[16px] leading-relaxed text-fg-2">
        Pick where your films are, or drop them here. They play straight from this device, even offline. Nothing is uploaded, and there are no ads.
      </p>
      <div className="mt-8 flex justify-center">
        <AddButtons remembers={remembers} onFolder={onFolder} onPick={onPick} onFiles={onFiles} />
      </div>
      {!remembers && <p className="mt-5 text-label font-normal text-fg-3">This browser can&apos;t remember folders, so you&apos;ll pick files again next time. Your place in each film is kept.</p>}
    </motion.section>
  );
}

function PartyDialog({ film, onClose, onStart }: { film: Film; onClose: () => void; onStart: (f: Film, m: PartyMode) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const canStream = capabilities().captureStream;
  const go = async (m: PartyMode) => {
    setBusy(true);
    setErr(false);
    await onStart(film, m).catch(() => (setBusy(false), setErr(true)));
  };
  return (
    <Dialog title={`Watch “${film.title}” together`} onClose={onClose}>
      <p className="mt-1 text-label font-normal text-fg-2">This opens a private room with the film ready to go.</p>
      <div className="mt-5 space-y-2.5">
        <Option icon="screen" title="Stream it from this device" hint={canStream ? "Only you need the film. It goes straight to your friends, up to 4K." : "Needs Chrome, Edge, Firefox or the desktop app."} disabled={busy || !canStream} onClick={() => go("stream")} />
        <Option icon="film" title="Everyone has the file" hint="Each person plays their own copy in perfect sync, at full quality." disabled={busy} onClick={() => go("sync")} />
      </div>
      {err && <p className="mt-3 text-label text-bad" role="alert">Can&apos;t reach the room server. If it was asleep, try again in a minute. The desktop app has its own.</p>}
    </Dialog>
  );
}

function Option({ icon, title, hint, onClick, disabled }: { icon: "screen" | "film"; title: string; hint: string; onClick: () => void; disabled: boolean }) {
  return (
    <button disabled={disabled} onClick={onClick} className="flex w-full items-center gap-4 rounded-2xl bg-white/[0.05] p-4 text-left ring-1 ring-white/[0.08] transition hover:bg-white/10 hover:ring-accent/50 disabled:opacity-40">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent">
        <Icon name={icon} size={20} />
      </span>
      <span>
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-fg-2">{hint}</span>
      </span>
    </button>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <motion.div initial={{ y: 24, scale: 0.97 }} animate={{ y: 0, scale: 1 }} transition={{ duration: 0.35, ease }} className="mat-thick w-full max-w-md rounded-[26px] p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-start gap-3">
          <h2 className="flex-1 text-[19px] font-semibold tracking-tight">{title}</h2>
          <button className="grid size-8 place-items-center rounded-full text-fg-2 hover:bg-white/10" onClick={onClose} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
}
