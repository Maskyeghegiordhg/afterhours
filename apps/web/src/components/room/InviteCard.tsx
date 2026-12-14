"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { customServer, servedConfig, signalUrl } from "@/lib/config";
import { desktop, type DesktopInfo, type TunnelState } from "@/lib/desktop";

interface Invite {
  url: string;
  label: string;
  hint: string;
  scope: "anywhere" | "lan" | "app";
}

const isLocalhost = (h: string) => h === "localhost" || h === "127.0.0.1" || h === "[::1]";

/**
 * Every link shown here can actually reach this room. A host on `localhost` with no LAN address and
 * no tunnel gets a clear "friends can't reach you yet" state instead of a link that looks valid.
 */
export function InviteCard({ roomId, code, hasPassword }: { roomId: string; code: string; hasPassword: boolean }) {
  const d = desktop();
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  const [tunnel, setTunnel] = useState<TunnelState>({ status: "off" });
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!d) return;
    d.info().then(setInfo);
    const off = d.onTunnel((s) => {
      setTunnel(s);
      d.info().then(setInfo);
    });
    return () => {
      off();
    };
  }, [d]);

  const invites = useMemo<Invite[]>(() => {
    if (typeof window === "undefined") return [];
    const out: Invite[] = [];
    const served = info ?? servedConfig();
    const privateIp = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
    const publicUrl = served?.publicUrl;
    // A custom server travels with the link (for this visit only) so friends land on the same server.
    const custom = customServer();
    const suffix = custom ? `?s=${encodeURIComponent(custom)}` : "";
    if (publicUrl) out.push({ url: `${publicUrl}/r/${roomId}`, label: "Anyone, anywhere", hint: "Opens in any browser or the AfterHours app", scope: "anywhere" });
    else if (!isLocalhost(location.hostname)) {
      const lan = privateIp.test(location.hostname);
      out.push({
        url: `${location.origin}/r/${roomId}${suffix}`,
        label: lan ? "Same Wi-Fi" : "Anyone with the link",
        hint: lan ? "Phones and laptops on this network" : "Opens in any browser",
        scope: lan ? "lan" : "anywhere",
      });
    }
    for (const lan of served?.lanUrls ?? [])
      if (lan !== location.origin) out.push({ url: `${lan}/r/${roomId}`, label: "Same Wi-Fi", hint: "Phones and laptops on this network. Browsers show a one-time security warning", scope: "lan" });
    // App deep links need a server that also serves the app (desktop host or self-hosted server).
    const appServer = served ? (publicUrl ?? served.lanUrls?.[0] ?? (!isLocalhost(location.hostname) ? location.origin : null)) : null;
    if (appServer) {
      const fp = !publicUrl && appServer === served?.lanUrls?.[0] && served?.lanFingerprint ? `&fp=${encodeURIComponent(served.lanFingerprint)}` : "";
      out.push({ url: `afterhours://join/${roomId}?server=${encodeURIComponent(appServer)}${fp}`, label: "AfterHours app", hint: "For friends who installed AfterHours", scope: "app" });
    }
    return out;
  }, [info, roomId]);

  const primary = invites.find((i) => i.scope !== "app") ?? invites[0];
  const shown = invites[active] ?? primary;

  useEffect(() => {
    if (!shown || shown.scope === "app") return setQr("");
    QRCode.toString(shown.url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#F5F5FAFF", light: "#00000000" } })
      .then(setQr)
      .catch(() => setQr(""));
  }, [shown]);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  useEffect(() => {
    if (primary) d?.setRoomState({ inRoom: true, inviteUrl: primary.url });
  }, [primary, d]);

  const hostingLocally = !!d && info?.local;
  const unreachable = invites.filter((i) => i.scope !== "app").length === 0;

  return (
    <div className="space-y-3" data-testid="invite-card">
      <div className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/[0.07]">
        <div className="min-w-0 flex-1">
          <p className="meta">Room code</p>
          <p className="mt-0.5 font-mono text-[22px] font-semibold tracking-[0.12em]" data-testid="room-code">
            {code}
          </p>
          <p className="text-[11px] text-fg-3">{hostingLocally ? "Friends type this into their AfterHours app on the same network" : `On ${new URL(signalUrl()).host}`}</p>
        </div>
        <button onClick={() => copy(code, "code")} className="btn-ghost px-3 py-1.5" aria-label="Copy room code">
          <Icon name={copied === "code" ? "check" : "copy"} size={15} />
        </button>
      </div>

      {unreachable && (
        <div className="rounded-2xl bg-warn/[0.07] p-3 text-label font-normal leading-snug text-fg-2 ring-1 ring-warn/25">
          <p className="font-medium text-warn">Friends can't reach this computer yet</p>
          <p className="mt-1">{hostingLocally ? "Connect to Wi-Fi to invite people nearby, or invite over the internet below." : "This server is only reachable on this device."}</p>
        </div>
      )}

      {invites.length > 0 && (
        <div className="grid grid-cols-[auto_1fr] items-start gap-3">
          <AnimatePresence mode="wait">
            {qr ? (
              <motion.div
                key={shown?.url}
                initial={{ opacity: 0, scale: 0.85, rotate: -4 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ type: "spring", stiffness: 300, damping: 22 }}
                className="mat-thin size-[118px] rounded-2xl p-2 [&>svg]:size-full"
                aria-label="QR code for the invite link"
                dangerouslySetInnerHTML={{ __html: qr }}
              />
            ) : (
              <div className="grid size-[118px] place-items-center rounded-2xl bg-white/[0.03] text-center text-[11px] text-fg-3 ring-1 ring-white/[0.05]">App link: copy & send</div>
            )}
          </AnimatePresence>
          <ul className="min-w-0 space-y-1">
            {invites.map((inv, i) => (
              <li key={inv.url}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setActive(i)}
                  onKeyDown={(e) => e.key === "Enter" && setActive(i)}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left transition ${active === i ? "bg-white/[0.07]" : "hover:bg-white/[0.04]"}`}
                >
                  <span className={`size-1.5 shrink-0 rounded-full ${inv.scope === "anywhere" ? "bg-ok" : inv.scope === "lan" ? "bg-accent-2" : "bg-accent"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-label">{inv.label}</span>
                    <span className="block truncate text-[11px] text-fg-3">{inv.hint}</span>
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      copy(inv.url, inv.url);
                    }}
                    className="grid size-8 shrink-0 place-items-center rounded-lg text-fg-2 hover:bg-white/10 hover:text-fg"
                    aria-label={`Copy ${inv.label} link`}
                    data-testid={`copy-${inv.scope}`}
                  >
                    <Icon name={copied === inv.url ? "check" : "copy"} size={15} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hostingLocally && (
        <div className="rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.05]">
          <div className="flex items-center gap-3">
            <Icon name="globe" size={18} className="shrink-0 text-fg-2" />
            <div className="min-w-0 flex-1">
              <p className="text-label">Invite over the internet</p>
              <p className="text-[11px] leading-snug text-fg-3">
                {tunnel.status === "on"
                  ? "On. Your link works anywhere until you turn this off or quit."
                  : tunnel.status === "downloading"
                    ? "Getting the free Cloudflare tunnel tool (one time)…"
                    : tunnel.status === "starting"
                      ? "Opening a secure tunnel…"
                      : tunnel.status === "error"
                        ? tunnel.error
                        : "A free, temporary public address via Cloudflare. No account or router setup."}
              </p>
            </div>
            <button
              className={tunnel.status === "on" ? "btn-ghost px-3 py-1.5" : "btn-primary px-3 py-1.5"}
              disabled={tunnel.status === "downloading" || tunnel.status === "starting"}
              onClick={async () => {
                const s = await d!.tunnel(tunnel.status === "on" ? "stop" : "start");
                if (s) setTunnel(s);
                d!.info().then(setInfo);
              }}
              data-testid="tunnel"
            >
              {tunnel.status === "on" ? "Turn off" : tunnel.status === "downloading" || tunnel.status === "starting" ? "…" : "Turn on"}
            </button>
          </div>
        </div>
      )}
      {hasPassword && <p className="px-1 text-[11px] text-fg-3">Friends will also need the room password.</p>}
    </div>
  );
}
