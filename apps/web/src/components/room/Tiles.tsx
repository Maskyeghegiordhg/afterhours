"use client";
import { memo, useEffect, useRef } from "react";
import { motion } from "motion/react";
import type { PeerInfo } from "@afterhours/protocol";
import { Icon } from "../Icon";
import { hueFor, initials, useLevel, useMediaStream, usePrefs } from "@/lib/hooks";
import type { Session } from "@/lib/session";

export interface TileModel {
  key: string;
  peer: PeerInfo;
  kind: "camera" | "screen";
  stream: MediaStream | null;
  self: boolean;
  hasVideo: boolean;
}

export const VideoTile = memo(function VideoTile({
  tile,
  speaking,
  session,
  compact,
  pinned,
  onPin,
  version,
  link,
}: {
  tile: TileModel;
  speaking: boolean;
  session: Session;
  compact?: boolean;
  pinned?: boolean;
  onPin?: () => void;
  version: number;
  link?: RTCPeerConnectionState;
}) {
  const prefs = usePrefs();
  const level = useLevel(session, tile.peer.id);
  const ref = useMediaStream<HTMLVideoElement>(tile.hasVideo ? tile.stream : null, version);
  const hue = hueFor(tile.peer.id);
  const mirror = tile.self && tile.kind === "camera" && prefs.mirror;
  const reconnecting = !tile.self && (link === "connecting" || link === "disconnected" || link === "failed" || !tile.peer.connected);

  return (
    <motion.div
      layout
      layoutId={tile.key}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
      transition={{ type: "spring", stiffness: 380, damping: 34, mass: 0.8 }}
      onDoubleClick={onPin}
      className={`group relative isolate size-full overflow-hidden bg-ink-1 ${compact ? "rounded-2xl" : "rounded-[20px]"} ring-1 transition-shadow duration-300 ${
        speaking ? "ring-2 ring-ok/80 shadow-[0_0_0_4px_rgb(85_214_160_/_0.12)]" : "ring-white/[0.06]"
      }`}
      data-testid={`tile-${tile.kind}-${tile.self ? "self" : "remote"}`}
    >
      {tile.hasVideo ? (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted
          className={`size-full ${tile.kind === "screen" ? "object-contain bg-black" : "object-cover"} ${mirror ? "-scale-x-100" : ""}`}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center" style={{ background: `radial-gradient(circle at 50% 40%, hsl(${hue} 40% 22%), hsl(${hue} 30% 9%))` }}>
          <motion.div
            animate={{ scale: speaking ? 1 + level * 0.12 : 1 }}
            transition={{ type: "spring", stiffness: 500, damping: 20 }}
            className={`grid place-items-center rounded-full font-semibold text-fg ${compact ? "size-11 text-[15px]" : "size-20 text-2xl"}`}
            style={{ background: `hsl(${hue} 45% 36%)`, boxShadow: `0 0 0 ${speaking ? 6 : 0}px hsl(${hue} 60% 60% / 0.25)` }}
          >
            {tile.peer.avatar || initials(tile.peer.name)}
          </motion.div>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/60 to-transparent p-2 pt-6">
        {!tile.peer.mic && tile.kind === "camera" && <Icon name="micOff" size={13} className="text-bad" />}
        {tile.peer.isHost && tile.kind === "camera" && <Icon name="crown" size={13} className="text-warn" />}
        <span className={`truncate font-medium text-fg ${compact ? "text-[11px]" : "text-label"}`}>
          {tile.self ? "You" : tile.peer.name}
          {tile.kind === "screen" && <span className="text-fg-2"> · screen</span>}
        </span>
      </div>

      {reconnecting && (
        <div className="absolute inset-0 grid place-items-center bg-black/50 backdrop-blur-sm">
          <span className="meta text-fg-2">{tile.peer.connected ? "Connecting" : "Reconnecting"}</span>
        </div>
      )}

      {onPin && (
        <button
          onClick={onPin}
          className="mat-thin absolute right-2 top-2 grid size-7 place-items-center rounded-lg opacity-0 transition group-hover:opacity-100 focus:opacity-100"
          aria-label={pinned ? "Unpin" : "Pin"}
        >
          <Icon name={pinned ? "shrink" : "pin"} size={14} />
        </button>
      )}
    </motion.div>
  );
});

/** Plays one remote stream's audio. Video elements are always muted, so audio only comes from here. */
export function RemoteAudio({ stream, volume, muted, sinkId, version }: { stream: MediaStream; volume: number; muted: boolean; sinkId?: string; version: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    el.play().catch(() => {
      // Autoplay blocked (iOS): resume on next tap.
      const resume = () => {
        el.play().catch(() => {});
        window.removeEventListener("pointerdown", resume);
      };
      window.addEventListener("pointerdown", resume);
    });
  }, [stream, version]);
  useEffect(() => {
    if (ref.current) {
      ref.current.volume = Math.min(1, volume);
      ref.current.muted = muted;
    }
  }, [volume, muted]);
  useEffect(() => {
    const el = ref.current as any;
    if (sinkId && el?.setSinkId) el.setSinkId(sinkId).catch(() => {});
  }, [sinkId]);
  return <audio ref={ref} autoPlay playsInline />;
}
