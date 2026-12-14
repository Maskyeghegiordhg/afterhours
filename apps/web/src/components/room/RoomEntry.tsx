"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { RoomPreview } from "@afterhours/protocol";
import { adoptServerFromLink, signalUrl } from "@/lib/config";
import { Session, type JoinOptions } from "@/lib/session";
import { useSession } from "@/lib/hooks";
import { getRecentRooms } from "@/lib/prefs";
import { ErrorScreen, type ErrorKind } from "../ErrorScreen";
import { Lobby } from "./Lobby";
import { Logo } from "../Icon";

// The room is heavy (players, WebRTC); load it only once someone actually joins.
const RoomView = dynamic(() => import("./RoomView").then((m) => m.RoomView), { ssr: false });

type Load = { state: "loading" } | { state: "ok"; preview: RoomPreview } | { state: "error"; kind: ErrorKind };

export function RoomEntry({ roomId: routeId }: { roomId: string }) {
  // In the static build every room is served by the "_" page, so trust the address bar.
  useState(() => adoptServerFromLink());
  const [roomId] = useState(() => (typeof window !== "undefined" ? location.pathname.match(/^\/r\/([\w-]{1,64})/)?.[1] : undefined) ?? routeId);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [session, setSession] = useState<Session | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const lastOpts = useRef<JoinOptions | null>(null);

  useEffect(() => {
    if (!/^[\w-]{8,64}$/.test(roomId)) return setLoad({ state: "error", kind: "not_found" });
    fetch(`${signalUrl()}/rooms/${roomId}`)
      .then(async (r) => {
        if (r.status === 404) return setLoad({ state: "error", kind: "not_found" });
        if (!r.ok) return setLoad({ state: "error", kind: "network" });
        setLoad({ state: "ok", preview: await r.json() });
      })
      .catch(() => setLoad({ state: "error", kind: "network" }));
  }, [roomId]);

  const join = (opts: Omit<JoinOptions, "roomId" | "hostKey">) => {
    const hostKey = getRecentRooms().find((r) => r.roomId === roomId)?.hostKey;
    const full: JoinOptions = { ...opts, roomId, hostKey };
    lastOpts.current = full;
    const s = new Session(full);
    s.start();
    setJoinError(null);
    setSession(s);
  };

  useEffect(() => () => session?.destroy(), [session]);

  if (load.state === "loading")
    return (
      <main className="grid min-h-dvh place-items-center">
        <Logo size={40} className="animate-pulse" />
      </main>
    );
  if (load.state === "error") return <ErrorScreen kind={load.kind} />;

  if (!session) return <Lobby preview={load.preview} onJoin={join} error={joinError} />;
  return (
    <SessionGate
      session={session}
      preview={load.preview}
      onBadPassword={(msg) => {
        session.destroy();
        setSession(null);
        setJoinError(msg);
      }}
      onRejoin={() => {
        // Devices were released on leave; rejoin goes back through the lobby.
        setSession(null);
      }}
    />
  );
}

function SessionGate({
  session,
  preview,
  onBadPassword,
  onRejoin,
}: {
  session: Session;
  preview: RoomPreview;
  onBadPassword: (m: string) => void;
  onRejoin: () => void;
}) {
  const phase = useSession(session, (s) => s.phase);
  const error = useSession(session, (s) => s.error);

  useEffect(() => {
    if (phase === "error" && error?.code === "bad_password") onBadPassword(error.message ?? "Wrong password");
  }, [phase, error, onBadPassword]);

  if (phase === "error" && error && error.code !== "bad_password") {
    const kind = (["not_found", "full", "locked", "rejected", "kicked", "expired", "host_closed"] as const).includes(error.code as any) ? (error.code as ErrorKind) : "network";
    return <ErrorScreen kind={kind} message={error.message} />;
  }
  if (phase === "left")
    return (
      <ErrorScreen
        kind="disconnected"
        message="You left the room. Your camera and microphone are off."
        action={
          <button className="btn-primary" onClick={onRejoin}>
            Rejoin
          </button>
        }
      />
    );
  if (phase === "waiting" || phase === "connecting")
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <div className="relative mx-auto mb-6 grid size-16 place-items-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-accent/20" />
            <Logo size={34} />
          </div>
          <h1 className="text-title">{phase === "waiting" ? "Waiting for the host" : "Joining…"}</h1>
          <p className="mt-2 text-fg-2">{phase === "waiting" ? `You'll be let into ${preview.name} as soon as the host approves.` : preview.name}</p>
          <button className="btn-ghost mt-6" onClick={session.leave}>
            Cancel
          </button>
        </div>
      </main>
    );
  return <RoomView session={session} />;
}
