import type { ServedConfig } from "@afterhours/protocol";

/**
 * Where is the room server? Resolved at runtime so one build works everywhere:
 *   1. a custom server the user chose in Setup / Connection centre,
 *   2. the server that served this page (it injects /ah-config.js),
 *   3. the build-time default (NEXT_PUBLIC_SIGNAL_URL, e.g. the Vercel deployment),
 *   4. this page's own origin.
 */
const BUILD_DEFAULT = (process.env.NEXT_PUBLIC_SIGNAL_URL ?? "").replace(/\/$/, "");
export const APP_VERSION = "0.2.0";
const CUSTOM_KEY = "ah.server";

declare global {
  interface Window {
    __AH_CONFIG__?: ServedConfig;
  }
}

export function servedConfig(): ServedConfig | undefined {
  return typeof window === "undefined" ? undefined : window.__AH_CONFIG__;
}

export function customServer(): string | null {
  try {
    // A link can carry its server for this visit only (?s=…); a saved choice comes from Setup.
    return sessionStorage.getItem(CUSTOM_KEY) ?? localStorage.getItem(CUSTOM_KEY);
  } catch {
    return null;
  }
}

export function setCustomServer(url: string | null) {
  try {
    if (url) localStorage.setItem(CUSTOM_KEY, url.replace(/\/$/, ""));
    else localStorage.removeItem(CUSTOM_KEY);
  } catch {
    /* private mode */
  }
}

export function signalUrl(): string {
  if (typeof window === "undefined") return BUILD_DEFAULT || "http://localhost:8787";
  const custom = customServer();
  if (custom) return custom;
  const served = window.__AH_CONFIG__;
  if (served) return (served.signalUrl || location.origin).replace(/\/$/, "");
  return BUILD_DEFAULT || location.origin;
}

export function signalWs() {
  return signalUrl().replace(/^http/, "ws") + "/ws";
}

/** How this page is connected, in plain words for the Connection centre. */
export function connectionKind(): "desktop" | "self-hosted" | "custom" | "hosted" {
  if (customServer()) return "custom";
  const s = servedConfig();
  if (s?.mode === "desktop") return "desktop";
  if (s?.mode === "server") return "self-hosted";
  return "hosted";
}

/** Accept ?s=<https server> from an invite link, for this browser tab only. */
export function adoptServerFromLink() {
  if (typeof window === "undefined") return;
  const s = new URLSearchParams(location.search).get("s");
  if (!s) return;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" || u.hostname === "localhost") sessionStorage.setItem(CUSTOM_KEY, u.origin);
  } catch {
    /* ignore malformed */
  }
}
