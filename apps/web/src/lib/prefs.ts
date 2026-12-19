"use client";
/** Local, per-device preferences. Nothing here leaves the browser. */
import type { ScreenPreset, ShareMode } from "./media";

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
  /** Emoji avatar shown to friends */
  avatar: string;
  theme: "midnight" | "ocean" | "ember";
  onboarded: boolean;
  /** Desktop: announce "AfterHours is running here" on the local network */
  discoverable: boolean;
  connection: "auto" | "local" | "internet" | "custom";
  /** Last screen-share quality and mode the user picked */
  screenPreset: ScreenPreset;
  shareMode: ShareMode;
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
  avatar: "",
  theme: "midnight",
  onboarded: false,
  discoverable: true,
  connection: "auto",
  screenPreset: "2160p60",
  shareMode: "movie",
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

/* ---------- local data controls ---------- */
const ALL_KEYS = [KEY, RKEY, "ah.server"];
export function exportLocalData(): string {
  const data: Record<string, unknown> = { app: "AfterHours", exported: new Date().toISOString() };
  for (const k of ALL_KEYS) {
    const v = safeGet(k);
    if (v !== null) data[k] = k === "ah.server" ? v : JSON.parse(v);
  }
  // Host keys let whoever has them control your rooms; leave them out of exports.
  if (Array.isArray(data[RKEY])) data[RKEY] = (data[RKEY] as RecentRoom[]).map(({ hostKey: _h, ...r }) => r);
  return JSON.stringify(data, null, 2);
}
export function importLocalData(json: string) {
  const data = JSON.parse(json) as Record<string, unknown>;
  if (data.app !== "AfterHours") throw new Error("This isn't an AfterHours settings file.");
  if (data[KEY] && typeof data[KEY] === "object") setPrefs(data[KEY] as Partial<Prefs>);
  if (Array.isArray(data[RKEY])) {
    const existing = getRecentRooms();
    const merged = [...(data[RKEY] as RecentRoom[]).filter((r) => r && typeof r.roomId === "string"), ...existing];
    safeSet(RKEY, JSON.stringify(merged.filter((r, i) => merged.findIndex((x) => x.roomId === r.roomId) === i).slice(0, 20)));
  }
  if (typeof data["ah.server"] === "string") safeSet("ah.server", data["ah.server"]);
}
export function clearRoomHistory() {
  safeSet(RKEY, "[]");
}
export function deleteAllLocalData() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("ah.")) localStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("ah.")) sessionStorage.removeItem(k);
  } catch {
    /* */
  }
  cache = null;
  listeners.forEach((l) => l());
}
