"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { expectedPosition, type PlaybackState } from "@afterhours/protocol";
import { Icon } from "../Icon";
import { formatTime, usePrefs, useSession } from "@/lib/hooks";
import { fingerprintFile } from "@/lib/media";
import type { Session } from "@/lib/session";

/* ------------------------------------------------------------------ */
/* Player adapters                                                     */
/* ------------------------------------------------------------------ */

interface Adapter {
  time(): number;
  duration(): number;
  isPlaying(): boolean;
  isBuffering(): boolean;
  play(): void;
  pause(): void;
  seek(t: number): void;
  setRate(r: number): void;
  setVolume(v: number): void; // 0..1
}

let ytReady: Promise<void> | null = null;
function loadYouTubeApi() {
  if (ytReady) return ytReady;
  ytReady = new Promise((resolve) => {
    if ((window as any).YT?.Player) return resolve();
    (window as any).onYouTubeIframeAPIReady = () => resolve();
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    document.head.appendChild(s);
  });
  return ytReady;
}

/**
 * Keeps a local player locked to the room's authoritative playback state.
 * Small drift (<0.6s while playing) is left alone so playback never stutters;
 * anything larger is corrected with a single seek.
 */
function useSync(adapter: Adapter | null, pb: PlaybackState, serverNow: () => number, onEnded: () => void) {
  const pbRef = useRef(pb);
  pbRef.current = pb;
  useEffect(() => {
    if (!adapter) return;
    const tick = () => {
      const p = pbRef.current;
      const expected = expectedPosition(p, serverNow());
      const dur = adapter.duration();
      if (dur && expected >= dur - 0.25 && p.playing) return;
      if (p.playing && !adapter.isPlaying() && !adapter.isBuffering()) adapter.play();
      if (!p.playing && adapter.isPlaying()) adapter.pause();
      const drift = adapter.time() - expected;
      if (Math.abs(drift) > (p.playing ? 0.6 : 0.2) && !adapter.isBuffering()) adapter.seek(expected);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [adapter, serverNow]);
  useEffect(() => {
    adapter?.setRate(pb.rate);
  }, [adapter, pb.rate]);
  useEffect(() => {
    // apply immediately on discrete actions (play / pause / seek)
    if (!adapter) return;
    const expected = expectedPosition(pb, serverNow());
    if (Math.abs(adapter.time() - expected) > 0.3) adapter.seek(expected);
    if (pb.playing) adapter.play();
    else adapter.pause();
  }, [adapter, pb.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return onEnded;
}

/* ------------------------------------------------------------------ */
/* Stage player                                                        */
/* ------------------------------------------------------------------ */

export function Player({ session, theatre, onTheatre, onFullscreen, fullscreen, onVideoEl, overlay }: {
  session: Session;
  theatre: boolean;
  onTheatre: () => void;
  onFullscreen: () => void;
  fullscreen: boolean;
  onVideoEl?: (el: HTMLVideoElement | null) => void;
  /** Drawn over the picture but under the controls (the 3D cinema). */
  overlay?: React.ReactNode;
}) {
  const pb = useSession(session, (s) => s.playback)!;
  const speaking = useSession(session, (s) => s.speaking);
  const selfId = useSession(session, (s) => s.selfId);
  const prefs = usePrefs();
  const [adapter, setAdapter] = useState<Adapter | null>(null);
  const [volume, setVolume] = useState(0.8);
  const serverNow = useCallback(() => session.signal.serverNow(), [session]);
  const othersSpeaking = Object.keys(speaking).some((id) => id !== selfId);

  useSync(adapter, pb, serverNow, () => session.ended());

  // Audio ducking: lower the film while friends talk.
  useEffect(() => {
    adapter?.setVolume(prefs.ducking && othersSpeaking ? volume * 0.3 : volume);
  }, [adapter, volume, othersSpeaking, prefs.ducking]);

  const source = pb.source;
  return (
    <div className="group/player relative size-full overflow-hidden bg-black" data-testid="player">
      {source?.kind === "youtube" && <YouTubeSurface key="yt" videoId={source.videoId} pb={pb} serverNow={serverNow} onAdapter={setAdapter} onEnded={() => session.ended()} session={session} />}
      {source?.kind === "local" && <LocalSurface key={source.fingerprint} source={source} pb={pb} serverNow={serverNow} onAdapter={setAdapter} onEnded={() => session.ended()} onVideoEl={onVideoEl} />}
      {overlay}
      {source && (
        <Controls
          session={session}
          adapter={adapter}
          pb={pb}
          serverNow={serverNow}
          volume={volume}
          setVolume={setVolume}
          theatre={theatre}
          onTheatre={onTheatre}
          fullscreen={fullscreen}
          onFullscreen={onFullscreen}
          ducked={prefs.ducking && othersSpeaking}
        />
      )}
    </div>
  );
}

function YouTubeSurface({ videoId, pb, serverNow, onAdapter, onEnded, session }: {
  videoId: string;
  pb: PlaybackState;
  serverNow: () => number;
  onAdapter: (a: Adapter | null) => void;
  onEnded: () => void;
  session: Session;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YT.Player | null>(null);
  const [error, setError] = useState<number | null>(null);
  const loadedId = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadYouTubeApi().then(() => {
      if (cancelled || !host.current) return;
      const el = document.createElement("div");
      host.current.appendChild(el);
      loadedId.current = videoId;
      player.current = new YT.Player(el, {
        host: "https://www.youtube-nocookie.com",
        videoId,
        width: "100%",
        height: "100%",
        playerVars: {
          controls: 0,
          disablekb: 1,
          rel: 0,
          playsinline: 1,
          iv_load_policy: 3,
          modestbranding: 1,
          fs: 0,
          origin: location.origin,
          start: Math.floor(expectedPosition(pb, serverNow())),
        },
        events: {
          onReady: (e) => {
            const p = e.target;
            onAdapter({
              time: () => p.getCurrentTime?.() ?? 0,
              duration: () => p.getDuration?.() ?? 0,
              isPlaying: () => p.getPlayerState?.() === YT.PlayerState.PLAYING,
              isBuffering: () => p.getPlayerState?.() === YT.PlayerState.BUFFERING,
              play: () => p.playVideo(),
              pause: () => p.pauseVideo(),
              seek: (t) => p.seekTo(t, true),
              setRate: (r) => p.setPlaybackRate(r),
              setVolume: (v) => p.setVolume(Math.round(v * 100)),
            });
          },
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.ENDED) onEnded();
            if (e.data === YT.PlayerState.PLAYING) setError(null);
          },
          onError: (e) => setError(e.data as number),
        },
      });
    });
    return () => {
      cancelled = true;
      onAdapter(null);
      player.current?.destroy();
      player.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (player.current && loadedId.current !== videoId) {
      loadedId.current = videoId;
      setError(null);
      player.current.loadVideoById(videoId, 0);
    }
  }, [videoId]);

  return (
    <>
      <div ref={host} className="absolute inset-0 [&>iframe]:size-full" />
      {/* The iframe never receives pointer events, so every action goes through the synced controls. */}
      <div className="absolute inset-0" />
      {error !== null && (
        <div className="absolute inset-0 grid place-items-center bg-ink-0/90 p-6 text-center">
          <div>
            <Icon name="youtube" size={28} className="mx-auto text-fg-2" />
            <h3 className="mt-3 text-heading">{error === 101 || error === 150 ? "This video can't be played outside YouTube" : "This video isn't available"}</h3>
            <p className="mt-1.5 text-label font-normal text-fg-2">The owner restricts embedding, or it's private, removed or region-locked.</p>
            <div className="mt-5 flex justify-center gap-2">
              <a className="btn-ghost" href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noreferrer noopener">
                Open on YouTube
              </a>
              <button className="btn-primary" onClick={() => session.next()}>
                Skip
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function srtToVtt(srt: string) {
  return "WEBVTT\n\n" + srt.replace(/\r/g, "").replace(/(\d+:\d+:\d+),(\d+)/g, "$1.$2");
}

function LocalSurface({ source, pb, serverNow, onAdapter, onEnded, onVideoEl }: {
  source: Extract<NonNullable<PlaybackState["source"]>, { kind: "local" }>;
  pb: PlaybackState;
  serverNow: () => number;
  onAdapter: (a: Adapter | null) => void;
  onEnded: () => void;
  onVideoEl?: (el: HTMLVideoElement | null) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string | null>(() => localFiles.get(source.fingerprint) ?? null);
  const [status, setStatus] = useState<string | null>(null);
  const [subs, setSubs] = useState<string | null>(null);

  useEffect(() => {
    const v = video.current;
    if (!v || !url) return;
    onVideoEl?.(v);
    onAdapter({
      time: () => v.currentTime,
      duration: () => v.duration || 0,
      isPlaying: () => !v.paused && !v.ended,
      isBuffering: () => v.readyState < 3 && !v.paused,
      play: () => void v.play().catch(() => {}),
      pause: () => v.pause(),
      seek: (t) => (v.currentTime = t),
      setRate: (r) => (v.playbackRate = r),
      setVolume: (x) => (v.volume = x),
    });
    return () => {
      onAdapter(null);
      onVideoEl?.(null);
    };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  async function pick(file: File) {
    setStatus("Checking the file…");
    const fp = await fingerprintFile(file);
    if (fp !== source.fingerprint) {
      setStatus(`That's a different file from "${source.fileName}". Everyone needs the exact same copy.`);
      return;
    }
    const u = URL.createObjectURL(file);
    localFiles.set(fp, u);
    setStatus(null);
    setUrl(u);
  }

  if (!url)
    return (
      <div className="absolute inset-0 grid place-items-center p-6 text-center">
        <div className="max-w-sm">
          <Icon name="film" size={28} className="mx-auto text-fg-2" />
          <h3 className="mt-3 text-heading">Open “{source.fileName}”</h3>
          <p className="mt-1.5 text-label font-normal text-fg-2">
            Everyone plays their own copy, kept in sync. Nothing is uploaded. Choose the same file ({(source.size / 1e9).toFixed(2)} GB) from your device.
          </p>
          <label className="btn-primary mt-5 cursor-pointer">
            Choose file
            <input type="file" accept="video/*,.mkv,.mov" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
          </label>
          {status && <p className="mt-3 text-label text-warn">{status}</p>}
        </div>
      </div>
    );

  return (
    <>
      <video ref={video} src={url} playsInline className="absolute inset-0 size-full object-contain" onEnded={onEnded} crossOrigin="anonymous">
        {subs && <track kind="subtitles" src={subs} default label="Subtitles" />}
      </video>
      <label className="mat-thin absolute right-3 top-3 cursor-pointer rounded-lg px-2.5 py-1.5 text-[12px] text-fg-2 opacity-0 transition hover:text-fg group-hover/player:opacity-100">
        {subs ? "Replace subtitles" : "Add subtitles"}
        <input
          type="file"
          accept=".vtt,.srt"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const text = await f.text();
            const vtt = f.name.endsWith(".srt") ? srtToVtt(text) : text;
            setSubs(URL.createObjectURL(new Blob([vtt], { type: "text/vtt" })));
          }}
        />
      </label>
    </>
  );
}

/** Object URLs for files this device has opened, keyed by fingerprint. */
export const localFiles = new Map<string, string>();

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

function Controls({ session, adapter, pb, serverNow, volume, setVolume, theatre, onTheatre, fullscreen, onFullscreen, ducked }: {
  session: Session;
  adapter: Adapter | null;
  pb: PlaybackState;
  serverNow: () => number;
  volume: number;
  setVolume: (v: number) => void;
  theatre: boolean;
  onTheatre: () => void;
  fullscreen: boolean;
  onFullscreen: () => void;
  ducked: boolean;
}) {
  const [now, setNow] = useState(0);
  const [dur, setDur] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const [visible, setVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const canControl = useSession(session, () => session.canControl());

  useEffect(() => {
    const id = setInterval(() => {
      setNow(expectedPosition(pb, serverNow()));
      setDur(adapter?.duration() ?? 0);
    }, 250);
    return () => clearInterval(id);
  }, [pb, adapter, serverNow]);

  const poke = useCallback(() => {
    setVisible(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setVisible(false), 2800);
  }, []);
  useEffect(() => {
    poke();
    const el = document.querySelector("[data-testid=player]");
    el?.addEventListener("pointermove", poke);
    return () => el?.removeEventListener("pointermove", poke);
  }, [poke]);

  const toggle = useCallback(() => {
    const pos = expectedPosition(pb, serverNow());
    pb.playing ? session.pause(pos) : session.play(pos);
  }, [pb, serverNow, session]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable]")) return;
      if (e.code === "Space" || e.key === "k") {
        e.preventDefault();
        if (canControl) toggle();
      }
      if (e.key === "ArrowRight" && canControl) session.seek(expectedPosition(pb, serverNow()) + 10);
      if (e.key === "ArrowLeft" && canControl) session.seek(Math.max(0, expectedPosition(pb, serverNow()) - 10));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, canControl, pb, serverNow, session]);

  const shown = scrub ?? now;
  const pct = dur ? Math.min(100, (shown / dur) * 100) : 0;
  const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];

  return (
    <AnimatePresence>
      {(visible || !pb.playing) && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pb-3 pt-14"
        >
          <input
            type="range"
            className="slider w-full"
            min={0}
            max={dur || 1}
            step={0.1}
            value={shown}
            disabled={!canControl}
            style={{ ["--fill" as any]: `${pct}%` }}
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={() => {
              if (scrub !== null) session.seek(scrub);
              setScrub(null);
            }}
            onKeyUp={() => {
              if (scrub !== null) session.seek(scrub);
              setScrub(null);
            }}
            aria-label="Seek"
          />
          <div className="mt-1 flex items-center gap-1">
            <button onClick={toggle} disabled={!canControl} className="grid size-10 place-items-center rounded-full transition hover:bg-white/10 active:scale-90" aria-label={pb.playing ? "Pause" : "Play"} data-testid="play-toggle">
              <Icon name={pb.playing ? "pause" : "play"} size={20} />
            </button>
            <button onClick={() => session.next()} disabled={!canControl} className="grid size-9 place-items-center rounded-full text-fg-2 transition hover:bg-white/10 hover:text-fg" aria-label="Next in queue">
              <Icon name="next" size={18} />
            </button>
            <div className="group/vol flex items-center">
              <button onClick={() => setVolume(volume ? 0 : 0.8)} className="grid size-9 place-items-center rounded-full text-fg-2 transition hover:bg-white/10 hover:text-fg" aria-label="Mute">
                <Icon name={volume ? "volume" : "volumeOff"} size={18} />
              </button>
              <input
                type="range"
                className="slider w-0 opacity-0 transition-all duration-300 group-hover/vol:w-20 group-hover/vol:opacity-100 focus:w-20 focus:opacity-100"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                style={{ ["--fill" as any]: `${volume * 100}%` }}
                onChange={(e) => setVolume(Number(e.target.value))}
                aria-label="Volume"
              />
            </div>
            <span className="stat ml-2">
              {formatTime(shown)} <span className="text-fg-3">/ {formatTime(dur)}</span>
            </span>
            {ducked && <span className="meta ml-3 text-accent-2">ducking</span>}
            <div className="ml-auto flex items-center gap-1">
              <select
                className="rounded-lg bg-transparent px-2 py-1.5 font-mono text-[12px] text-fg-2 outline-none transition hover:bg-white/10"
                value={pb.rate}
                disabled={!canControl}
                onChange={(e) => session.rate(Number(e.target.value))}
                aria-label="Playback speed"
              >
                {rates.map((r) => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
              <button
                onClick={() => session.autoplay(!pb.autoplay)}
                disabled={!canControl}
                className={`rounded-lg px-2 py-1.5 text-[12px] transition hover:bg-white/10 ${pb.autoplay ? "text-fg" : "text-fg-3"}`}
                aria-pressed={pb.autoplay}
              >
                Autoplay
              </button>
              <button onClick={onTheatre} className="hidden size-9 place-items-center rounded-full text-fg-2 transition hover:bg-white/10 hover:text-fg sm:grid" aria-label="Theatre mode">
                <Icon name={theatre ? "shrink" : "theatre"} size={18} />
              </button>
              <button onClick={onFullscreen} className="grid size-9 place-items-center rounded-full text-fg-2 transition hover:bg-white/10 hover:text-fg" aria-label={fullscreen ? "Exit zoom" : "Zoom (F)"} title={fullscreen ? "Exit zoom (Esc)" : "Zoom: full screen with chat (F)"} data-testid="zoom">
                <Icon name={fullscreen ? "shrink" : "expand"} size={18} />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
