"use client";
/**
 * The film library. Everything stays on this device: films are read in place from the folders the
 * person picked (never copied or uploaded), and IndexedDB holds only posters, progress and the
 * read-only folder handles the browser gave us.
 */
import { isSubtitleName, isVideoName, parseTitle, subtitleFor } from "./titles";

export interface SubRef {
  name: string;
  label: string;
  handle?: FileSystemFileHandle;
}
export interface Film {
  id: string;
  fileName: string;
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  size: number;
  addedAt: number;
  folderId?: string;
  handle?: FileSystemFileHandle;
  subs: SubRef[];
  /** undefined until the film has been looked at; "error" when this browser can't decode it */
  probe?: "ok" | "error";
  duration?: number;
  width?: number;
  height?: number;
  art?: Blob;
  /** "r g b" */
  tint?: string;
  position?: number;
  watchedAt?: number;
  finished?: boolean;
}
export interface Folder {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
}

export interface LibraryState {
  ready: boolean;
  films: Film[];
  folders: Folder[];
  /** folders we must ask for again after a browser restart */
  locked: string[];
  scanning: boolean;
  /** films still waiting for a poster */
  pending: number;
}

type PermissionHandle = FileSystemHandle & {
  queryPermission?(d: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(d: { mode: "read" }): Promise<PermissionState>;
};

let state: LibraryState = { ready: false, films: [], folders: [], locked: [], scanning: false, pending: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<LibraryState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const getLibrary = () => state;
export const subscribeLibrary = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Files picked without a handle (Firefox, Safari): usable until the page closes. */
const sessionFiles = new Map<string, File>();

/* ------------------------------------------------------------------ */
/* IndexedDB                                                          */
/* ------------------------------------------------------------------ */

const DB = "ah-library";
let dbp: Promise<IDBDatabase> | null = null;
function db() {
  return (dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("films", { keyPath: "id" });
      r.result.createObjectStore("folders", { keyPath: "id" });
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => {
        r.result.close();
        dbp = null;
      };
      resolve(r.result);
    };
    r.onerror = () => {
      dbp = null;
      reject(r.error);
    };
  }));
}
async function all<T>(store: string): Promise<T[]> {
  const d = await db();
  return new Promise((res, rej) => {
    const r = d.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result as T[]);
    r.onerror = () => rej(r.error);
  });
}
/** Storage can be unavailable (private windows) or full; the library then simply lasts for the visit. */
async function write(store: string, fn: (s: IDBObjectStore) => void) {
  try {
    const d = await db();
    await new Promise<void>((res, rej) => {
      const t = d.transaction(store, "readwrite");
      fn(t.objectStore(store));
      t.oncomplete = () => res();
      t.onerror = t.onabort = () => rej(t.error);
    });
  } catch {
    /* keep going in memory */
  }
}

/* ------------------------------------------------------------------ */
/* Loading, folders and permissions                                   */
/* ------------------------------------------------------------------ */

export const canRememberFolders = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

let loading: Promise<void> | null = null;
export function loadLibrary() {
  return (loading ??= (async () => {
    const [films, folders] = await Promise.all([all<Film>("films").catch(() => []), all<Folder>("folders").catch(() => [])]);
    const locked: string[] = [];
    for (const f of folders) if ((await permission(f.handle)) !== "granted") locked.push(f.id);
    set({ ready: true, films, folders, locked });
    void rescan();
    void makePosters();
  })());
}

const permission = async (h: FileSystemHandle) => (await (h as PermissionHandle).queryPermission?.({ mode: "read" }).catch(() => "denied" as const)) ?? "granted";

/** Must be called from a click: browsers ask again for folder access after a restart. */
export async function unlockFolders() {
  const locked: string[] = [];
  for (const f of state.folders) {
    if ((await permission(f.handle)) === "granted") continue;
    const p = await (f.handle as PermissionHandle).requestPermission?.({ mode: "read" }).catch(() => "denied" as const);
    if (p !== "granted") locked.push(f.id);
  }
  set({ locked });
  await rescan();
  void makePosters();
  return !locked.length;
}

export async function addFolder() {
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await (window as unknown as { showDirectoryPicker(o: object): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ id: "films", mode: "read", startIn: "videos" });
  } catch (e) {
    if ((e as Error).name === "AbortError") return null;
    throw e;
  }
  return addFolderHandle(handle);
}

