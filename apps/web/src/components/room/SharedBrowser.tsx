"use client";
import { useEffect, useRef, useState } from "react";
import type { RemoteInput } from "@afterhours/protocol";
import { Icon } from "../Icon";
import { Switch } from "./Panels";
import { useSession } from "@/lib/hooks";
import { desktop, type BrowserState } from "@/lib/desktop";
import { capabilities } from "@/lib/media";
import type { Session } from "@/lib/session";

/**
 * "Share a website": the host opens any link in a shared browser and everyone watches it live,
 * with sound. In the desktop app the browser is built in and only that window is captured; in a
 * normal browser we open a tab and share it.
 */
export function SharedBrowserCard({ session }: { session: Session }) {
  const d = desktop();
  const screen = useSession(session, (s) => s.screen);
  const control = useSession(session, (s) => s.browserControl);
  const [url, setUrl] = useState("");
  const [state, setState] = useState<BrowserState>({ open: false });
  const [note, setNote] = useState<string | null>(null);
  const sharing = !!screen?.browser;
  const caps = capabilities();

  useEffect(() => {
    if (!d) return;
    return d.onBrowser((s) => {
      setState(s);
      if (!s.open && session.state.screen?.browser) session.stopScreen();
    });
  }, [d, session]);
  useEffect(() => {
    if (state.url) setUrl(state.url);
  }, [state.url]);

  async function open() {
    if (!url.trim()) return;
    setNote(null);
    if (d) {
      const s = await d.browser({ action: "open", url });
      if (s) setState(s);
      if (!session.state.screen?.browser) await session.startScreen("1080p30", "movie", true, undefined, true);
      return;
    }
    // Browser fallback: open a tab, then share that tab (Chrome/Edge can include its sound).
    let target = url.trim();
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;
    window.open(target, "_blank", "noopener");
    setNote("In the picker, choose the new tab and tick “Share tab audio”.");
    await session.startScreen("1080p30", "movie", true);
  }

  if (!d && !caps.screenShare) return null;

  return (
    <div className="mt-5 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.05]" data-testid="shared-browser">
      <div className="flex items-center gap-2">
        <Icon name="globe" size={16} className="text-fg-2" />
        <p className="text-label">Share a website</p>
        {sharing && <span className="ml-auto rounded-full bg-bad/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-bad">Live</span>}
      </div>
      <p className="mt-1 text-[11px] leading-snug text-fg-3">
        {d ? "Opens any link in a built-in browser that everyone watches with sound." : "Opens the link in a new tab, then shares that tab with sound (Chrome or Edge)."} Copy-protected
        services like Netflix or Prime Video show a black picture when shared.
      </p>
      <form
        className="mt-2.5 flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (sharing && d) d.browser({ action: "navigate", url });
          else open();
        }}
      >
        {sharing && d && (
          <>
            <button type="button" disabled={!state.canGoBack} onClick={() => d.browser({ action: "back" })} className="grid size-8 place-items-center rounded-lg text-fg-2 hover:bg-white/10 disabled:opacity-30" aria-label="Back">
              <Icon name="arrow" size={15} className="rotate-180" />
            </button>
            <button type="button" disabled={!state.canGoForward} onClick={() => d.browser({ action: "forward" })} className="grid size-8 place-items-center rounded-lg text-fg-2 hover:bg-white/10 disabled:opacity-30" aria-label="Forward">
              <Icon name="arrow" size={15} />
            </button>
          </>
        )}
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Paste a link or search"
          className="min-w-0 flex-1 rounded-lg bg-white/[0.05] px-2.5 py-2 text-[13px] outline-none ring-1 ring-white/[0.07] focus:ring-accent/50"
          data-testid="browser-url"
        />
        <button className="btn-primary px-3 py-2" disabled={!url.trim()} data-testid="browser-open">
          {sharing && d ? "Go" : "Open & share"}
        </button>
      </form>
      {state.title && sharing && <p className="mt-1.5 truncate text-[11px] text-fg-3">{state.loading ? "Loading… " : ""}{state.title}</p>}
      {sharing && d && (
        <div className="mt-2 space-y-1">
          <Switch label="Let friends control" hint="They can click, scroll and type in this browser. Nothing else on your computer." on={control} set={(v) => session.setBrowserControl(v)} />
          <button className="btn-ghost w-full py-2" onClick={() => (d.browser({ action: "close" }), session.stopScreen())}>
            Stop sharing website
          </button>
        </div>
      )}
      {note && <p className="mt-2 text-[11px] text-fg-2">{note}</p>}
    </div>
  );
}

/**
 * Over a friend's shared browser: when they allowed control, turn clicks/scrolls/typing into
 * remote input (coordinates relative to the visible picture, ignoring letterboxing).
 */
export function RemoteControlLayer({ session, peerId }: { session: Session; peerId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const wheel = useRef({ dx: 0, dy: 0, t: 0 as unknown as ReturnType<typeof setTimeout> | 0 });

  const map = (clientX: number, clientY: number) => {
    const el = ref.current!;
    const video = el.parentElement?.querySelector("video");
    const r = el.getBoundingClientRect();
    let x = r.left, y = r.top, w = r.width, h = r.height;
    if (video?.videoWidth) {
      const scale = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
      w = video.videoWidth * scale;
      h = video.videoHeight * scale;
      x = r.left + (r.width - w) / 2;
      y = r.top + (r.height - h) / 2;
    }
    const nx = (clientX - x) / w, ny = (clientY - y) / h;
    return nx < 0 || ny < 0 || nx > 1 || ny > 1 ? null : { x: nx, y: ny };
  };
  const send = (input: RemoteInput) => session.sendRemoteInput(peerId, input);

  return (
    <div
      ref={ref}
      tabIndex={0}
      className={`absolute inset-0 cursor-pointer outline-none ${focused ? "ring-2 ring-inset ring-accent/60" : ""}`}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={(e) => {
        ref.current?.focus();
        const p = map(e.clientX, e.clientY);
        if (p) send({ kind: "click", ...p, button: "left" });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const p = map(e.clientX, e.clientY);
        if (p) send({ kind: "click", ...p, button: "right" });
      }}
      onWheel={(e) => {
        const p = map(e.clientX, e.clientY);
        if (!p) return;
        wheel.current.dx += e.deltaX;
        wheel.current.dy += e.deltaY;
        if (wheel.current.t) return;
        wheel.current.t = setTimeout(() => {
          send({ kind: "scroll", ...p, dx: Math.round(wheel.current.dx), dy: Math.round(wheel.current.dy) });
          wheel.current = { dx: 0, dy: 0, t: 0 };
        }, 80);
      }}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        const special: Record<string, string> = { Enter: "Enter", Backspace: "Backspace", Tab: "Tab", Escape: "Escape", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", PageUp: "PageUp", PageDown: "PageDown", Home: "Home", End: "End", Delete: "Delete", " ": "Space" };
        if (special[e.key]) send({ kind: "key", key: special[e.key]! });
        else if (e.key.length === 1) send({ kind: "text", text: e.key });
      }}
      data-testid="remote-control"
    >
      <span className="mat-thin pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] text-fg-2">
        {focused ? "Controlling: clicks, scroll and keys go to the page" : "Click to control this browser"}
      </span>
    </div>
  );
}
