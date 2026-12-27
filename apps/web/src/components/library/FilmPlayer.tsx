"use client";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../Icon";
import { SEATS_UI, type SeatId } from "./seats";
import { formatTime } from "@/lib/hooks";
import { openFilm, openSubtitle, updateFilm, type Film } from "@/lib/library";
import { cueAt, readSubtitles, type Cue } from "@/lib/subtitles";
import { qualityLabel } from "@/lib/titles";

const Theatre3D = dynamic(() => import("../Theatre3D").then((m) => m.Theatre3D), { ssr: false });
const ease = [0.22, 1, 0.36, 1] as const;
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

interface PlayerPrefs {
  volume: number;
  subSize: number;
  subsOn: boolean;
  seats: boolean;
  seat: SeatId;
  night: boolean;
  glow: boolean;
}
const PKEY = "ah.player.v1";
const DEFAULTS: PlayerPrefs = { volume: 1, subSize: 1, subsOn: true, seats: false, seat: "middle", night: false, glow: true };
function loadPrefs(): PlayerPrefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PKEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

export function FilmPlayer({ film, next, onClose, onPlay, onParty }: {
  film: Film;
  next?: Film;
  onClose: () => void;
  onPlay: (f: Film) => void;
  onParty: (f: Film) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<"file" | "decode" | null>(null);
  const [silent, setSilent] = useState(false);
  const [prefs, setPrefsState] = useState(loadPrefs);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [now, setNow] = useState(film.position ?? 0);
  const [dur, setDur] = useState(film.duration ?? 0);
  const [rate, setRate] = useState(1);
  const [fill, setFill] = useState(false);
  const [visible, setVisible] = useState(true);
  const [menu, setMenu] = useState<"subs" | "seat" | "more" | null>(null);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [subName, setSubName] = useState<string | null>(null);
  const [subDelay, setSubDelay] = useState(0);
  const [ended, setEnded] = useState(false);
  const [flash, setFlash] = useState<{ icon: IconName; text?: string; key: number } | null>(null);
  const [no3d, setNo3d] = useState(false);
  const setPrefs = useCallback((p: Partial<PlayerPrefs>) => {
    setPrefsState((old) => {
      const n = { ...old, ...p };
      try {
        localStorage.setItem(PKEY, JSON.stringify(n));
      } catch {
        /* private mode */
      }
      return n;
    });
  }, []);
  const seats = prefs.seats && !no3d;

  /* ---------- open the file ---------- */
  useEffect(() => {
    let gone = false;
    let made: string | null = null;
    openFilm(film, true).then((f) => {
      if (gone) return;
      if (!f) return setProblem("file");
      made = URL.createObjectURL(f);
      setUrl(made);
    });
    const first = film.subs[0];
    if (first)
      openSubtitle(film, first).then(async (f) => {
        if (!f || gone) return;
        const parsed = await readSubtitles(f);
        if (!gone && parsed.length) (setCues(parsed), setSubName(first.name));
      });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [film.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- progress ---------- */
  const save = useCallback(() => {
    if (!video?.duration || !isFinite(video.duration) || video.currentTime < 5) return;
    const finished = video.ended || video.currentTime / video.duration > 0.94;
    void updateFilm(film.id, { position: finished ? 0 : video.currentTime, finished: finished || undefined, watchedAt: Date.now(), duration: video.duration });
  }, [video, film.id]);
  useEffect(() => {
    const id = setInterval(() => video && !video.paused && save(), 10_000);
    const hide = () => document.hidden && save();
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", hide);
      save();
    };
  }, [save, video]);

  /* ---------- sound: up to 200%, optional night mode ---------- */
  const audio = useRef<{ ctx: AudioContext; gain: GainNode; comp: DynamicsCompressorNode } | null>(null);
  useEffect(() => {
    if (!video) return;
    // The browser's own path is used until boost or night mode actually needs processing.
    if (!audio.current && (prefs.volume > 1 || prefs.night)) {
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      ctx.createMediaElementSource(video).connect(comp).connect(gain).connect(ctx.destination);
      audio.current = { ctx, gain, comp };
    }
    const a = audio.current;
    if (a) {
      void a.ctx.resume();
      a.comp.threshold.value = prefs.night ? -42 : -3;
      a.comp.ratio.value = prefs.night ? 9 : 4;
      a.comp.knee.value = prefs.night ? 28 : 3;
      video.volume = 1;
      a.gain.gain.setTargetAtTime(prefs.volume, a.ctx.currentTime, 0.02);
    } else video.volume = Math.min(1, prefs.volume);
  }, [video, prefs.volume, prefs.night]);
  useEffect(
    () => () => {
      void audio.current?.ctx.close();
      audio.current = null;
    },
    [],
  );

  /* ---------- actions ---------- */
  const say = (icon: IconName, text?: string) => setFlash({ icon, text, key: Date.now() });
  const toggle = useCallback(() => {
    if (!video) return;
    if (video.paused) (video.play().catch(() => {}), say("play"));
    else (video.pause(), say("pause"));
  }, [video]);
  const seekTo = useCallback(
    (t: number) => {
      if (!video) return;
      video.currentTime = Math.max(0, Math.min(video.duration || 0, t));
      setNow(video.currentTime);
      setEnded(false);
    },
    [video],
  );
  const skip = useCallback((d: number) => (video && seekTo(video.currentTime + d), say(d < 0 ? "back10" : "fwd10", `${d > 0 ? "+" : "−"}${Math.abs(d)}s`)), [video, seekTo]);
  const changeRate = useCallback((r: number) => {
    setRate(r);
    if (video) video.playbackRate = r;
    say("play", `${r}×`);
  }, [video]);
  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) return void document.exitFullscreen();
    const el = root.current as (HTMLElement & { webkitRequestFullscreen?(): void }) | null;
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el?.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else (video as unknown as { webkitEnterFullscreen?(): void })?.webkitEnterFullscreen?.(); // iPhone
  }, [video]);
  const pip = useCallback(() => {
    if (document.pictureInPictureElement) void document.exitPictureInPicture();
    else video?.requestPictureInPicture?.().catch(() => {});
  }, [video]);

  /* ---------- auto-hide ---------- */
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const poke = useCallback(() => {
    setVisible(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(false), 2800);
  }, []);
  useEffect(() => {
    poke();
    return () => clearTimeout(timer.current);
  }, [poke]);
  /** On touch screens the first tap only brings the controls back. */
  const reveal = useRef(false);
  const chrome = visible || !playing || !!menu || !!problem;

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input:not([type=range]),textarea,select") || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      // A focused button keeps Space and Enter for itself.
      if ((e.key === " " || e.key === "Enter") && t.closest("button,label,a")) return poke();
      const act: Record<string, () => void> = {
        " ": toggle,
        k: toggle,
        arrowleft: () => skip(-10),
        arrowright: () => skip(10),
        j: () => skip(-30),
        l: () => skip(30),
        arrowup: () => setPrefs({ volume: Math.min(2, Math.round((prefs.volume + 0.1) * 10) / 10) }),
        arrowdown: () => setPrefs({ volume: Math.max(0, Math.round((prefs.volume - 0.1) * 10) / 10) }),
        m: () => setPrefs({ volume: prefs.volume ? 0 : 1 }),
        f: fullscreen,
        p: pip,
        t: () => setPrefs({ seats: !prefs.seats }),
        c: () => setPrefs({ subsOn: !prefs.subsOn }),
        n: () => next && onPlay(next),
        ",": () => video?.paused && seekTo(video.currentTime - 1 / 24),
        ".": () => video?.paused && seekTo(video.currentTime + 1 / 24),
        escape: () => (menu ? setMenu(null) : document.fullscreenElement ? void document.exitFullscreen() : onClose()),
      };
      const fn = act[k] ?? (/^\d$/.test(k) && dur ? () => seekTo((dur * Number(k)) / 10) : undefined);
      if (!fn) return;
      e.preventDefault();
      poke();
      fn();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [toggle, skip, fullscreen, pip, prefs, setPrefs, next, onPlay, video, seekTo, menu, onClose, dur, poke]);

  /* ---------- system: media keys, keep the display awake ---------- */
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const art = film.art ? URL.createObjectURL(film.art) : null;
    ms.metadata = new MediaMetadata({ title: film.title, artist: film.season ? `Season ${film.season}, episode ${film.episode}` : film.year ? String(film.year) : "", artwork: art ? [{ src: art, type: "image/jpeg" }] : [] });
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ["play", () => void video?.play()],
      ["pause", () => video?.pause()],
      ["seekbackward", () => skip(-10)],
      ["seekforward", () => skip(10)],
      ["nexttrack", next ? () => onPlay(next) : null],
    ];
    const setAll = (on: boolean) =>
      handlers.forEach(([a, h]) => {
        try {
          ms.setActionHandler(a, on ? h : null);
        } catch {
          /* action not supported here */
        }
      });
    setAll(true);
    return () => {
      setAll(false);
      ms.metadata = null;
      if (art) URL.revokeObjectURL(art);
    };
  }, [film, video, skip, next, onPlay]);
  useEffect(() => {
    if (!playing) return;
    let lock: WakeLockSentinel | null = null;
    let off = false;
    const get = () =>
      navigator.wakeLock
        ?.request("screen")
        .then((l) => (off ? void l.release() : (lock = l)))
        .catch(() => {});
    const again = () => !document.hidden && get();
    get();
    document.addEventListener("visibilitychange", again);
    return () => {
      off = true;
      document.removeEventListener("visibilitychange", again);
      void lock?.release();
    };
  }, [playing]);

  /* ---------- sound the browser can't decode (Dolby, DTS) ---------- */
  useEffect(() => {
    if (!video || !playing) return;
    const t = setTimeout(() => {
      const v = video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number };
      if (v.webkitAudioDecodedByteCount === 0 && v.currentTime > 2) setSilent(true);
    }, 5000);
    return () => clearTimeout(t);
  }, [video, playing]);

  const subText = cues && prefs.subsOn ? cueAt(cues, now - subDelay) : "";
  async function pickSubs(f: File) {
    const parsed = await readSubtitles(f);
    if (!parsed.length) return say("subtitles", "No subtitles found in that file");
    setCues(parsed);
    setSubName(f.name);
    setPrefs({ subsOn: true });
    setSubDelay(0);
  }

  return (
    <motion.div
      ref={root}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.45, ease }}
      className={`fixed inset-0 z-50 select-none overflow-hidden bg-black ${chrome ? "" : "cursor-none"}`}
      onPointerMove={poke}
      onPointerDown={poke}
      data-testid="film-player"
      role="dialog"
      aria-label={`Playing ${film.title}`}
    >
      {prefs.glow && !seats && video && !fill && <Glow video={video} />}
      {url && (
        <video
          ref={setVideo}
          src={url}
          playsInline
          autoPlay
          className={`absolute inset-0 size-full !bg-transparent ${fill ? "object-cover" : "object-contain"}`}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDur(isFinite(v.duration) ? v.duration : 0);
            v.playbackRate = rate;
            if (film.position && film.position < v.duration - 5) v.currentTime = film.position;
          }}
          onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
          onPlay={() => (setPlaying(true), setEnded(false))}
          onPause={() => (setPlaying(false), save())}
          onWaiting={() => setWaiting(true)}
          onPlaying={() => setWaiting(false)}
          onCanPlay={() => setWaiting(false)}
          onEnded={() => (setEnded(true), save())}
          onError={() => setProblem("decode")}
        />
      )}
      {seats && video && <Theatre3D video={video} seat={prefs.seat} className="absolute inset-0" onFailed={() => (setNo3d(true), say("seats", "3D isn't available on this device"))} />}
      {/* click to pause, double-click for fullscreen; in the 3D hall dragging looks around instead */}
      {!seats && <div className="absolute inset-0" onPointerDownCapture={(e) => (reveal.current = e.pointerType === "touch" && !chrome)} onClick={() => (menu ? setMenu(null) : !reveal.current && toggle())} onDoubleClick={fullscreen} data-testid="film-surface" />}

      {waiting && !problem && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="size-10 animate-spin rounded-full border-2 border-white/20 border-t-white" />
        </div>
      )}

      {subText && (
        <div className="pointer-events-none absolute inset-x-0 flex justify-center px-6 transition-[bottom] duration-300" style={{ bottom: chrome ? 128 : "7%" }}>
          <p
            className="max-w-[85%] whitespace-pre-line rounded-lg bg-black/45 px-3 py-1 text-center font-medium leading-snug text-white [text-shadow:0_1px_3px_#000]"
            style={{ fontSize: `calc(clamp(16px, 2.5vw, 38px) * ${prefs.subSize})` }}
            data-testid="subtitle"
          >
            {subText}
          </p>
        </div>
      )}

      <AnimatePresence>
        {flash && (
          <motion.div key={flash.key} initial={{ opacity: 0.95, scale: 0.8 }} animate={{ opacity: 0, scale: 1.25 }} transition={{ duration: 0.75, ease: "easeOut" }} className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="flex flex-col items-center gap-1 rounded-3xl bg-black/55 px-6 py-5 text-white">
              <Icon name={flash.icon} size={34} />
              {flash.text && <span className="text-label">{flash.text}</span>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {problem && (
        <div className="absolute inset-0 grid place-items-center bg-ink-0/90 p-6 text-center">
          <div className="max-w-md">
            <Icon name="film" size={30} className="mx-auto text-fg-2" />
            <h2 className="mt-3 text-heading">{problem === "file" ? `Can't open “${film.title}”` : "This film's format isn't supported here"}</h2>
            <p className="mt-2 text-label font-normal leading-relaxed text-fg-2">
              {problem === "file"
                ? "It may have been moved, or it's on a drive that isn't connected. If you picked it before restarting the browser, add it again. Your place is saved."
                : "Your browser or app can't decode this video. MP4 and MKV files with H.264 video play almost everywhere; HEVC (H.265) depends on your graphics card."}
            </p>
            <button className="btn-primary mt-5" onClick={onClose}>
              Back to my films
            </button>
          </div>
        </div>
      )}
      {silent && (
        <div className="absolute left-1/2 top-20 z-10 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-black/75 py-2 pl-4 pr-2 text-label text-warn" role="status">
          <span className="max-w-[60vw]">No sound? This film&apos;s audio (often Dolby or DTS) can&apos;t be decoded here. A version with AAC or Opus sound will work.</span>
          <button className="grid size-8 place-items-center rounded-full hover:bg-white/10" onClick={() => setSilent(false)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      <AnimatePresence>
        {ended && next && (
          <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="mat-thick absolute bottom-32 right-5 z-10 w-72 rounded-2xl p-4">
            <p className="meta">Up next</p>
            <p className="mt-1 text-heading">{next.season ? `S${next.season} E${next.episode}${next.episodeTitle ? ` · ${next.episodeTitle}` : ""}` : next.title}</p>
            <button className="btn-primary mt-3 w-full" onClick={() => onPlay(next)}>
              <Icon name="play" size={15} /> Play
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {chrome && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
            <div className="flex items-start gap-3 bg-gradient-to-b from-black/80 to-transparent px-4 pb-16 pt-4 safe-t sm:px-7">
              <Btn icon="arrow" label="Back to my films" onClick={onClose} className="-scale-x-100" />
              <div className="min-w-0 pt-1.5">
                <h1 className="truncate text-[17px] font-semibold tracking-tight">{film.title}</h1>
                <p className="text-[12px] text-fg-2">
                  {[film.season && `S${film.season} E${film.episode}`, film.episodeTitle, film.year, qualityLabel(film.height ?? video?.videoHeight, film.width ?? video?.videoWidth)].filter(Boolean).join(" · ")}
                </p>
              </div>
              <button className="btn-ghost pointer-events-auto ml-auto" onClick={() => (save(), onParty(film))}>
                <Icon name="people" size={16} /> <span className="hidden sm:inline">Watch with friends</span>
              </button>
            </div>

            <div className="bg-gradient-to-t from-black/90 via-black/50 to-transparent px-4 pb-4 pt-20 safe-b sm:px-7">
              <Timeline url={url} now={now} dur={dur} video={video} onSeek={seekTo} />
              <div className="pointer-events-auto mt-1 flex items-center gap-0.5 sm:gap-1">
                <Btn icon={playing ? "pause" : "play"} label={playing ? "Pause" : "Play"} onClick={toggle} big />
                <Btn icon="back10" label="Back 10 seconds" onClick={() => skip(-10)} />
                <Btn icon="fwd10" label="Forward 10 seconds" onClick={() => skip(10)} />
                {next && <Btn icon="next" label="Next" onClick={() => onPlay(next)} />}
                <div className="hidden items-center sm:flex">
                  <Btn icon={prefs.volume ? "volume" : "volumeOff"} label="Mute" onClick={() => setPrefs({ volume: prefs.volume ? 0 : 1 })} />
                  <input
                    type="range"
                    className="slider w-20"
                    min={0}
                    max={2}
                    step={0.05}
                    value={prefs.volume}
                    style={{ ["--fill" as never]: `${prefs.volume * 50}%` }}
                    onChange={(e) => setPrefs({ volume: Number(e.target.value) })}
                    aria-label="Volume"
                    title="Up to 200%"
                  />
                  <span className={`stat ml-1.5 w-9 ${prefs.volume > 1 ? "text-warn" : ""}`}>{Math.round(prefs.volume * 100)}%</span>
                </div>
                <span className="stat ml-1 whitespace-nowrap" data-testid="film-time">
                  {formatTime(now)} <span className="hidden text-fg-3 min-[420px]:inline">/ {formatTime(dur)}</span>
                </span>

                <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
                  <div className="relative">
                    <Btn icon="seats" label="Cinema seats (3D)" active={seats} onClick={() => (seats ? setMenu(menu === "seat" ? null : "seat") : (setNo3d(false), setPrefs({ seats: true }), setMenu("seat")))} testid="seats-toggle" />
                    <Menu open={menu === "seat"}>
                      <p className="meta px-2 pb-1.5 pt-1">Where do you want to sit?</p>
                      <div className="grid grid-cols-2 gap-1">
                        {SEATS_UI.map((s) => (
                          <Choice key={s.id} on={prefs.seat === s.id} onClick={() => setPrefs({ seat: s.id })}>
                            {s.label}
                          </Choice>
                        ))}
                      </div>
                      <p className="px-2 pt-2 text-[11px] text-fg-3">Drag to look around, scroll to lean in.</p>
                      <button className="btn-ghost mt-2 w-full py-2" onClick={() => (setPrefs({ seats: false }), setMenu(null))}>
                        Leave the cinema
                      </button>
                    </Menu>
                  </div>
                  <div className="relative">
                    <Btn icon="subtitles" label="Subtitles" active={!!cues && prefs.subsOn} onClick={() => setMenu(menu === "subs" ? null : "subs")} />
                    <Menu open={menu === "subs"}>
                      <p className="meta px-2 pb-1.5 pt-1">Subtitles</p>
                      <Choice on={!cues || !prefs.subsOn} onClick={() => setPrefs({ subsOn: false })}>
                        Off
                      </Choice>
                      {film.subs.map((s) => (
                        <Choice
                          key={s.name}
                          on={prefs.subsOn && subName === s.name}
                          onClick={async () => {
                            const f = await openSubtitle(film, s);
                            if (f) void pickSubs(new File([f], s.name));
                          }}
                        >
                          {s.label}
                        </Choice>
                      ))}
                      {subName && !film.subs.some((s) => s.name === subName) && (
                        <Choice on={prefs.subsOn} onClick={() => setPrefs({ subsOn: true })}>
                          {subName}
                        </Choice>
                      )}
                      <label className="block cursor-pointer rounded-lg px-2.5 py-2 text-label text-accent hover:bg-white/5">
                        Add a subtitle file…
                        <input type="file" accept=".srt,.vtt" className="hidden" onChange={(e) => e.target.files?.[0] && pickSubs(e.target.files[0])} />
                      </label>
                      <Stepper label="Size" value={`${Math.round(prefs.subSize * 100)}%`} down={() => setPrefs({ subSize: Math.max(0.6, prefs.subSize - 0.1) })} up={() => setPrefs({ subSize: Math.min(2, prefs.subSize + 0.1) })} />
                      <Stepper label="Delay" value={`${subDelay > 0 ? "+" : ""}${subDelay.toFixed(2)}s`} down={() => setSubDelay((d) => d - 0.25)} up={() => setSubDelay((d) => d + 0.25)} />
                    </Menu>
                  </div>
                  <div className="relative">
                    <Btn icon="settings" label="Playback options" onClick={() => setMenu(menu === "more" ? null : "more")} />
                    <Menu open={menu === "more"}>
                      <p className="meta px-2 pb-1.5 pt-1">Speed</p>
                      <div className="grid grid-cols-3 gap-1">
                        {RATES.map((r) => (
                          <Choice key={r} on={rate === r} onClick={() => changeRate(r)}>
                            {r}×
                          </Choice>
                        ))}
                      </div>
                      <div className="my-2 h-px bg-white/10" />
                      <Choice on={prefs.night} onClick={() => setPrefs({ night: !prefs.night })}>
                        Night mode: even out loud scenes
                      </Choice>
                      <Choice on={fill} onClick={() => setFill(!fill)}>
                        Fill the screen
                      </Choice>
                      <Choice on={prefs.glow} onClick={() => setPrefs({ glow: !prefs.glow })}>
                        Light around the picture
                      </Choice>
                    </Menu>
                  </div>
                  {typeof document !== "undefined" && document.pictureInPictureEnabled && (
                    <span className="hidden sm:block">
                      <Btn icon="pip" label="Picture in picture" onClick={pip} />
                    </span>
                  )}
                  <Btn icon="expand" label="Full screen" onClick={fullscreen} />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */

/** Seek bar with a live frame preview, read from a second copy of the same local file. */
function Timeline({ url, now, dur, video, onSeek }: { url: string | null; now: number; dur: number; video: HTMLVideoElement | null; onSeek: (t: number) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [armed, setArmed] = useState(false);
  const wanted = useRef<number | null>(null);
  const shown = scrub ?? now;
  const pct = dur ? Math.min(100, (shown / dur) * 100) : 0;

  const at = (e: React.PointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
  };
  // One seek at a time: the newest position wins once the previous frame has arrived.
  const show = (t: number) => {
    const p = preview.current;
    if (!p || p.seeking || p.readyState < 1) wanted.current = t;
    else p.currentTime = t;
  };
  const flush = () => {
    if (wanted.current !== null && preview.current) {
      preview.current.currentTime = wanted.current;
      wanted.current = null;
    }
  };
  const ratio = video?.videoWidth ? video.videoWidth / video.videoHeight : 16 / 9;
  const left = dur && hover !== null ? (hover / dur) * 100 : 0;

  return (
    <div
      ref={bar}
      className="group/bar pointer-events-auto relative flex h-6 cursor-pointer touch-none items-center"
      onPointerEnter={() => setArmed(true)}
      onPointerMove={(e) => {
        const t = at(e);
        setHover(t);
        show(t);
        if (scrub !== null) setScrub(t);
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setScrub(at(e));
      }}
      onPointerUp={(e) => {
        if (scrub !== null) onSeek(at(e));
        setScrub(null);
        if (e.pointerType === "touch") setHover(null);
      }}
      onPointerCancel={() => (setScrub(null), setHover(null))}
      onPointerLeave={() => scrub === null && setHover(null)}
      role="slider"
      tabIndex={0}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(dur)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={formatTime(shown)}
      data-testid="film-timeline"
    >
      <div className="h-1 w-full overflow-hidden rounded-full bg-white/20 transition-[height] duration-150 group-hover/bar:h-1.5">
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <span className="absolute size-3.5 -translate-x-1/2 scale-0 rounded-full bg-white shadow-lg transition-transform group-hover/bar:scale-100" style={{ left: `${pct}%` }} />
      <div
        className={`pointer-events-none absolute bottom-7 -translate-x-1/2 transition-opacity ${hover === null ? "opacity-0" : "opacity-100"}`}
        style={{ left: `clamp(100px, ${left}%, calc(100% - 100px))` }}
        data-testid="film-preview"
      >
        <div className="overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/20" style={{ width: 200, aspectRatio: ratio }}>
          {armed && url && <video ref={preview} src={url} muted playsInline preload="auto" className="size-full object-contain" onSeeked={flush} onLoadedMetadata={flush} />}
        </div>
        <p className="stat mt-1.5 text-center text-white">{formatTime(hover ?? 0)}</p>
      </div>
    </div>
  );
}

/** Soft light around the picture: the film itself, tiny and blurred, behind the real one. */
function Glow({ video }: { video: HTMLVideoElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    ctx.globalAlpha = 0.25; // blend over time so cuts fade instead of flashing
    const draw = () => !document.hidden && video.readyState >= 2 && ctx.drawImage(video, 0, 0, 32, 18);
    const id = setInterval(draw, 80);
    return () => clearInterval(id);
  }, [video]);
  return <canvas ref={ref} width={32} height={18} className="ambient-light pointer-events-none absolute inset-0 size-full scale-110 opacity-50 blur-[70px] saturate-150" />;
}

function Btn({ icon, label, onClick, big, active, className = "", testid }: { icon: IconName; label: string; onClick: () => void; big?: boolean; active?: boolean; className?: string; testid?: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid={testid}
      className={`pointer-events-auto grid shrink-0 place-items-center rounded-full transition hover:bg-white/15 active:scale-90 ${big ? "size-11 sm:size-12" : "size-9 sm:size-10"} ${active ? "text-accent" : "text-fg"}`}
    >
      <Icon name={icon} size={big ? 26 : 21} className={className} />
    </button>
  );
}

function Menu({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: 8, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: 0.18, ease }}
          className="mat-thick scroll-thin !fixed bottom-[104px] right-4 max-h-[60vh] w-64 overflow-y-auto rounded-2xl p-2 sm:right-7"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-label transition hover:bg-white/10 ${on ? "bg-white/10 text-fg" : "text-fg-2"}`}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {on && <Icon name="check" size={14} className="shrink-0 text-accent" />}
    </button>
  );
}

function Stepper({ label, value, down, up }: { label: string; value: string; down: () => void; up: () => void }) {
  return (
    <div className="flex items-center px-2.5 py-1 text-label text-fg-2">
      <span className="flex-1">{label}</span>
      <button className="grid size-7 place-items-center rounded-full hover:bg-white/10" onClick={down} aria-label={`${label}: less`}>
        −
      </button>
      <span className="stat w-14 text-center">{value}</span>
      <button className="grid size-7 place-items-center rounded-full hover:bg-white/10" onClick={up} aria-label={`${label}: more`}>
        +
      </button>
    </div>
  );
}
