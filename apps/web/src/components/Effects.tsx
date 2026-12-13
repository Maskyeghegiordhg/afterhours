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
