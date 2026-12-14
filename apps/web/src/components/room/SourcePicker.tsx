"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "../Icon";
import { desktop, type DesktopSource } from "@/lib/desktop";

/** Desktop app: choose a screen or window to share (the app's own version of the browser picker). */
export function SourcePicker() {
  const [req, setReq] = useState<{ sources: DesktopSource[]; systemAudio: boolean } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [audio, setAudio] = useState(true);

  useEffect(() => {
    const d = desktop();
    if (!d) return;
    return d.onPickSource((r) => {
      setReq(r);
      setSel(r.sources.find((s) => s.kind === "screen")?.id ?? r.sources[0]?.id ?? null);
    });
  }, []);

  const done = (id: string | null) => {
    desktop()?.pickSource(id, audio);
    setReq(null);
  };
  const groups = req ? (["screen", "window"] as const).map((k) => [k, req.sources.filter((s) => s.kind === k)] as const) : [];

  return (
    <AnimatePresence>
      {req && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div
            role="dialog"
            aria-label="Choose what to share"
            initial={{ y: 20, scale: 0.97 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 10, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="mat-thick flex max-h-[85dvh] w-full max-w-3xl flex-col rounded-[26px] p-5"
          >
            <h2 className="text-heading">Choose what to share</h2>
            <p className="mt-1 text-label font-normal text-fg-2">Pick a whole screen, or one window so notifications and other apps stay private.</p>
            <div className="scroll-thin mt-4 flex-1 space-y-4 overflow-y-auto pr-1">
              {groups.map(([kind, list]) =>
                list.length ? (
                  <div key={kind}>
                    <p className="meta mb-2">{kind === "screen" ? "Screens" : "Windows"}</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {list.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => setSel(s.id)}
                          onDoubleClick={() => done(s.id)}
                          className={`rounded-2xl p-2 text-left ring-1 transition ${sel === s.id ? "bg-white/10 ring-accent" : "ring-white/[0.06] hover:bg-white/5"}`}
                        >
                          <img src={s.thumb} alt="" className="aspect-video w-full rounded-lg bg-black object-contain" />
                          <span className="mt-1.5 flex items-center gap-1.5 truncate text-[12px] text-fg-2">
                            {s.icon && <img src={s.icon} alt="" className="size-4" />}
                            <span className="truncate">{s.name}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {req.systemAudio && (
                <label className="flex cursor-pointer items-center gap-2 text-label">
                  <input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} className="accent-[rgb(var(--accent))]" />
                  Share computer sound
                  <span className="text-[11px] font-normal text-fg-3">(wear headphones so friends don't hear themselves)</span>
                </label>
              )}
              <div className="ml-auto flex gap-2">
                <button className="btn-ghost" onClick={() => done(null)}>
                  Cancel
                </button>
                <button className="btn-primary" disabled={!sel} onClick={() => done(sel)} data-testid="pick-share">
                  <Icon name="screen" size={16} /> Share
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
