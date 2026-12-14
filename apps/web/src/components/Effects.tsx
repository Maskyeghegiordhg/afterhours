"use client";
import { useEffect } from "react";
import { getPrefs, subscribePrefs } from "@/lib/prefs";

/** Applies effect level + accent colour to <html>, and registers the service worker. */
export function Effects() {
  useEffect(() => {
    const apply = () => {
      const p = getPrefs();
      const lowEnd = (navigator as any).deviceMemory !== undefined && (navigator as any).deviceMemory <= 2;
      document.documentElement.dataset.effects = p.effects === "reduced" || lowEnd ? "reduced" : "full";
      document.documentElement.style.setProperty("--accent", p.accent);
      const ambient = { midnight: "121 220 232", ocean: "90 150 255", ember: "255 140 90" }[p.theme] ?? "121 220 232";
      document.documentElement.style.setProperty("--ambient", ambient);
    };
    apply();
    const off = subscribePrefs(apply);
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    return () => {
      off();
    };
  }, []);
  return null;
}
