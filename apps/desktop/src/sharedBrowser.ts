/**
 * The shared browser: a real browser window the host controls. AfterHours captures exactly this
 * window's picture and sound (not the whole screen), so friends watch whatever the host browses.
 *
 * Safety: its own storage partition, sandboxed, no preload/Node, no camera/mic/location, no
 * downloads, pop-ups open in the same window. Friends can only click/scroll/type inside it, and
 * only after the host turns that on.
 */
import { BrowserWindow, session, type WebContents } from "electron";
import type { RemoteInput } from "@afterhours/protocol";

export interface SharedBrowserState {
  open: boolean;
  url?: string;
  title?: string;
  canGoBack?: boolean;
  canGoForward?: boolean;
  loading?: boolean;
}

const PARTITION = "persist:afterhours-shared-browser";
const VIEW = { width: 1280, height: 720 };

export function normaliseUrl(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return `https://duckduckgo.com/?q=${encodeURIComponent(s)}`;
    return u.toString();
  } catch {
    return `https://duckduckgo.com/?q=${encodeURIComponent(s)}`;
  }
}

export class SharedBrowser {
  private win: BrowserWindow | null = null;
  state: SharedBrowserState = { open: false };

  constructor(
    private parent: BrowserWindow,
    private onState: (s: SharedBrowserState) => void,
  ) {
    const ses = session.fromPartition(PARTITION);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "fullscreen"));
    ses.setPermissionCheckHandler((_wc, permission) => permission === "fullscreen");
    ses.on("will-download", (e) => e.preventDefault());
  }

  get contents(): WebContents | null {
    return this.win && !this.win.isDestroyed() ? this.win.webContents : null;
  }

  private emit() {
    const wc = this.contents;
    this.state = wc
      ? { open: true, url: wc.getURL(), title: wc.getTitle(), canGoBack: wc.navigationHistory.canGoBack(), canGoForward: wc.navigationHistory.canGoForward(), loading: wc.isLoading() }
      : { open: false };
    this.onState(this.state);
  }

  async open(input: string) {
    const url = normaliseUrl(input);
    if (!url) return;
    if (!this.contents) {
      this.win = new BrowserWindow({
        width: VIEW.width,
        height: VIEW.height,
        useContentSize: true,
        title: "AfterHours · Shared browser",
        backgroundColor: "#000000",
        autoHideMenuBar: true,
        webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
      });
      const wc = this.win.webContents;
      wc.setWindowOpenHandler(({ url: next }) => {
        if (/^https?:/.test(next)) wc.loadURL(next);
        return { action: "deny" };
      });
      for (const ev of ["did-navigate", "did-navigate-in-page", "page-title-updated", "did-start-loading", "did-stop-loading"] as const) wc.on(ev as any, () => this.emit());
      this.win.on("closed", () => {
        this.win = null;
        this.emit();
      });
    }
    await this.contents!.loadURL(url).catch(() => {});
    this.win!.show();
    this.emit();
  }

  async navigate(input: string) {
    if (!this.contents) return this.open(input);
    const url = normaliseUrl(input);
    if (url) await this.contents.loadURL(url).catch(() => {});
  }

  nav(action: "back" | "forward" | "reload") {
    const wc = this.contents;
    if (!wc) return;
    if (action === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    if (action === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    if (action === "reload") wc.reload();
  }

  /** Apply a friend's input. Coordinates are 0..1 of the page area. */
  input(raw: RemoteInput) {
    const wc = this.contents;
    if (!wc || !raw || typeof raw !== "object") return;
    const [w, h] = this.win!.getContentSize();
    const pt = (v: unknown, max: number) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * max);
    switch (raw.kind) {
      case "click": {
        const x = pt(raw.x, w!), y = pt(raw.y, h!), button = raw.button === "right" ? "right" : "left";
        wc.sendInputEvent({ type: "mouseMove", x, y });
        wc.sendInputEvent({ type: "mouseDown", x, y, button, clickCount: 1 });
        wc.sendInputEvent({ type: "mouseUp", x, y, button, clickCount: 1 });
        break;
      }
      case "scroll":
        wc.sendInputEvent({ type: "mouseWheel", x: pt(raw.x, w!), y: pt(raw.y, h!), deltaX: -Number(raw.dx) || 0, deltaY: -Number(raw.dy) || 0 });
        break;
      case "key": {
        const key = String(raw.key).slice(0, 24);
        const allowed = ["Enter", "Backspace", "Tab", "Escape", "Space", "Up", "Down", "Left", "Right", "PageUp", "PageDown", "Home", "End", "Delete", "F", "K", "M"];
        if (!allowed.includes(key)) return;
        wc.sendInputEvent({ type: "keyDown", keyCode: key });
        if (key === "Space") wc.sendInputEvent({ type: "char", keyCode: " " });
        wc.sendInputEvent({ type: "keyUp", keyCode: key });
        break;
      }
      case "text":
        for (const ch of String(raw.text).slice(0, 200)) wc.sendInputEvent({ type: "char", keyCode: ch });
        break;
    }
  }

  close() {
    if (this.win && !this.win.isDestroyed()) this.win.close();
    this.win = null;
    this.emit();
  }
}
