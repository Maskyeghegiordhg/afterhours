"use client";
/** Local, per-device preferences. Nothing here leaves the browser. */

export type AudioProfile = "natural" | "strong" | "music" | "low" | "studio";
export type Layout = "cinema" | "lounge" | "gaming" | "face" | "minimal";

export interface Prefs {
  name: string;
  micId?: string;
  camId?: string;
  speakerId?: string;
  audioProfile: AudioProfile;
  pushToTalk: boolean;
  ducking: boolean;
  mirror: boolean;
  effects: "full" | "reduced";
  accent: string;
  layout: Layout;
  seenIntro: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  name: "",
  audioProfile: "natural",
  pushToTalk: false,
  ducking: true,
  mirror: true,
  effects: "full",
  accent: "169 155 255",
  layout: "cinema",
  seenIntro: false,
};

const KEY = "ah.prefs.v1";
const listeners = new Set<() => void>();

function safeGet(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* private mode */
  }
}

let cache: Prefs | null = null;
export function getPrefs(): Prefs {
  if (cache) return cache;
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    cache = { ...DEFAULT_PREFS, ...JSON.parse(safeGet(KEY) ?? "{}") };
  } catch {
    cache = { ...DEFAULT_PREFS };
  }
  return cache!;
}
export function setPrefs(patch: Partial<Prefs>) {
  cache = { ...getPrefs(), ...patch };
  safeSet(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
}
export function subscribePrefs(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* Recent rooms + host keys (so the creator stays host on this device). */
export interface RecentRoom {
  roomId: string;
  name: string;
  hostKey?: string;
  lastJoined: number;
  favourite?: boolean;
}
const RKEY = "ah.rooms.v1";
export function getRecentRooms(): RecentRoom[] {
  try {
    return JSON.parse(safeGet(RKEY) ?? "[]");
  } catch {
    return [];
  }
}
export function rememberRoom(r: Partial<RecentRoom> & { roomId: string }) {
  const list = getRecentRooms();
  const existing = list.find((x) => x.roomId === r.roomId);
  const merged = { name: "Room", lastJoined: Date.now(), ...existing, ...r } as RecentRoom;
  const next = [merged, ...list.filter((x) => x.roomId !== r.roomId)].slice(0, 20);
  safeSet(RKEY, JSON.stringify(next));
}
export function forgetRoom(roomId: string) {
  safeSet(RKEY, JSON.stringify(getRecentRooms().filter((r) => r.roomId !== roomId)));
}
