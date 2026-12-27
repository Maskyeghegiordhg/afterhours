/**
 * AfterHours desktop — main process.
 *
 * Starts the embedded room server (which also serves the UI), opens the window, and adds what a
 * browser can't: tray, deep links, screen/window/system-audio capture with our own picker,
 * local-network discovery, an optional internet tunnel, the shared browser and update checks.
 */
import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, session, desktopCapturer, shell, dialog, clipboard } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { startAfterHours, type AfterHoursServer } from "../../server/src/server.ts";
import { Discovery } from "./discovery.ts";
import { Tunnel } from "./tunnel.ts";
import { SharedBrowser } from "./sharedBrowser.ts";

// Lets tests (and portable setups) keep data in a chosen folder.
if (process.env.AH_USER_DATA) app.setPath("userData", process.env.AH_USER_DATA);
const VERSION = app.getVersion();
const UPDATE_REPO = process.env.AH_UPDATE_REPO || "Maskyeghegiordhg/afterhours";
const PROTOCOL = "afterhours";

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let server: AfterHoursServer | null = null;
let localOrigin = "";
let quitting = false;
let roomState: { inviteUrl?: string; inRoom: boolean } = { inRoom: false };
const pinned = new Map<string, string>(); // remote origin → expected cert fingerprint (AA:BB:…)
let discovery: Discovery | null = null;
let tunnel: Tunnel | null = null;
let shared: SharedBrowser | null = null;
let pendingPick: ((r: { id: string | null; audio: boolean }) => void) | null = null;
let captureSharedBrowserNext = false;

/* ------------------------------------------------------------------ */
/* Single instance + deep links                                       */
/* ------------------------------------------------------------------ */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    const link = argv.find((a) => a.startsWith(`${PROTOCOL}://`));
    if (link) handleDeepLink(link);
    showWindow();
  });
}
if (process.defaultApp && process.argv[1]) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [process.argv[1]]);
else app.setAsDefaultProtocolClient(PROTOCOL);
app.on("open-url", (e, url) => {
  e.preventDefault();
  handleDeepLink(url);
});

/** afterhours://join/<room id or code>?server=<https://host:port>&fp=<sha256> */
async function handleDeepLink(link: string) {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return;
  }
  const target = decodeURIComponent((u.host === "join" ? u.pathname.slice(1) : u.pathname.replace(/^\/+join\//, "")) || "");
  if (!/^[\w-]{4,64}$/.test(target)) return;
  const remote = u.searchParams.get("server");
  const fp = u.searchParams.get("fp");
  let base = localOrigin;
  if (remote) {
    try {
      const r = new URL(remote);
      if (!/^https?:$/.test(r.protocol)) return;
      base = r.origin;
      if (fp) pinned.set(base, fp.toUpperCase());
    } catch {
      return;
    }
  }
  let roomId = target;
  if (target.length <= 8) {
    // A short code: resolve it on that server.
    try {
      const res = await fetchPinned(`${base}/code/${encodeURIComponent(target)}`);
      if (!res.ok) throw new Error();
      roomId = ((await res.json()) as { roomId: string }).roomId;
    } catch {
      dialog.showErrorBox("Couldn't find that room", "The room code didn't match a room on that host. It may have ended, or the host's AfterHours is closed.");
      return;
    }
  }
  showWindow();
  win?.loadURL(`${base}/r/${roomId}`);
}

/** fetch() from the main process that honours pinned self-signed certificates. */
async function fetchPinned(url: string) {
  const { net } = await import("electron");
  return net.fetch(url, { bypassCustomProtocolHandlers: true });
}

/* ------------------------------------------------------------------ */
/* Embedded server                                                    */
/* ------------------------------------------------------------------ */

function freePort(preferred: number): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => {
      const t = createServer();
      t.listen(0, () => {
        const p = (t.address() as { port: number }).port;
        t.close(() => resolve(p));
      });
    });
    s.listen(preferred, "0.0.0.0", () => s.close(() => resolve(preferred)));
  });
}