async function addFolderHandle(handle: FileSystemDirectoryHandle) {
  for (const f of state.folders) if (await f.handle.isSameEntry(handle)) return rescan();
  const folder: Folder = { id: crypto.randomUUID?.() ?? String(Date.now()), name: handle.name, handle };
  set({ folders: [...state.folders, folder] });
  await write("folders", (s) => s.put(folder));
  const added = await rescan();
  void makePosters();
  return added;
}

export async function removeFolder(id: string) {
  const gone = state.films.filter((f) => f.folderId === id);
  set({ folders: state.folders.filter((f) => f.id !== id), locked: state.locked.filter((x) => x !== id), films: state.films.filter((f) => f.folderId !== id) });
  await write("folders", (s) => s.delete(id));
  await write("films", (s) => gone.forEach((f) => s.delete(f.id)));
}

const filmId = (name: string, size: number) => `${size.toString(36)}-${name}`;

type Found = { name: string; file: File; handle?: FileSystemFileHandle; folderId?: string; dir: string };

async function* walk(dir: FileSystemDirectoryHandle, path: string, depth = 0): AsyncGenerator<{ handle: FileSystemFileHandle; dir: string }> {
  if (depth > 6) return;
  for await (const e of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
    if (e.name.startsWith(".")) continue;
    if (e.kind === "directory") yield* walk(e as FileSystemDirectoryHandle, `${path}/${e.name}`, depth + 1);
    else if (isVideoName(e.name) || isSubtitleName(e.name)) yield { handle: e as FileSystemFileHandle, dir: path };
  }
}

let scanAgain = false;
/** Re-read every unlocked folder: new films appear, deleted ones go. Returns how many were added. */
export async function rescan(): Promise<number> {
  if (state.scanning) {
    scanAgain = true;
    return 0;
  }
  set({ scanning: true });
  let added = 0;
  for (const folder of state.folders.filter((f) => !state.locked.includes(f.id))) {
    try {
      const found: Found[] = [];
      for await (const { handle, dir } of walk(folder.handle, folder.id)) {
        try {
          found.push({ name: handle.name, file: await handle.getFile(), handle, folderId: folder.id, dir });
        } catch {
          /* vanished or unreadable file */
        }
      }
      added += await merge(found);
      const present = new Set(found.map((f) => filmId(f.name, f.file.size)));
      const gone = state.films.filter((f) => f.folderId === folder.id && !present.has(f.id));
      if (gone.length) {
        set({ films: state.films.filter((f) => !gone.includes(f)) });
        await write("films", (s) => gone.forEach((f) => s.delete(f.id)));
      }
    } catch {
      // An unplugged drive must not wipe its films (and their progress) from the library.
    }
  }
  set({ scanning: false });
  if (scanAgain) {
    scanAgain = false;
    added += await rescan();
    void makePosters();
  }
  return added;
}

/** Pick single files with the browser's own dialog that lets us reopen them next time. */
export async function pickFiles(): Promise<number | null> {
  let handles: FileSystemFileHandle[];
  try {
    handles = await (window as unknown as { showOpenFilePicker(o: object): Promise<FileSystemFileHandle[]> }).showOpenFilePicker({ id: "films", multiple: true, startIn: "videos" });
  } catch (e) {
    if ((e as Error).name === "AbortError") return null;
    throw e;
  }
  const n = await merge(await Promise.all(handles.map(async (handle) => ({ name: handle.name, file: await handle.getFile(), handle, dir: "" }))));
  void makePosters();
  return n;
}

/** Add single files: from a file input, or dropped onto the window. */
export async function addFiles(files: File[]) {
  const n = await merge(files.map((file) => ({ name: file.name, file, dir: "" })));
  void makePosters();
  return n;
}

