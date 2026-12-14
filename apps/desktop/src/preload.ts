/**
 * The only bridge between the AfterHours UI and the desktop app. It exposes a small, explicit API;
 * the page never gets Node or Electron objects.
 */
import { contextBridge, ipcRenderer } from "electron";

const on = (channel: string) => (cb: (data: unknown) => void) => {
  const fn = (_e: unknown, data: unknown) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld("afterhoursDesktop", {
  isDesktop: true,
  info: () => ipcRenderer.invoke("ah:info"),
  pickSource: (id: string | null, audio: boolean) => ipcRenderer.send("ah:picked", { id, audio }),
  onPickSource: on("ah:pick-source"),
  tunnel: (action: "start" | "stop") => ipcRenderer.invoke("ah:tunnel", action),
  onTunnel: on("ah:tunnel-state"),
  setDiscoverable: (on: boolean, name: string) => ipcRenderer.send("ah:discoverable", { on, name }),
  onLanHosts: on("ah:lan-hosts"),
  pin: (origin: string, fp: string) => ipcRenderer.invoke("ah:pin", origin, fp),
  goHome: () => ipcRenderer.send("ah:go-home"),
  setRoomState: (s: { inviteUrl?: string; inRoom: boolean }) => ipcRenderer.send("ah:room-state", s),
  onTray: on("ah:tray"),
  browser: (cmd: { action: string; url?: string }) => ipcRenderer.invoke("ah:browser", cmd),
  onBrowser: on("ah:browser-state"),
  remoteInput: (input: unknown) => ipcRenderer.send("ah:remote-input", input),
  onUpdate: on("ah:update"),
  openExternal: (url: string) => ipcRenderer.send("ah:open-external", url),
});