function persistentSecret() {
  const dir = app.getPath("userData");
  const file = join(dir, "server-secret");
  try {
    return readFileSync(file, "utf8");
  } catch {
    mkdirSync(dir, { recursive: true });
    const s = randomBytes(32).toString("base64url");
    writeFileSync(file, s, { mode: 0o600 });
    return s;
  }
}

async function startServer() {
  const data = app.getPath("userData");
  const webDir = join(__dirname, "web");
  const port = await freePort(41730);
  const lanPort = await freePort(41731);
  server = await startAfterHours({
    port,
    host: "0.0.0.0",
    secret: persistentSecret(),
    mode: "desktop",
    webDir,
    dataFile: join(data, "rooms.json"),
    lanHttps: { port: lanPort, certDir: join(data, "tls") },
    trustProxy: true, // requests through the optional tunnel carry the visitor's IP in cf-connecting-ip
    log: (m) => console.log(`[server] ${m}`),
  });
  localOrigin = `http://localhost:${server.port}`;
}

/* ------------------------------------------------------------------ */
/* Window                                                             */
/* ------------------------------------------------------------------ */

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function isTrustedOrigin(url: string) {
  try {
    const o = new URL(url).origin;
    const pub = server?.info().publicUrl;
    return o === localOrigin || pinned.has(o) || (!!pub && o === new URL(pub).origin);
  } catch {
    return false;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 380,
    minHeight: 560,
    backgroundColor: "#080A10",
    title: "AfterHours",
    icon: join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false, // keep calls smooth when minimised
    },
  });
  win.once("ready-to-show", () => win?.show());
  win.loadURL(localOrigin);

  // Stay inside AfterHours; everything else opens in the user's browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!isTrustedOrigin(url)) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  win.on("close", async (e) => {
    if (quitting) return;
    const participants = server?.info().participants ?? 0;
    if (!roomState.inRoom && participants === 0) return void quitApp();
    e.preventDefault();
    const { response } = await dialog.showMessageBox(win!, {
      type: "question",
      buttons: ["Keep running in the tray", "End the room and quit", "Cancel"],
      defaultId: 0,
      cancelId: 2,
      title: "Your room is still open",
      message: participants > 1 ? `${participants - 1} friend${participants > 2 ? "s are" : " is"} still in your room.` : "You're still in a room.",
      detail: "AfterHours hosts rooms on this computer. If you quit, everyone in rooms you host will be disconnected.",
    });
    if (response === 0) win?.hide();
    if (response === 1) quitApp();
  });
}

async function quitApp() {
  quitting = true;
  tunnel?.stop();
  discovery?.stop();
  shared?.close();
  await server?.stop().catch(() => {});
  app.quit();
}

/* ------------------------------------------------------------------ */
/* Permissions, certificates, screen capture                          */
/* ------------------------------------------------------------------ */