export async function addDropped(dt: DataTransfer) {
  // Everything must be read from the event synchronously, before the first await.
  const plain = [...dt.files];
  const handles = [...dt.items]
    .filter((i) => i.kind === "file" && "getAsFileSystemHandle" in i)
    .map((i) => (i as unknown as { getAsFileSystemHandle(): Promise<FileSystemHandle | null> }).getAsFileSystemHandle().catch(() => null));
  if (!handles.length) return addFiles(plain);
  let n = 0;
  const single: Found[] = [];
  for (const h of await Promise.all(handles)) {
    if (h?.kind === "directory") n += (await addFolderHandle(h as FileSystemDirectoryHandle)) ?? 0;
    else if (h?.kind === "file") {
      const fh = h as FileSystemFileHandle;
      single.push({ name: fh.name, file: await fh.getFile(), handle: fh, dir: "" });
    }
  }
  n += await merge(single);
  void makePosters();
  return n;
}

async function merge(found: Found[]): Promise<number> {
  const videos = found.filter((f) => isVideoName(f.name));
  const subs = found.filter((f) => isSubtitleName(f.name));
  const byId = new Map(state.films.map((f) => [f.id, f]));
  const changed: Film[] = [];
  let added = 0;
  for (const v of videos) {
    const id = filmId(v.name, v.file.size);
    const near = subs.filter((s) => s.dir === v.dir || s.dir.startsWith(`${v.dir}/`));
    const matched: SubRef[] = near.flatMap((s) => {
      const m = subtitleFor(v.name, s.name);
      if (!m) return [];
      sessionFiles.set(`${id}/${s.name}`, s.file);
      return [{ name: s.name, label: m.label, handle: s.handle }];
    });
    sessionFiles.set(id, v.file);
    const old = byId.get(id);
    if (old) {
      const next = { ...old, handle: v.handle ?? old.handle, folderId: old.folderId ?? v.folderId, subs: matched.length ? matched : old.subs };
      byId.set(id, next);
      changed.push(next);
    } else {
      const film: Film = { id, fileName: v.name, ...parseTitle(v.name), size: v.file.size, addedAt: Date.now(), folderId: v.folderId, handle: v.handle, subs: matched };
      byId.set(id, film);
      changed.push(film);
      added++;
    }
  }
  if (changed.length) {
    set({ films: [...byId.values()] });
    await write("films", (s) => changed.forEach((f) => s.put(f)));
  }
  return added;
}

export async function updateFilm(id: string, patch: Partial<Film>) {
  const old = state.films.find((f) => f.id === id);
  if (!old) return;
  const next = { ...old, ...patch };
  set({ films: state.films.map((f) => (f.id === id ? next : f)) });
  await write("films", (s) => s.put(next));
}

export async function removeFilm(id: string) {
  sessionFiles.delete(id);
  set({ films: state.films.filter((f) => f.id !== id) });
  await write("films", (s) => s.delete(id));
}

/** The film's file, or null when the browser needs permission or the file has to be picked again. */
export async function openFilm(film: Film, ask = false): Promise<File | null> {
  if (film.handle) {
    try {
      // A film found in a folder inherits that folder's permission.
      if ((await permission(film.handle)) !== "granted") {
        if (!ask) return null;
        if (film.folderId) await unlockFolders();
        else if ((await (film.handle as PermissionHandle).requestPermission?.({ mode: "read" })) !== "granted") return null;
      }
      return await film.handle.getFile();
    } catch {
      return null;
    }
  }
  return sessionFiles.get(film.id) ?? null;
}

export async function openSubtitle(film: Film, sub: SubRef): Promise<File | null> {
  try {
    return (await sub.handle?.getFile()) ?? sessionFiles.get(`${film.id}/${sub.name}`) ?? null;
  } catch {
    return null;
  }
}

/** Forget the whole library. The films themselves are never touched. */
export async function deleteLibrary() {
  sessionFiles.clear();
  set({ films: [], folders: [], locked: [] });
  await write("films", (s) => s.clear());
  await write("folders", (s) => s.clear());
}

/* ------------------------------------------------------------------ */
/* Posters: the best-looking of a few frames, taken from the film     */
/* ------------------------------------------------------------------ */

let working = false;
async function makePosters() {
  if (working) return;
  working = true;
  const tried = new Set<string>();
  try {
    for (;;) {
      const todo = state.films.filter((f) => !f.probe && !tried.has(f.id));
      set({ pending: todo.length });
      const film = todo.sort((a, b) => a.fileName.localeCompare(b.fileName))[0];
      if (!film) break;
      tried.add(film.id);
      const file = await openFilm(film);
      if (!file) continue;
      const r = await probe(file);
      await updateFilm(film.id, r);
    }
  } finally {
    working = false;
  }
}

