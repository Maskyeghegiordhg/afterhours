"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { Icon, Logo } from "../Icon";
import { formatTime, hueFor, useMediaQuery, usePrefs, useSession } from "@/lib/hooks";
import { setPrefs } from "@/lib/prefs";
import { takeHandoff } from "@/lib/library";
import { SEATS_UI, type SeatId } from "../library/seats";
import type { Session } from "@/lib/session";
import { Chat } from "./Chat";
import { Dock, type PanelId } from "./Dock";
import { PeoplePanel, QueuePanel, fileStreams, playInSync, streamToRoom } from "./Panels";
import { Player } from "./Player";
import { LAYOUTS, Settings } from "./Settings";
import { RemoteAudio, VideoTile, type TileModel } from "./Tiles";
import { ZoomBar } from "./ZoomBar";
import { SourcePicker } from "./SourcePicker";
import { RemoteControlLayer } from "./SharedBrowser";

const Theatre3D = dynamic(() => import("../Theatre3D").then((m) => m.Theatre3D), { ssr: false });

/** Width of the chat column beside the video in Zoom view (desktop/tablet). */
const ZOOM_PANEL = 372;

const spring = { type: "spring", stiffness: 300, damping: 34, mass: 0.9 } as const;

export function RoomView({ session }: { session: Session }) {
  const prefs = usePrefs();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [panel, setPanelRaw] = useState<PanelId>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pinned, setPinned] = useState<string | null>(null);
  const [theatre, setTheatre] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  // Zoom view: the stage fills the whole screen, chat docks beside it, a small bar keeps voice controls handy.
  const [zoom, setZoom] = useState(false);
  const zoomRef = useRef(false);
  const usedRealFullscreen = useRef(false);
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [stageVideo, setStageVideo] = useState<HTMLVideoElement | null>(null);
  const [hall, setHall] = useState(false);
  const [seat, setSeat] = useState<SeatId>("middle");
  const [hallVideo, setHallVideo] = useState<HTMLVideoElement | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // A film picked in the library ("Watch with friends") starts as soon as its room opens.
  useEffect(() => {
    void takeHandoff(session.opts.roomId).then(async (h) => {
      if (!h) return;
      if (!h.file) return session.toast(`“${h.film.title}” has to be picked again. Open Watch and choose the file.`, "warn");
      if (h.mode === "sync") {
        await playInSync(session, h.file);
        return session.pause(h.film.position ?? 0);
      }
      const problem = await streamToRoom(session, h.file, h.film.position, true);
      if (problem) session.toast(problem, "error");
    });
  }, [session]);

  const s = useSession(session, (st) => st);
  const layout = prefs.layout;
  const setPanel = useCallback((p: PanelId) => setPanelRaw(p), []);

  /* ---------- tiles ---------- */
  const tiles = useMemo<TileModel[]>(() => {
    const out: TileModel[] = [];
    const me = s.peers[s.selfId];
    if (me) {
      out.push({ key: `${me.id}:cam`, peer: { ...me, mic: s.mic, cam: s.cam }, kind: "camera", stream: s.camStream, self: true, hasVideo: s.cam });
      if (s.screen) out.push({ key: `${me.id}:screen`, peer: me, kind: "screen", stream: s.screen.stream, self: true, hasVideo: true });
    }
    for (const p of Object.values(s.peers)) {
      if (p.id === s.selfId) continue;
      const streams = Object.values(s.remote[p.id] ?? {});
      const camStream = streams.find((st) => (p.streams[st.id] ?? "camera") === "camera") ?? null;
      const live = (st: MediaStream | null) => !!st?.getVideoTracks().some((t) => t.readyState === "live" && !t.muted);
      out.push({ key: `${p.id}:cam`, peer: p, kind: "camera", stream: camStream, self: false, hasVideo: p.cam && live(camStream) });
      for (const st of streams)
        if (p.streams[st.id] === "screen" && st.getVideoTracks().length) out.push({ key: `${p.id}:screen:${st.id}`, peer: p, kind: "screen", stream: st, self: false, hasVideo: true });
    }
    return out;
  }, [s.peers, s.selfId, s.camStream, s.cam, s.mic, s.screen, s.remote, s.streamsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasPlayer = !!s.playback?.source;
  const screenTiles = tiles.filter((t) => t.kind === "screen");
  const pinnedTile = tiles.find((t) => t.key === pinned);
  // What owns the big stage: a pinned tile, the synced player, or a screen share.
  const stageTile: TileModel | null =
    pinnedTile ?? (hasPlayer && layout !== "gaming" ? null : screenTiles.find((t) => !t.self) ?? (layout === "gaming" || s.screen?.fromFile ? screenTiles[0] : undefined) ?? null);
  const stageIsPlayer = !stageTile && hasPlayer;
  const hasStage = layout !== "face" && (stageIsPlayer || !!stageTile);
  const sideTiles = tiles.filter((t) => t.key !== stageTile?.key);

  useEffect(() => {
    if (pinned && !pinnedTile) setPinned(null);
  }, [pinned, pinnedTile]);

  /* ---------- zoom view + shortcuts ---------- */
  const setZoomState = useCallback((on: boolean) => {
    zoomRef.current = on;
    setZoom(on);
    if (on) {
      // Real browser fullscreen on desktop. On touch devices (iPad/iPhone) we fill the browser window
      // instead, because the on-screen keyboard is unreliable inside fullscreen and chat must stay typeable.
      const touch = matchMedia("(pointer: coarse)").matches;
      const el = root.current as (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
      if (!touch && el && !document.fullscreenElement) {
        usedRealFullscreen.current = true;
        (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.())?.catch?.(() => (usedRealFullscreen.current = false));
      }
      // Chat sits beside the video on wide screens.
      if (window.innerWidth >= 900) setPanelRaw((p) => p ?? "chat");
    } else {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      usedRealFullscreen.current = false;
    }
  }, []);
  const toggleZoom = useCallback(() => setZoomState(!zoomRef.current), [setZoomState]);
  useEffect(() => {
    const on = () => {
      setFullscreen(!!document.fullscreenElement);
      // Leaving browser fullscreen (Esc, gesture) also leaves Zoom view.
      if (!document.fullscreenElement && zoomRef.current && usedRealFullscreen.current) setZoomState(false);
    };
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, [setZoomState]);
  void fullscreen;

  useEffect(() => {
    const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable]");
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "v" && !e.repeat) session.setPushToTalk(true);
      if (k === "m") session.toggleMic();
      if (k === "e") session.toggleCam();
      if (k === "d") session.toggleDeafen();
      if (k === "f") toggleZoom();
      if (e.key === "Escape" && zoomRef.current) setZoomState(false);
      if (k === "t") setPanelRaw((p) => (p === "chat" ? null : "chat"));
    };
    const up = (e: KeyboardEvent) => e.key.toLowerCase() === "v" && session.setPushToTalk(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [session, toggleZoom, setZoomState]);

  // Lounge opens with chat visible.
  useEffect(() => {
    if (layout === "lounge" && !isMobile) setPanelRaw((p) => p ?? "chat");
  }, [layout, isMobile]);

  /* ---------- 3D cinema: any real <video> on the stage becomes the big screen ---------- */
  const canHall = hasStage && (stageIsPlayer ? !!stageVideo : !!stageTile?.hasVideo && stageTile.kind === "screen");
  const inHall = hall && canHall;
  useEffect(() => {
    if (!inHall) return setHallVideo(null);
    if (stageIsPlayer) return setHallVideo(stageVideo);
    const find = () => setHallVideo(root.current?.querySelector<HTMLVideoElement>("[data-testid=stage] video") ?? null);
    find();
    const id = setInterval(find, 1000); // the element changes when someone restarts their share
    return () => clearInterval(id);
  }, [inHall, stageIsPlayer, stageVideo, stageTile?.key]);
  const hallView = inHall && hallVideo && (
    <Theatre3D
      video={hallVideo}
      seat={seat}
      className="absolute inset-0"
      guests={Object.values(s.peers)
        .filter((p) => p.id !== s.selfId && p.connected)
        .map((p) => ({ id: p.id, name: p.name, colour: `hsl(${hueFor(p.id)}, 80%, 68%)`, speaking: !!s.speaking[p.id] }))}
      onFailed={() => (setHall(false), session.toast("3D isn't available on this device.", "warn"))}
    />
  );

  const inviteUrl = session.opts.roomId; // InviteCard builds only links that can reach this room
  const compactTiles = layout === "gaming" || layout === "cinema" || layout === "minimal";

  /* ---------- ambient light ---------- */
  const ambient = useAmbient(layout !== "minimal" && prefs.effects === "full", stageIsPlayer ? s.playback?.source : null, stageIsPlayer ? stageVideo : null);

  return (
    <div ref={root} className="fixed inset-0 flex flex-col overflow-hidden bg-ink-0" data-effects={layout === "minimal" ? "reduced" : undefined} data-testid="room">
      {/* remote audio */}
      {Object.entries(s.remote).flatMap(([pid, streams]) =>
        Object.values(streams)
          .filter((st) => st.getAudioTracks().length)
          .map((st) => <RemoteAudio key={st.id} stream={st} volume={volumes[pid] ?? 1} muted={s.deafened} sinkId={prefs.speakerId} version={s.streamsVersion} />),
      )}

      <AnimatePresence>
        {!theatre && !zoom && (
          <motion.header
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }}
            transition={{ ...spring, delay: 0.1 }}
            className="safe-t z-20 flex items-center gap-3 px-3 pb-2 sm:px-5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Logo size={22} />
              <h1 className="truncate text-[15px] font-semibold tracking-tight">{s.settings?.name}</h1>
              {s.settings?.locked && <Icon name="lock" size={14} className="text-fg-3" />}
            </div>
            <ConnectionBadge session={session} />
            <div className="ml-auto flex items-center gap-1">
              {!isMobile && (
                <div className="mat-thin flex rounded-xl p-0.5">
                  {LAYOUTS.map((l) => (
                    <button
                      key={l.id}
                      onClick={() => setPrefs({ layout: l.id })}
                      title={l.label}
                      aria-label={`${l.label} layout`}
                      className={`grid size-8 place-items-center rounded-[10px] transition ${layout === l.id ? "bg-white/12 text-fg" : "text-fg-3 hover:text-fg"}`}
                    >
                      <Icon name={l.icon} size={16} />
                    </button>
                  ))}
                </div>
              )}
              <button onClick={() => setPanel(panel === "people" ? null : "people")} className="mat-thin flex h-9 items-center gap-1.5 rounded-xl px-3 text-label" aria-label="Invite friends">
                <Icon name="plus" size={15} /> Invite
              </button>
            </div>
          </motion.header>
        )}
      </AnimatePresence>

      <div className="relative flex min-h-0 flex-1">
        <LayoutGroup>
          <motion.main layout transition={spring} className={`relative flex min-w-0 flex-1 gap-3 ${zoom ? "" : "px-3 pb-[92px] sm:px-5"} ${layout === "lounge" ? "flex-col" : isMobile ? "flex-col" : "flex-row"}`}>
            {hasStage ? (
              <>
                <motion.section
                  layout
                  layoutId="stage"
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={spring}
                  className={
                    zoom
                      ? "fixed inset-y-0 left-0 z-30 bg-black"
                      : `relative min-h-0 min-w-0 flex-1 overflow-visible ${layout === "lounge" ? "mx-auto w-full max-w-5xl" : ""}`
                  }
                  style={zoom ? { right: panel && !isMobile ? ZOOM_PANEL + 12 : 0 } : undefined}
                  data-testid="stage"
                >
                  {ambient && !zoom && (
                    <div
                      className="ambient-light pointer-events-none absolute -inset-10 -z-10 rounded-[60px] opacity-60 blur-3xl transition-[background-color] duration-[1500ms]"
                      style={{ backgroundColor: ambient }}
                    />
                  )}
                  <div className={`relative size-full overflow-hidden bg-black ${zoom ? "" : "rounded-[22px] ring-1 ring-white/[0.06]"}`}>
                    {stageIsPlayer ? (
                      <Player
                        session={session}
                        theatre={theatre}
                        onTheatre={() => (setTheatre((t) => !t), setPanelRaw(null))}
                        fullscreen={zoom}
                        onFullscreen={toggleZoom}
                        onVideoEl={setStageVideo}
                        overlay={hallView}
                      />
                    ) : (
                      stageTile && (
                        <div className="relative size-full">
                          <VideoTile tile={stageTile} speaking={false} session={session} version={s.streamsVersion} pinned={!!pinned} onPin={() => setPinned(pinned ? null : stageTile.key)} link={s.links[stageTile.peer.id]} />
                          {hallView}
                          {stageTile.self && s.screen?.fromFile && <FileStreamControls stream={s.screen.stream} />}
                          {!stageTile.self && stageTile.kind === "screen" && stageTile.peer.browserControl && <RemoteControlLayer session={session} peerId={stageTile.peer.id} />}
                          <button onClick={toggleZoom} className="mat-thin absolute bottom-3 right-3 grid size-9 place-items-center rounded-xl" aria-label={zoom ? "Exit zoom" : "Zoom: full screen with chat"}>
                            <Icon name={zoom ? "shrink" : "expand"} size={17} />
                          </button>
                          <StreamQuality session={session} tile={stageTile} />
                        </div>
                      )
                    )}
                    {canHall && (
                      <div className="absolute left-3 top-3 flex items-center gap-1">
                        <button
                          onClick={() => setHall(!inHall)}
                          aria-pressed={inHall}
                          className={`mat-thin flex h-9 items-center gap-2 rounded-xl px-3 text-label transition ${inHall ? "!bg-accent text-ink-0" : "text-fg hover:!bg-white/10"}`}
                          data-testid="room-hall"
                        >
                          <Icon name="seats" size={17} /> {inHall ? "Leave cinema" : "Cinema seats"}
                        </button>
                        {inHall &&
                          SEATS_UI.map((x) => (
                            <button key={x.id} onClick={() => setSeat(x.id)} aria-pressed={seat === x.id} className={`mat-thin hidden h-9 rounded-xl px-3 text-label md:block ${seat === x.id ? "text-fg !bg-white/15" : "text-fg-2 hover:text-fg"}`}>
                              {x.label}
                            </button>
                          ))}
                      </div>
                    )}
                    <Reactions session={session} />
                  </div>
                </motion.section>

                {!theatre && !zoom && (
                  <motion.aside
                    layout
                    transition={spring}
                    className={`scroll-thin flex shrink-0 gap-2 ${
                      layout === "lounge" || isMobile
                        ? "h-28 flex-row overflow-x-auto sm:h-36 justify-center"
                        : `flex-col overflow-y-auto ${layout === "gaming" ? "w-36" : "w-44 xl:w-56"}`
                    }`}
                  >
                    <AnimatePresence mode="popLayout">
                      {sideTiles.map((t) => (
                        <div key={t.key} className={layout === "lounge" || isMobile ? "aspect-video h-full shrink-0" : "aspect-video w-full shrink-0"}>
                          <VideoTile tile={t} compact={compactTiles} speaking={!!s.speaking[t.peer.id] && t.kind === "camera"} session={session} version={s.streamsVersion} onPin={() => setPinned(t.key)} link={s.links[t.peer.id]} />
                        </div>
                      ))}
                    </AnimatePresence>
                  </motion.aside>
                )}
              </>
            ) : (
              <FaceGrid tiles={tiles} session={session} pinned={pinned} setPinned={setPinned} hasPlayer={hasPlayer} openQueue={() => setPanel("queue")} />
            )}
          </motion.main>
        </LayoutGroup>

        {/* In Zoom view the chat column appears/disappears instantly (an exit animation there could stall). */}
        {zoom && !isMobile ? (
          <>
          {panel && (
            <motion.aside
              key="panel"
              initial={isMobile ? { y: "100%" } : { x: 40, opacity: 0 }}
              animate={isMobile ? { y: 0 } : { x: 0, opacity: 1 }}
              exit={isMobile ? { y: "100%" } : { x: 40, opacity: 0 }}
              transition={spring}
              className={
                isMobile
                  ? "mat-thick fixed inset-x-0 bottom-0 z-40 flex h-[72dvh] flex-col rounded-t-[26px] pt-3 safe-b"
                  : zoom
                    ? "mat-thick fixed bottom-3 right-3 top-3 z-40 flex flex-col rounded-[22px] pt-3"
                    : "mat-regular relative z-10 mb-[92px] mr-3 flex w-[340px] shrink-0 flex-col rounded-[22px] pt-3 sm:mr-5 xl:w-[380px]"
              }
              style={zoom && !isMobile ? { width: ZOOM_PANEL } : undefined}
              data-testid="panel"
            >
              {isMobile && <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20" />}
              <div className="flex items-center gap-1 px-3 pb-3">
                {(["chat", "queue", "people"] as const).map((p) => (
                  <button key={p} onClick={() => setPanel(p)} className={`relative rounded-lg px-3 py-1.5 text-label capitalize transition ${panel === p ? "text-fg" : "text-fg-3 hover:text-fg-2"}`}>
                    {panel === p && <motion.span layoutId="tab" className="absolute inset-0 rounded-lg bg-white/10" transition={spring} />}
                    <span className="relative">{p === "queue" ? "Watch" : p}</span>
                  </button>
                ))}
                <button onClick={() => setPanel(null)} className="ml-auto grid size-8 place-items-center rounded-lg text-fg-3 hover:bg-white/5 hover:text-fg" aria-label="Close panel">
                  <Icon name="close" size={16} />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                {panel === "chat" && <Chat session={session} />}
                {panel === "queue" && <QueuePanel session={session} />}
                {panel === "people" && <PeoplePanel session={session} volumes={volumes} setVolume={(id, v) => setVolumes((x) => ({ ...x, [id]: v }))} inviteUrl={inviteUrl} />}
              </div>
            </motion.aside>
          )}
          </>
        ) : (
          <AnimatePresence>
          {panel && (
            <motion.aside
              key="panel"
              initial={isMobile ? { y: "100%" } : { x: 40, opacity: 0 }}
              animate={isMobile ? { y: 0 } : { x: 0, opacity: 1 }}
              exit={isMobile ? { y: "100%" } : { x: 40, opacity: 0 }}
              transition={spring}
              className={
                isMobile
                  ? "mat-thick fixed inset-x-0 bottom-0 z-40 flex h-[72dvh] flex-col rounded-t-[26px] pt-3 safe-b"
                  : zoom
                    ? "mat-thick fixed bottom-3 right-3 top-3 z-40 flex flex-col rounded-[22px] pt-3"
                    : "mat-regular relative z-10 mb-[92px] mr-3 flex w-[340px] shrink-0 flex-col rounded-[22px] pt-3 sm:mr-5 xl:w-[380px]"
              }
              style={zoom && !isMobile ? { width: ZOOM_PANEL } : undefined}
              data-testid="panel"
            >
              {isMobile && <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20" />}
              <div className="flex items-center gap-1 px-3 pb-3">
                {(["chat", "queue", "people"] as const).map((p) => (
                  <button key={p} onClick={() => setPanel(p)} className={`relative rounded-lg px-3 py-1.5 text-label capitalize transition ${panel === p ? "text-fg" : "text-fg-3 hover:text-fg-2"}`}>
                    {panel === p && <motion.span layoutId="tab" className="absolute inset-0 rounded-lg bg-white/10" transition={spring} />}
                    <span className="relative">{p === "queue" ? "Watch" : p}</span>
                  </button>
                ))}
                <button onClick={() => setPanel(null)} className="ml-auto grid size-8 place-items-center rounded-lg text-fg-3 hover:bg-white/5 hover:text-fg" aria-label="Close panel">
                  <Icon name="close" size={16} />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                {panel === "chat" && <Chat session={session} />}
                {panel === "queue" && <QueuePanel session={session} />}
                {panel === "people" && <PeoplePanel session={session} volumes={volumes} setVolume={(id, v) => setVolumes((x) => ({ ...x, [id]: v }))} inviteUrl={inviteUrl} />}
              </div>
            </motion.aside>
          )}
          </AnimatePresence>
        )}
      </div>

      {zoom ? (
        <ZoomBar session={session} chatOpen={panel === "chat"} toggleChat={() => setPanel(panel === "chat" ? null : "chat")} exit={() => setZoomState(false)} />
      ) : (
        <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-2 safe-b transition-opacity ${theatre ? "opacity-0 hover:opacity-100" : ""}`}>
          <div className="pointer-events-auto">
            <Dock session={session} panel={panel} setPanel={setPanel} openSettings={() => setSettingsOpen(true)} compact={isMobile} />
          </div>
        </div>
      )}

      <SourcePicker />
      <Toasts session={session} />
      <AnimatePresence>{settingsOpen && <Settings session={session} onClose={() => setSettingsOpen(false)} />}</AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function FaceGrid({ tiles, session, pinned, setPinned, hasPlayer, openQueue }: {
  tiles: TileModel[];
  session: Session;
  pinned: string | null;
  setPinned: (k: string | null) => void;
  hasPlayer: boolean;
  openQueue: () => void;
}) {
  const speaking = useSession(session, (s) => s.speaking);
  const links = useSession(session, (s) => s.links);
  const version = useSession(session, (s) => s.streamsVersion);
  const n = tiles.length + (hasPlayer ? 1 : 0);
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const alone = tiles.length === 1 && !hasPlayer;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <motion.div layout className="grid min-h-0 flex-1 content-center gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        <AnimatePresence mode="popLayout">
          {hasPlayer && (
            <motion.div key="player" layout className="relative mx-auto aspect-video w-full overflow-hidden rounded-[20px] ring-1 ring-white/[0.06]">
              <Player session={session} theatre={false} onTheatre={() => {}} fullscreen={false} onFullscreen={() => {}} />
            </motion.div>
          )}
          {tiles.map((t) => (
            <div key={t.key} className={`mx-auto aspect-video w-full ${alone ? "max-w-3xl" : ""}`}>
              <VideoTile tile={t} speaking={!!speaking[t.peer.id] && t.kind === "camera"} session={session} version={version} onPin={() => setPinned(pinned === t.key ? null : t.key)} pinned={pinned === t.key} link={links[t.peer.id]} />
            </div>
          ))}
        </AnimatePresence>
      </motion.div>
      {alone && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="absolute inset-x-0 top-6 flex justify-center">
          <div className="mat-thin flex items-center gap-3 rounded-2xl px-4 py-2.5 text-label">
            <span className="text-fg-2">It's just you. Invite friends, or</span>
            <button onClick={openQueue} className="btn-ghost px-3 py-1.5">
              <Icon name="youtube" size={15} /> Put something on
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
}

function ConnectionBadge({ session }: { session: Session }) {
  const signal = useSession(session, (s) => s.signal);
  const stats = useSession(session, (s) => s.stats);
  const vals = Object.values(stats);
  const worstRtt = Math.max(0, ...vals.map((v) => v.rtt ?? 0));
  const worstLoss = Math.max(0, ...vals.map((v) => v.loss));
  const quality = signal !== "open" ? "bad" : worstLoss > 0.05 || worstRtt > 300 ? "poor" : worstLoss > 0.01 || worstRtt > 150 ? "ok" : "good";
  const color = { good: "bg-ok", ok: "bg-warn", poor: "bg-bad", bad: "bg-bad" }[quality];
  const label = signal === "reconnecting" ? "Reconnecting…" : signal !== "open" ? "Offline" : vals.length ? `${quality === "good" ? "Excellent" : quality === "ok" ? "Fair" : "Weak"} connection` : "Connected";
  return (
    <span className="hidden items-center gap-1.5 text-[12px] text-fg-3 sm:flex" title={vals.length ? `RTT ${Math.round(worstRtt)} ms · loss ${(worstLoss * 100).toFixed(1)}%` : undefined}>
      <span className={`size-1.5 rounded-full ${color} ${signal === "reconnecting" ? "animate-pulse" : ""}`} />
      {label}
    </span>
  );
}

function StreamQuality({ session, tile }: { session: Session; tile: TileModel }) {
  const stats = useSession(session, (s) => s.stats[tile.peer.id]);
  const v = tile.self ? stats : stats?.inbound.find((x) => (x.height ?? 0) > 0);
  const info = tile.self ? undefined : (v as any);
  if (!info?.height) return null;
  return (
    <span className="mat-thin stat absolute bottom-3 left-3 rounded-lg px-2 py-1">
      {info.height}p · {Math.round(info.fps ?? 0)}fps{info.codec ? ` · ${info.codec}` : ""}
    </span>
  );
}

function FileStreamControls({ stream }: { stream: MediaStream }) {
  const v = fileStreams.get(stream.id);
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 500);
    return () => clearInterval(id);
  }, []);
  if (!v) return null;
  return (
    <>
    {v.paused && !v.ended && (
      <button onClick={() => void v.play()} className="btn-primary absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 px-6 py-3.5 text-[15px] shadow-2xl" data-testid="stream-start">
        <Icon name="play" size={18} /> {v.currentTime < 2 ? "Start when everyone's here" : "Carry on"}
      </button>
    )}
    <div className="mat-regular absolute inset-x-3 bottom-14 flex items-center gap-3 rounded-2xl px-3 py-2">
      <button onClick={() => (v.paused ? v.play() : v.pause())} className="grid size-8 place-items-center rounded-full hover:bg-white/10" aria-label="Play or pause stream">
        <Icon name={v.paused ? "play" : "pause"} size={16} />
      </button>
      <input
        type="range"
        className="slider flex-1"
        min={0}
        max={v.duration || 1}
        value={v.currentTime}
        step={0.5}
        style={{ ["--fill" as any]: `${(v.currentTime / (v.duration || 1)) * 100}%` }}
        onChange={(e) => (v.currentTime = Number(e.target.value))}
        aria-label="Seek stream"
      />
      <span className="stat">
        {formatTime(v.currentTime)} / {formatTime(v.duration)}
      </span>
    </div>
    </>
  );
}

function Reactions({ session }: { session: Session }) {
  const reactions = useSession(session, (s) => s.reactions);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <AnimatePresence>
        {reactions.map((r) => (
          <motion.span
            key={r.key}
            initial={{ opacity: 0, y: 0, scale: 0.4 }}
            animate={{ opacity: [0, 1, 1, 0], y: -220, scale: [0.4, 1.15, 1, 0.9], x: [0, 12, -10, 6] }}
            transition={{ duration: 2.4, ease: "easeOut" }}
            className="absolute bottom-20 text-[34px] drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]"
            style={{ left: `${r.x * 100}%` }}
          >
            {r.emoji}
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

function Toasts({ session }: { session: Session }) {
  const toasts = useSession(session, (s) => s.toasts);
  return (
    <div className="pointer-events-none fixed left-1/2 top-16 z-40 flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.key}
            layout
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={spring}
            className={`mat-thick rounded-full px-4 py-2 text-label ${t.tone === "error" ? "text-bad" : t.tone === "warn" ? "text-warn" : "text-fg"}`}
            role="status"
          >
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/**
 * Ambient light: the average colour of what's on the stage, where the browser allows reading it.
 * Local files: sampled from the video every 2s on an 8×8 canvas. YouTube: from the (CORS-enabled) thumbnail.
 */
function useAmbient(enabled: boolean, source: any, video: HTMLVideoElement | null) {
  const [color, setColor] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return setColor(null);
    const c = document.createElement("canvas");
    c.width = c.height = 8;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const avg = (src: CanvasImageSource) => {
      try {
        ctx!.drawImage(src, 0, 0, 8, 8);
        const d = ctx!.getImageData(0, 0, 8, 8).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) (r += d[i]!), (g += d[i + 1]!), (b += d[i + 2]!);
        const n = d.length / 4;
        setColor(`rgb(${Math.round(r / n)} ${Math.round(g / n)} ${Math.round(b / n)} / 0.55)`);
      } catch {
        setColor(null);
      }
    };
    if (video) {
      const id = setInterval(() => !video.paused && avg(video), 2000);
      return () => clearInterval(id);
    }
    if (source?.kind === "youtube") {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => avg(img);
      img.onerror = () => setColor(null);
      img.src = `https://i.ytimg.com/vi/${source.videoId}/mqdefault.jpg`;
    } else setColor(null);
  }, [enabled, source?.kind, source?.videoId, video]);
  return color;
}
