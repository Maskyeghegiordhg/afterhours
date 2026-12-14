"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { Icon, type IconName } from "./Icon";

export type ErrorKind =
  | "not_found"
  | "full"
  | "locked"
  | "rejected"
  | "kicked"
  | "expired"
  | "disconnected"
  | "permission"
  | "network"
  | "unsupported"
  | "integration"
  | "host_closed";

const COPY: Record<ErrorKind, { icon: IconName; title: string; body: string }> = {
  not_found: { icon: "link", title: "This invitation doesn't open anything", body: "The room may have closed, or the link was copied incompletely. Ask your friend for a fresh link." },
  full: { icon: "people", title: "The room is full", body: "Everyone's seat is taken right now. Try again when someone leaves." },
  locked: { icon: "lock", title: "The host locked this room", body: "Nobody new can come in for now. Ask the host to unlock it." },
  rejected: { icon: "close", title: "Not this time", body: "The host didn't let you into the room." },
  kicked: { icon: "leave", title: "You were removed from the room", body: "The host removed you. You can ask them for a new invite." },
  expired: { icon: "link", title: "This session has expired", body: "Rejoin from the invitation link to pick up where you left off." },
  disconnected: { icon: "wifiOff", title: "You've been disconnected", body: "We couldn't reach the room for a while. Your seat is held for 30 seconds." },
  permission: { icon: "micOff", title: "Camera or microphone blocked", body: "Your browser blocked access. Open site settings (the icon left of the address bar), allow camera and microphone, then reload." },
  network: { icon: "wifiOff", title: "Can't reach AfterHours", body: "Check your connection. If you're on a work or school network, it may block real-time traffic." },
  unsupported: { icon: "film", title: "This browser can't do that", body: "This feature needs a capability your browser doesn't have. Chrome or Edge on desktop supports the most." },
  host_closed: { icon: "leave", title: "The host closed AfterHours", body: "This room lived on the host's computer, so it ended when they quit. Ask them to open AfterHours again and send a new invite." },
  integration: { icon: "youtube", title: "That service isn't available", body: "The integration isn't configured on this server, or the service refused the request." },
};

export function ErrorScreen({ kind, message, action }: { kind: ErrorKind; message?: string; action?: React.ReactNode }) {
  const c = COPY[kind];
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="mat-regular w-full max-w-md rounded-[28px] p-8 text-center"
      >
        <div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl bg-white/[0.05] text-fg-2 ring-1 ring-white/[0.06]">
          <Icon name={c.icon} size={24} />
        </div>
        <h1 className="text-title">{c.title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-fg-2">{message && kind !== "not_found" ? message : c.body}</p>
        <div className="mt-7 flex justify-center gap-2">
          {action}
          <Link href="/" className="btn-ghost">
            Back home
          </Link>
        </div>
      </motion.div>
    </main>
  );
}
