/** Typed access to the desktop app bridge (undefined in a normal browser). */
import type { RemoteInput } from "@afterhours/protocol";

export interface DesktopSource {
  id: string;
  name: string;
  kind: "screen" | "window";
  thumb: string;
  icon?: string;
}
export interface DesktopInfo {
  signalUrl: string;
  mode: "desktop" | "server";
  lanUrls: string[];
  lanFingerprint?: string;
  publicUrl?: string;
  version: string;
  rooms: number;
  participants: number;
  port: number;
  platform: string;
  /** false when the window is showing another host's AfterHours */
  local: boolean;
}
export interface TunnelState {
  status: "off" | "downloading" | "starting" | "on" | "error";
  url?: string;
  error?: string;
}
export interface LanHost {
  id: string;
  name: string;
  urls: string[];
  fp?: string;
}
export interface BrowserState {
  open: boolean;
  url?: string;
  title?: string;
  canGoBack?: boolean;
  canGoForward?: boolean;
  loading?: boolean;
}

type Off = () => void;
export interface DesktopBridge {
  isDesktop: true;
  info(): Promise<DesktopInfo | null>;
  pickSource(id: string | null, audio: boolean): void;
  onPickSource(cb: (d: { sources: DesktopSource[]; systemAudio: boolean }) => void): Off;
  tunnel(action: "start" | "stop"): Promise<TunnelState | null>;
  onTunnel(cb: (s: TunnelState) => void): Off;
  setDiscoverable(on: boolean, name: string): void;
  onLanHosts(cb: (hosts: LanHost[]) => void): Off;
  pin(origin: string, fp: string): Promise<boolean>;
  goHome(): void;
  setRoomState(s: { inviteUrl?: string; inRoom: boolean }): void;
  onTray(cb: (action: string) => void): Off;
  browser(cmd: { action: string; url?: string }): Promise<BrowserState | null>;
  onBrowser(cb: (s: BrowserState) => void): Off;
  remoteInput(input: RemoteInput): void;
  onUpdate(cb: (u: { version: string; url: string }) => void): Off;
  openExternal(url: string): void;
}

export function desktop(): DesktopBridge | undefined {
  return typeof window === "undefined" ? undefined : (window as unknown as { afterhoursDesktop?: DesktopBridge }).afterhoursDesktop;
}