function waitFor(el: HTMLMediaElement, event: string, ms: number) {
  return new Promise<void>((res, rej) => {
    const done = (ok: boolean) => {
      clearTimeout(t);
      el.removeEventListener(event, yes);
      el.removeEventListener("error", no);
      ok ? res() : rej(new Error(event));
    };
    const yes = () => done(true);
    const no = () => done(false);
    const t = setTimeout(no, ms);
    el.addEventListener(event, yes);
    el.addEventListener("error", no);
  });
}

async function probe(file: File): Promise<Partial<Film>> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  try {
    const meta = waitFor(v, "loadeddata", 20_000);
    v.src = url;
    await meta;
    if (!v.videoWidth) return { probe: "error" };
    const duration = isFinite(v.duration) ? v.duration : undefined;
    const small = document.createElement("canvas");
    small.width = 48;
    small.height = 27;
    const sctx = small.getContext("2d", { willReadFrequently: true })!;
    const w = Math.min(1280, v.videoWidth);
    const best = document.createElement("canvas");
    best.width = w;
    best.height = Math.round((w * v.videoHeight) / v.videoWidth);
    let bestScore = -1;
    let tint = "169 155 255";
    for (const at of [0.12, 0.22, 0.34, 0.47, 0.6]) {
      if (duration) {
        const seeked = waitFor(v, "seeked", 8000);
        v.currentTime = duration * at;
        try {
          await seeked;
        } catch {
          continue;
        }
      }
      sctx.drawImage(v, 0, 0, 48, 27);
      const { score, colour } = rate(sctx.getImageData(0, 0, 48, 27).data);
      if (score > bestScore) {
        bestScore = score;
        tint = colour;
        best.getContext("2d")!.drawImage(v, 0, 0, best.width, best.height);
      }
      if (!duration) break;
    }
    const art = await new Promise<Blob | null>((r) => best.toBlob(r, "image/jpeg", 0.84));
    return { probe: "ok", duration, width: v.videoWidth, height: v.videoHeight, art: art ?? undefined, tint };
  } catch {
    return { probe: "error" };
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}

/** Prefer frames with contrast and colour over black, white or flat ones. Also finds the accent colour. */
function rate(d: Uint8ClampedArray) {
  let sum = 0, sq = 0, sat = 0, wr = 0, wg = 0, wb = 0, wt = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!;
    const l = 0.3 * r + 0.59 * g + 0.11 * b;
    const s = Math.max(r, g, b) - Math.min(r, g, b);
    sum += l;
    sq += l * l;
    sat += s;
    const w = s * s + 1;
    wr += r * w;
    wg += g * w;
    wb += b * w;
    wt += w;
  }
  const mean = sum / n;
  const dev = Math.sqrt(Math.max(0, sq / n - mean * mean));
  const exposure = 1 - Math.abs(mean - 105) / 150;
  // Lift the accent so it stays readable as light on a dark page.
  const c = [wr / wt, wg / wt, wb / wt];
  const k = 215 / Math.max(60, ...c);
  return { score: Math.max(0, exposure) * (dev + 0.35 * (sat / n)), colour: c.map((x) => Math.min(255, Math.round(x * k))).join(" ") };
}

/* ------------------------------------------------------------------ */
/* Handing a film over to a room                                      */
/* ------------------------------------------------------------------ */

export type PartyMode = "stream" | "sync";
const HANDOFF = "ah.handoff";
export function setHandoff(h: { roomId: string; filmId: string; mode: PartyMode }) {
  sessionStorage.setItem(HANDOFF, JSON.stringify(h));
}
/** Take the film waiting for this room, once. */
export async function takeHandoff(roomId: string): Promise<{ film: Film; file: File | null; mode: PartyMode } | null> {
  try {
    const h = JSON.parse(sessionStorage.getItem(HANDOFF) ?? "null") as { roomId: string; filmId: string; mode: PartyMode } | null;
    if (h?.roomId !== roomId) return null;
    sessionStorage.removeItem(HANDOFF);
    await loadLibrary();
    const film = state.films.find((f) => f.id === h.filmId);
    return film ? { film, file: await openFilm(film, true), mode: h.mode } : null;
  } catch {
    return null;
  }
}