const toHexFingerprint = (electronFp: string) => {
  // Electron reports "sha256/<base64>"; servers advertise "AA:BB:…".
  const b64 = electronFp.replace(/^sha256\//, "");
  return Buffer.from(b64, "base64").toString("hex").toUpperCase().match(/.{2}/g)!.join(":");
};

function setupSession() {
  const ses = session.defaultSession;
  // LAN hosts use self-signed certificates. Accept one only if its fingerprint matches what the
  // invite / LAN announcement said (pinning); everything else gets normal certificate checks.
  ses.setCertificateVerifyProc((req, callback) => {
    for (const [origin, fp] of pinned) {
      if (new URL(origin).hostname === req.hostname) {
        return callback(toHexFingerprint(req.certificate.fingerprint) === fp ? 0 : -2);
      }
    }
    callback(-3);
  });
  const allowed = new Set(["media", "display-capture", "notifications", "fullscreen", "clipboard-sanitized-write", "speaker-selection"]);
  // The film library reads folders the person picked in the system dialog: read-only, and only for
  // the UI this app serves itself, never for a friend's AfterHours opened in the same window.
  const isLocal = (url?: string) => {
    try {
      return !!url && new URL(url).origin === localOrigin;
    } catch {
      return false;
    }
  };
  const readsFilms = (permission: string, url: string | undefined, details: unknown) =>
    permission === "fileSystem" && isLocal(url) && (details as { fileAccessType?: string }).fileAccessType !== "writable";
  ses.setPermissionRequestHandler((wc, permission, cb, details) =>
    cb(readsFilms(permission, details.requestingUrl, details) || (allowed.has(permission) && isTrustedOrigin(wc.getURL()))),
  );
  ses.setPermissionCheckHandler((_wc, permission, origin, details) => readsFilms(permission, origin, details) || (allowed.has(permission) && isTrustedOrigin(origin)));

  ses.setDisplayMediaRequestHandler(async (_request, callback) => {
    // "Share a browser": capture exactly that browser's picture and sound.
    if (captureSharedBrowserNext && shared?.contents) {
      captureSharedBrowserNext = false;
      const frame = shared.contents.mainFrame;
      return callback({ video: frame, audio: frame });
    }
    const sources = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
    const list = sources
      .filter((s) => !s.name.startsWith("AfterHours"))
      .map((s) => ({ id: s.id, name: s.name, kind: s.id.startsWith("screen") ? "screen" : "window", thumb: s.thumbnail.toDataURL(), icon: s.appIcon?.toDataURL() }));
    win?.webContents.send("ah:pick-source", { sources: list, systemAudio: process.platform === "win32" });
    const choice = await new Promise<{ id: string | null; audio: boolean }>((resolve) => (pendingPick = resolve));
    pendingPick = null;
    const src = sources.find((s) => s.id === choice.id);
    if (!src) return callback({});
    // Windows can capture the system mix ("loopback"); other platforms share video only.
    callback(choice.audio && process.platform === "win32" ? { video: src, audio: "loopback" } : { video: src });
  });
}

/* ------------------------------------------------------------------ */
/* Tray                                                               */
/* ------------------------------------------------------------------ */

function buildTray() {
  const icon = nativeImage.createFromPath(join(__dirname, "icon.png")).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip("AfterHours");
  const menu = () =>
    Menu.buildFromTemplate([
      { label: "Open AfterHours", click: showWindow },
      { label: "Mute / unmute", enabled: roomState.inRoom, click: () => win?.webContents.send("ah:tray", "toggle-mic") },
      { label: "Copy invite link", enabled: !!roomState.inviteUrl, click: () => roomState.inviteUrl && clipboard.writeText(roomState.inviteUrl) },
      { type: "separator" },
      { label: "Quit AfterHours", click: () => quitApp() },
    ]);
  tray.setContextMenu(menu());
  tray.on("click", showWindow);
  ipcMain.on("ah:room-state", (_e, s: typeof roomState) => {
    roomState = { inviteUrl: typeof s?.inviteUrl === "string" ? s.inviteUrl : undefined, inRoom: !!s?.inRoom };
    tray?.setContextMenu(menu());
  });
}

/* ------------------------------------------------------------------ */
/* IPC for the renderer                                               */
/* ------------------------------------------------------------------ */

function fromMainWindow(e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) {
  return e.sender === win?.webContents && isTrustedOrigin(e.senderFrame?.url ?? "");
}

function setupIpc() {
  ipcMain.handle("ah:info", (e) => {
    if (!fromMainWindow(e) || !server) return null;
    return { ...server.info(), port: server.port, version: VERSION, platform: process.platform, local: e.senderFrame?.url.startsWith(localOrigin) };
  });
  ipcMain.on("ah:picked", (e, r: { id: string | null; audio: boolean }) => {
    if (fromMainWindow(e)) pendingPick?.({ id: typeof r?.id === "string" ? r.id : null, audio: !!r?.audio });
  });

  ipcMain.handle("ah:tunnel", async (e, action: "start" | "stop") => {
    if (!fromMainWindow(e) || !server) return null;
    tunnel ??= new Tunnel(app.getPath("userData"), process.resourcesPath, (s) => {
      server?.setPublicUrl(s.url);
      win?.webContents.send("ah:tunnel-state", s);
    });
    if (action === "start") await tunnel.start(server.port);
    else tunnel.stop();
    return tunnel.state;
  });

  ipcMain.on("ah:discoverable", (e, d: { on: boolean; name: string }) => {
    if (!fromMainWindow(e) || !server) return;
    discovery?.setAdvert(d?.on ? { name: String(d.name ?? "").slice(0, 40), urls: server.info().lanUrls, fp: server.info().lanFingerprint } : null);
  });
  ipcMain.handle("ah:pin", (e, origin: string, fp: string) => {
    // The renderer pins a LAN host it discovered (or that an invite named) before opening it.
    if (!fromMainWindow(e)) return false;
    try {
      const o = new URL(origin);
      if (o.protocol !== "https:" || !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(fp)) return false;
      pinned.set(o.origin, fp);
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.on("ah:go-home", (e) => {
    if (e.sender === win?.webContents) win?.loadURL(localOrigin);
  });

  // Shared browser
  ipcMain.handle("ah:browser", async (e, cmd: { action: string; url?: string }) => {
    if (!fromMainWindow(e)) return null;
    shared ??= new SharedBrowser(win!, (s) => win?.webContents.send("ah:browser-state", s));
    switch (cmd?.action) {
      case "open":
        await shared.open(String(cmd.url ?? ""));
        break;
      case "navigate":
        await shared.navigate(String(cmd.url ?? ""));
        break;
      case "back":
      case "forward":
      case "reload":
        shared.nav(cmd.action);
        break;
      case "capture-next":
        captureSharedBrowserNext = true;
        break;
      case "close":
        shared.close();
        break;
    }
    return shared.state;
  });
  ipcMain.on("ah:remote-input", (e, input) => {
    if (fromMainWindow(e)) shared?.input(input);
  });
  ipcMain.on("ah:open-external", (e, url: string) => {
    if (fromMainWindow(e) && /^https:\/\//.test(url)) shell.openExternal(url);
  });
}

/* ------------------------------------------------------------------ */
/* Update check (no auto-install: we show a notice with a download link) */
/* ------------------------------------------------------------------ */

const newer = (a: string, b: string) => {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
};
async function checkForUpdates() {
  if (!UPDATE_REPO) return;
  try {
    const { net } = await import("electron");
    const r = await net.fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) return;
    const rel = (await r.json()) as { tag_name: string; html_url: string; draft: boolean; prerelease: boolean };
    if (!rel.draft && !rel.prerelease && newer(rel.tag_name, VERSION)) win?.webContents.send("ah:update", { version: rel.tag_name.replace(/^v/, ""), url: rel.html_url });
  } catch {
    /* offline: try again next launch */
  }
}

/* ------------------------------------------------------------------ */

app.whenReady().then(async () => {
  try {
    await startServer();
  } catch (e) {
    dialog.showErrorBox("AfterHours couldn't start its room server", String((e as Error)?.message ?? e));
    app.quit();
    return;
  }
  setupSession();
  setupIpc();
  createWindow();
  buildTray();
  discovery = new Discovery((hosts) => win?.webContents.send("ah:lan-hosts", hosts));
  discovery.start();
  const link = process.argv.find((a) => a.startsWith(`${PROTOCOL}://`));
  if (link) win?.webContents.once("did-finish-load", () => handleDeepLink(link));
  setTimeout(checkForUpdates, 5000);
});

app.on("window-all-closed", () => {
  if (quitting) app.quit();
});
app.on("before-quit", (e) => {
  // Any quit path (tray, OS shutdown, app.quit()) first tells participants and stops the server.
  if (!quitting) {
    e.preventDefault();
    quitApp();
  }
});
app.on("activate", showWindow);

