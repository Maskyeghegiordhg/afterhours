"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Session, SessionState } from "./session";
import { getPrefs, subscribePrefs, DEFAULT_PREFS, type Prefs } from "./prefs";

export function useSession<T>(s: Session, select: (st: SessionState) => T): T {
  return useSyncExternalStore(s.subscribe, () => select(s.getState()), () => select(s.getState()));
}

/** One participant's live audio level (0..1), updated ~8×/s without re-rendering the room. */
export function useLevel(s: Session, id: string): number {
  return useSyncExternalStore(s.subscribeLevels, () => s.levels[id] ?? 0, () => 0);
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribePrefs, getPrefs, () => DEFAULT_PREFS);
}

/** Attach a MediaStream to a <video>/<audio> element. */
export function useMediaStream<T extends HTMLMediaElement>(stream: MediaStream | null | undefined, version?: number) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream ?? null;
    if (stream) el.play().catch(() => {});
  }, [stream, version]);
  return ref;
}

export function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    setR(mq.matches);
    const on = () => setR(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return r;
}

export function useMediaQuery(q: string) {
  const [m, setM] = useState(false);
  useEffect(() => {
    const mq = matchMedia(q);
    setM(mq.matches);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
}

export function formatTime(s: number) {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export function parseYouTube(input: string): { videoId?: string; list?: string; t?: number } | null {
  try {
    const s = input.trim();
    if (/^[\w-]{11}$/.test(s)) return { videoId: s };
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\.|^music\./, "");
    let videoId: string | undefined;
    if (host === "youtu.be") videoId = u.pathname.slice(1, 12);
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      videoId = u.searchParams.get("v") ?? u.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{11})/)?.[1];
    } else return null;
    const list = u.searchParams.get("list") ?? undefined;
    const t = Number(u.searchParams.get("t")?.replace(/s$/, "")) || undefined;
    if (videoId && !/^[\w-]{11}$/.test(videoId)) videoId = undefined;
    if (!videoId && !list) return null;
    return { videoId, list, t };
  } catch {
    return null;
  }
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

/** Deterministic, harmonious avatar hue per participant. */
export function hueFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return [250, 190, 160, 330, 30, 210, 280, 140][h % 8]!;
}
