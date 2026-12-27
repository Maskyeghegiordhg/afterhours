"use client";
import { useState } from "react";
import { motion, Reorder } from "motion/react";
import type { MediaSource, QueueItem } from "@afterhours/protocol";
import { Icon } from "../Icon";
import { hueFor, initials, parseYouTube, useSession } from "@/lib/hooks";
import { signalUrl } from "@/lib/config";
import { capabilities, fingerprintFile } from "@/lib/media";
import type { Session } from "@/lib/session";
import { localFiles } from "./Player";
import { InviteCard } from "./InviteCard";
import { SharedBrowserCard } from "./SharedBrowser";

/* ------------------------------------------------------------------ */
/* Media + queue                                                       */
/* ------------------------------------------------------------------ */

async function ytTitle(id: string) {
  try {
    const r = await fetch(`${signalUrl()}/yt/title?id=${id}`);
    if (r.ok) return ((await r.json()) as { title: string }).title;
  } catch {
    /* */
  }
  return undefined;
}

function sourceLabel(s: MediaSource) {
  return s.kind === "youtube" ? s.title ?? `YouTube · ${s.videoId}` : s.fileName;
}

export function QueuePanel({ session }: { session: Session }) {
  const queue = useSession(session, (s) => s.queue);
  const pb = useSession(session, (s) => s.playback);
  const selfId = useSession(session, (s) => s.selfId);
  const canControl = useSession(session, () => session.canControl());
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [results, setResults] = useState<{ videoId: string; title: string; channel?: string; thumb?: string }[]>([]);
  const caps = capabilities();

  async function add(playNow: boolean) {
    setNote(null);
    const yt = parseYouTube(input);
    setBusy(true);
    try {
      if (yt?.list && !yt.videoId) {
        const r = await fetch(`${signalUrl()}/yt/playlist?list=${yt.list}`);
        if (r.status === 501) return setNote("Playlists need a YouTube API key on the server. Paste single videos for now.");
        const { items } = (await r.json()) as { items: { videoId: string; title: string }[] };
        items.forEach((it) => session.enqueue({ kind: "youtube", videoId: it.videoId, title: it.title.slice(0, 200) }));
        setNote(`Added ${items.length} videos from the playlist.`);
      } else if (yt?.videoId) {
        const title = (await ytTitle(yt.videoId))?.slice(0, 200);
        const src: MediaSource = { kind: "youtube", videoId: yt.videoId, title };
        playNow ? session.load(src) : session.enqueue(src);
      } else if (input.trim()) {
        const r = await fetch(`${signalUrl()}/yt/search?q=${encodeURIComponent(input.trim())}`);
        if (r.status === 501) return setNote("Paste a YouTube link. Search needs a YouTube API key on the server.");
        setResults(((await r.json()) as any).items ?? []);
        return;
      }
      setInput("");
    } catch {
      setNote("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  }

  async function syncFile(file: File) {
    setNote("Fingerprinting the file…");
    await playInSync(session, file);
    setNote("Friends will be asked to open the same file on their device.");
  }

  async function streamFile(file: File) {
    const problem = await streamToRoom(session, file);
    if (problem) return setNote(problem);
    setNote(`Streaming “${file.name}” to everyone. Controls are on your screen-share tile.`);
  }

  return (
    <div className="scroll-thin flex h-full flex-col overflow-y-auto px-4 pb-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add(!pb?.source);
        }}
        className="space-y-2"
      >
        <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 ring-1 ring-white/[0.07] focus-within:ring-accent/50">
          <Icon name="youtube" size={17} className="text-fg-3" />
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste a YouTube link or search" className="flex-1 bg-transparent py-2.5 text-[14px] outline-none placeholder:text-fg-3" data-testid="yt-input" />
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={busy || !input || !canControl} onClick={() => add(true)} className="btn-primary flex-1 py-2" data-testid="yt-play-now">
            Play now
          </button>
          <button type="button" disabled={busy || !input} onClick={() => add(false)} className="btn-ghost flex-1 py-2">
            Add to queue
          </button>
        </div>
      </form>

      {results.length > 0 && (
        <ul className="mt-3 space-y-1">
          {results.map((r) => (
            <li key={r.videoId}>
              <button
                onClick={() => {
                  session.enqueue({ kind: "youtube", videoId: r.videoId, title: r.title?.slice(0, 200) });
                  setResults([]);
                  setInput("");
                }}
                className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition hover:bg-white/5"
              >
                {r.thumb && <img src={r.thumb} alt="" className="h-10 w-16 rounded-md object-cover" />}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1 text-label">{r.title}</span>
                  <span className="line-clamp-1 text-[11px] text-fg-3">{r.channel}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className={`btn-ghost cursor-pointer flex-col items-start gap-0.5 py-2.5 text-left ${!canControl ? "pointer-events-none opacity-40" : ""}`}>
          <span className="flex items-center gap-1.5">
            <Icon name="film" size={15} /> Watch a file in sync
          </span>
          <span className="text-[11px] font-normal text-fg-3">Everyone has the same file</span>
          <input type="file" accept="video/*,.mkv,.mov" className="hidden" onChange={(e) => e.target.files?.[0] && syncFile(e.target.files[0])} />
        </label>
        <label className={`btn-ghost cursor-pointer flex-col items-start gap-0.5 py-2.5 text-left ${!caps.captureStream || !caps.webrtc ? "pointer-events-none opacity-40" : ""}`}>
          <span className="flex items-center gap-1.5">
            <Icon name="screen" size={15} /> Stream a file
          </span>
          <span className="text-[11px] font-normal text-fg-3">{caps.captureStream ? "Only you need the file" : "Not supported here"}</span>
          <input type="file" accept="video/*,.mkv,.mov" className="hidden" onChange={(e) => e.target.files?.[0] && streamFile(e.target.files[0])} />
        </label>
      </div>
      {note && <p className="mt-2 text-[12px] text-fg-2">{note}</p>}

      <SharedBrowserCard session={session} />

      {pb?.source && (
        <div className="mt-5">
          <p className="meta mb-2">Now playing</p>
          <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-2 ring-1 ring-white/[0.05]">
            <Thumb source={pb.source} />
            <span className="line-clamp-2 flex-1 text-label">{sourceLabel(pb.source)}</span>
          </div>
        </div>
      )}

      <div className="mt-5 flex items-center justify-between">
        <p className="meta">Up next · {queue.length}</p>
        {queue.length > 1 && <p className="text-[11px] text-fg-3">Most votes plays next</p>}
      </div>
      {queue.length === 0 ? (
        <p className="mt-3 text-label font-normal text-fg-3">Nothing queued. Anyone can add videos; everyone can vote.</p>
      ) : (
        <Reorder.Group
          axis="y"
          values={queue}
          onReorder={(next: QueueItem[]) => {
            if (!canControl) return;
            const moved = next.findIndex((q, i) => q.id !== queue[i]?.id);
            if (moved >= 0) session.moveQueued(next[moved]!.id, moved);
          }}
          className="mt-2 space-y-1"
        >
          {queue.map((q) => (
            <Reorder.Item key={q.id} value={q} dragListener={canControl} className="group flex items-center gap-3 rounded-xl bg-ink-1/60 p-2 ring-1 ring-white/[0.04]">
              <Thumb source={q.source} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-1 text-label">{sourceLabel(q.source)}</span>
                <span className="text-[11px] text-fg-3">added by {q.addedBy}</span>
              </span>
              <button
                onClick={() => session.vote(q.id)}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[12px] ring-1 transition ${q.votes.includes(selfId) ? "bg-accent/20 text-fg ring-accent/40" : "text-fg-2 ring-white/[0.07] hover:text-fg"}`}
                aria-label="Vote"
              >
                <Icon name="vote" size={13} /> {q.votes.length}
              </button>
              <button onClick={() => session.removeQueued(q.id)} className="text-fg-3 opacity-0 transition hover:text-bad group-hover:opacity-100" aria-label="Remove">
                <Icon name="close" size={15} />
              </button>
            </Reorder.Item>
          ))}
        </Reorder.Group>
      )}
    </div>
  );
}

/** Everyone opens their own copy; the room keeps them in step. */
export async function playInSync(session: Session, file: File) {
  const fingerprint = await fingerprintFile(file);
  localFiles.set(fingerprint, URL.createObjectURL(file));
  session.load({ kind: "local", fingerprint, fileName: file.name.slice(0, 200), size: file.size });
}

/** Send a local film to the room at its own resolution. Returns a message when it can't be done. */
export async function streamToRoom(session: Session, file: File, startAt = 0, waitForHost = false): Promise<string | null> {
  const v = document.createElement("video");
  const url = URL.createObjectURL(file);
  v.playsInline = true;
  const failed = await new Promise<boolean>((resolve) => {
    v.onloadeddata = () => resolve(!v.videoWidth);
    v.onerror = () => resolve(true);
    v.src = url;
  });
  const capture: MediaStream | undefined = failed ? undefined : ((v as any).captureStream?.() ?? (v as any).mozCaptureStream?.());
  if (!capture) {
    URL.revokeObjectURL(url);
    return failed ? "This film's format can't be played here, so it can't be streamed." : "This browser can't stream files. Try Chrome, Edge or Firefox.";
  }
  if (startAt) v.currentTime = startAt;
  await v.play().catch(() => {});
  // Tracks appear once playback starts.
  for (let i = 0; i < 40 && !capture.getVideoTracks().length; i++) await new Promise((r) => setTimeout(r, 50));
  fileStreams.set(capture.id, v);
  const h = Math.max(v.videoHeight, (v.videoWidth * 9) / 16);
  await session.startScreen(h > 1500 ? "2160p60" : h > 1100 ? "1440p60" : h > 760 ? "1080p60" : "720p60", "movie", true, capture);
  // From the library the film waits on its first picture until the host presses play.
  if (waitForHost) v.pause();
  // When the share stops, for whatever reason, the film must stop too (it plays aloud on this device).
  const off = session.subscribe(() => {
    if (session.getState().screen?.stream === capture) return;
    off();
    v.pause();
    v.removeAttribute("src");
    v.load();
    fileStreams.delete(capture.id);
    URL.revokeObjectURL(url);
  });
  return null;
}

/** Hidden <video> elements that feed "Stream a file" captures, keyed by stream id. */
export const fileStreams = new Map<string, HTMLVideoElement>();

function Thumb({ source }: { source: MediaSource }) {
  return source.kind === "youtube" ? (
    <img src={`https://i.ytimg.com/vi/${source.videoId}/mqdefault.jpg`} alt="" className="h-10 w-[72px] shrink-0 rounded-md object-cover" loading="lazy" />
  ) : (
    <span className="grid h-10 w-[72px] shrink-0 place-items-center rounded-md bg-white/[0.05] text-fg-3">
      <Icon name="film" size={16} />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* People + host controls                                              */
/* ------------------------------------------------------------------ */

export function PeoplePanel({ session, volumes, setVolume, inviteUrl }: { session: Session; volumes: Record<string, number>; setVolume: (id: string, v: number) => void; inviteUrl: string }) {
  const peers = useSession(session, (s) => s.peers);
  const selfId = useSession(session, (s) => s.selfId);
  const isHost = useSession(session, (s) => s.isHost);
  const waiting = useSession(session, (s) => s.waitingList);
  const settings = useSession(session, (s) => s.settings)!;
  const speaking = useSession(session, (s) => s.speaking);
  const list = Object.values(peers).sort((a, b) => Number(b.isHost) - Number(a.isHost) || a.name.localeCompare(b.name));

  return (
    <div className="scroll-thin h-full space-y-5 overflow-y-auto px-4 pb-4">
      <div>
        <p className="meta mb-2">Invite friends</p>
        <InviteCard roomId={inviteUrl} code={settings.code} hasPassword={settings.hasPassword} />
      </div>

      {isHost && waiting.length > 0 && (
        <div>
          <p className="meta mb-2 text-warn">Waiting to join · {waiting.length}</p>
          <ul className="space-y-1">
            {waiting.map((w) => (
              <motion.li layout key={w.id} className="flex items-center gap-2 rounded-xl bg-warn/[0.06] p-2 ring-1 ring-warn/20">
                <span className="flex-1 truncate pl-1 text-label">{w.name}</span>
                <button onClick={() => session.rejectWaiting(w.id)} className="btn-ghost px-3 py-1.5">
                  Deny
                </button>
                <button onClick={() => session.admit(w.id)} className="btn-primary px-3 py-1.5" data-testid="admit">
                  Let in
                </button>
              </motion.li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="meta mb-2">In the room · {list.filter((p) => p.connected).length}</p>
        <ul className="space-y-1">
          {list.map((p) => (
            <li key={p.id} className="group rounded-xl p-2 transition hover:bg-white/[0.03]">
              <div className="flex items-center gap-3">
                <span
                  className={`grid size-8 place-items-center rounded-full text-[12px] font-semibold transition-shadow ${speaking[p.id] ? "ring-2 ring-ok" : ""}`}
                  style={{ background: `hsl(${hueFor(p.id)} 45% 36%)` }}
                >
                  {p.avatar || initials(p.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-label">
                    <span className="truncate">{p.name}</span>
                    {p.id === selfId && <span className="text-fg-3">(you)</span>}
                    {p.isHost && <Icon name="crown" size={13} className="text-warn" />}
                  </span>
                  {!p.connected && <span className="text-[11px] text-warn">reconnecting…</span>}
                </span>
                <Icon name={p.mic ? "mic" : "micOff"} size={15} className={p.mic ? "text-fg-2" : "text-fg-3"} />
                <Icon name={p.cam ? "cam" : "camOff"} size={15} className={p.cam ? "text-fg-2" : "text-fg-3"} />
              </div>
              {p.id !== selfId && (
                <div className="mt-2 flex items-center gap-2 pl-11">
                  <Icon name="volume" size={13} className="text-fg-3" />
                  <input
                    type="range"
                    className="slider flex-1"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volumes[p.id] ?? 1}
                    style={{ ["--fill" as any]: `${(volumes[p.id] ?? 1) * 100}%` }}
                    onChange={(e) => setVolume(p.id, Number(e.target.value))}
                    aria-label={`${p.name} volume`}
                  />
                  {isHost && (
                    <span className="flex gap-1 opacity-0 transition group-hover:opacity-100">
                      <button onClick={() => session.transfer(p.id)} className="rounded-md px-2 py-1 text-[11px] text-fg-2 ring-1 ring-white/[0.07] hover:text-fg">
                        Make host
                      </button>
                      <button onClick={() => session.kick(p.id)} className="rounded-md px-2 py-1 text-[11px] text-bad ring-1 ring-bad/30 hover:bg-bad/10">
                        Remove
                      </button>
                    </span>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {isHost && (
        <div>
          <p className="meta mb-2">Room controls</p>
          <div className="space-y-1">
            <Switch label="Lock room" hint="Nobody new can join" on={settings.locked} set={(v) => session.updateSettings({ locked: v })} />
            <Switch label="Waiting room" hint="Approve each new guest" on={settings.waitingRoom} set={(v) => session.updateSettings({ waitingRoom: v })} />
            <Switch label="Everyone controls playback" hint="Off: only the host can play, pause and seek" on={settings.everyoneControlsPlayback} set={(v) => session.updateSettings({ everyoneControlsPlayback: v })} />
          </div>
        </div>
      )}
    </div>
  );
}

export function Switch({ label, hint, on, set }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => set(!on)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/[0.03]">
      <span className="flex-1">
        <span className="block text-label">{label}</span>
        {hint && <span className="block text-[11px] text-fg-3">{hint}</span>}
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-white/15"}`}>
        <motion.span layout transition={{ type: "spring", stiffness: 600, damping: 35 }} className={`absolute top-0.5 size-4 rounded-full bg-white shadow ${on ? "right-0.5" : "left-0.5"}`} />
      </span>
    </button>
  );
}
