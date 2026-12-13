export const SIGNAL_URL = (process.env.NEXT_PUBLIC_SIGNAL_URL ?? "http://localhost:8787").replace(/\/$/, "");
export const SIGNAL_WS = SIGNAL_URL.replace(/^http/, "ws") + "/ws";
export const APP_VERSION = "0.1.0";
