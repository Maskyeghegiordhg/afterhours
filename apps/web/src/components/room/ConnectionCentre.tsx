"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Icon } from "../Icon";
import { Switch } from "./Panels";
import { usePrefs, useSession } from "@/lib/hooks";
import { connectionKind, customServer, setCustomServer, signalUrl } from "@/lib/config";
import { desktop, type DesktopInfo } from "@/lib/desktop";
import { setPrefs } from "@/lib/prefs";
import type { Session } from "@/lib/session";

type Check = { id: string; label: string; status: "pass" | "warn" | "fail" | "info" | "running"; detail: string };

const KIND_LABEL = {
  desktop: "Hosted on this computer",
  "self-hosted": "Self-hosted server",
  custom: "Custom server",
  hosted: "Online server",
};

/** Can this network make direct (peer-to-peer) or relayed connections? Gathers ICE candidates for a few seconds. */
async function probeIce(iceServers: RTCIceServer[]): Promise<{ host: boolean; srflx: boolean; relay: boolean }> {
  const found = { host: false, srflx: false, relay: false };
  const pc = new RTCPeerConnection({ iceServers });
  pc.createDataChannel("probe");
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise<void>((resolve) => {
    const t = setTimeout(resolve, 5000);
    pc.onicecandidate = (e) => {
      if (!e.candidate) return (clearTimeout(t), resolve());
      const type = e.candidate.type ?? (/ typ (\w+)/.exec(e.candidate.candidate)?.[1] as RTCIceCandidateType | undefined);
      if (type === "host") found.host = true;
      if (type === "srflx" || type === "prflx") found.srflx = true;
      if (type === "relay") found.relay = true;
    };
  });
  pc.close();
  return found;
}

export function ConnectionCentre({ session }: { session: Session }) {
  const prefs = usePrefs();
  const stats = useSession(session, (s) => s.stats);
  const peers = useSession(session, (s) => s.peers);
  const links = useSession(session, (s) => s.links);
  const rtt = useSession(session, (s) => s.rtt);
  const signal = useSession(session, (s) => s.signal);
  const selfId = useSession(session, (s) => s.selfId);
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  const [checks, setChecks] = useState<Check[]>([]);
  const [running, setRunning] = useState(false);
  const [server, setServer] = useState(customServer() ?? "");
  const d = desktop();

  useEffect(() => {
    d?.info().then(setInfo);
  }, [d]);

  const others = Object.values(peers).filter((p) => p.id !== selfId && p.connected);
  const vals = Object.values(stats);
  const anyRelay = vals.some((v) => v.relay);
  const worstLoss = Math.max(0, ...vals.map((v) => v.loss));
  const worstRtt = Math.max(0, ...vals.map((v) => v.rtt ?? 0));
  const stuck = others.filter((p) => links[p.id] && links[p.id] !== "connected");

  // Plain-language health with something to do about it.
  const health: { tone: "ok" | "warn" | "bad"; title: string; advice?: string } =
    signal !== "open"
      ? { tone: "bad", title: "Not connected to the room server", advice: "Check your internet. If AfterHours is hosted on a friend's computer, make sure their app is still open." }
      : stuck.length
        ? { tone: "bad", title: `Can't reach ${stuck.map((p) => p.name).join(", ")}`, advice: "Your networks block direct connections. The room needs a relay (TURN) server. See the self-hosting guide, or try a different Wi-Fi/hotspot." }
        : worstLoss > 0.05
          ? { tone: "warn", title: "Unstable connection", advice: "Lots of lost packets. Move closer to the router, stop big downloads, or share at a lower quality (Low bandwidth mode)." }
          : worstRtt > 300
            ? { tone: "warn", title: "High delay", advice: "Over 300 ms between you. Voice may lag; video sync still works." }
            : { tone: "ok", title: others.length ? "Everything looks healthy" : "Connected and waiting for friends" };

  async function runChecks() {
    setRunning(true);
    const list: Check[] = [];
    const push = (c: Check) => {
      const i = list.findIndex((x) => x.id === c.id);
      if (i >= 0) list[i] = c;
      else list.push(c);
      setChecks([...list]);
    };
    push({
      id: "secure",
      label: "Secure page",
      status: window.isSecureContext ? "pass" : "fail",
      detail: window.isSecureContext ? "Camera and microphone are allowed on this page." : "Browsers block camera and mic on plain http:// addresses. Open the https:// link instead.",
    });
    push({ id: "server", label: "Room server", status: "running", detail: "Contacting…" });
    const t0 = performance.now();
    try {
      const r = await fetch(`${signalUrl()}/health`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
      const h = await r.json();
      push({ id: "server", label: "Room server", status: "pass", detail: `${new URL(signalUrl()).host} answered in ${Math.round(performance.now() - t0)} ms (version ${h.version ?? "?"}).` });
      push({ id: "turn", label: "Relay (TURN)", status: h.turn ? "pass" : "info", detail: h.turn ? "Configured. Friends on strict networks can still connect." : "Not configured. Most home networks don't need it; some mobile and office networks do." });
    } catch {
      push({ id: "server", label: "Room server", status: "fail", detail: "Not reachable. Check your internet, or whether the host's AfterHours is still open." });
    }
    push({ id: "realtime", label: "Live connection", status: signal === "open" ? "pass" : "fail", detail: signal === "open" ? `Open. Round trip ${Math.round(rtt)} ms.` : "Disconnected; AfterHours keeps retrying automatically." });
    push({ id: "p2p", label: "Direct connections", status: "running", detail: "Testing your network…" });
    try {
      const r = await probeIce(session.mesh.iceServers);
      push({
        id: "p2p",
        label: "Direct connections",
        status: r.srflx ? "pass" : r.host ? "warn" : "fail",
        detail: r.srflx
          ? "Your network allows peer-to-peer media with friends elsewhere."
          : r.host
            ? "Only same-network connections look possible (STUN blocked). Friends elsewhere will need a relay."
            : "No usable network paths found. A firewall or VPN may be blocking WebRTC.",
      });
      if (r.relay) push({ id: "turn", label: "Relay (TURN)", status: "pass", detail: "Relay reachable from this network." });
    } catch {
      push({ id: "p2p", label: "Direct connections", status: "fail", detail: "This browser can't make real-time connections." });
    }
    try {
      const [cam, mic] = await Promise.all(["camera", "microphone"].map((n) => navigator.permissions?.query({ name: n as PermissionName }).catch(() => null)));
      const blocked = [cam?.state === "denied" && "camera", mic?.state === "denied" && "microphone"].filter(Boolean);
      push({
        id: "perm",
        label: "Permissions",
        status: blocked.length ? "warn" : "pass",
        detail: blocked.length ? `${blocked.join(" and ")} blocked. Allow it in the site settings (icon left of the address bar).` : "Nothing blocked.",
      });
    } catch {
      /* permissions API unavailable */
    }
    setRunning(false);
  }

  const statusIcon = (s: Check["status"]) =>
    s === "running" ? <span className="size-3 animate-spin rounded-full border-2 border-white/20 border-t-fg" /> : <span className={`size-2 rounded-full ${s === "pass" ? "bg-ok" : s === "warn" ? "bg-warn" : s === "fail" ? "bg-bad" : "bg-fg-3"}`} />;

  return (
    <div className="space-y-5" data-testid="connection-centre">
      <motion.div layout className={`rounded-2xl p-4 ring-1 ${health.tone === "ok" ? "bg-ok/[0.07] ring-ok/25" : health.tone === "warn" ? "bg-warn/[0.07] ring-warn/25" : "bg-bad/[0.07] ring-bad/25"}`}>
        <p className={`text-heading ${health.tone === "ok" ? "text-ok" : health.tone === "warn" ? "text-warn" : "text-bad"}`}>{health.title}</p>
        {health.advice && <p className="mt-1 text-label font-normal leading-snug text-fg-2">{health.advice}</p>}
      </motion.div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Connection" value={KIND_LABEL[connectionKind()]} />
        <Stat label="Server" value={(() => { try { return new URL(signalUrl()).host; } catch { return "—"; } })()} />
        <Stat label="Server round trip" value={signal === "open" ? `${Math.round(rtt)} ms` : signal} />
        <Stat label="Friends connected" value={`${others.filter((p) => links[p.id] === "connected").length} / ${others.length}`} />
        <Stat label="Media path" value={vals.length ? (anyRelay ? "Relayed (TURN)" : "Direct") : "—"} />
        {info?.local && <Stat label="Hosting" value={`Port ${info.port}${info.lanUrls.length ? " · Wi-Fi" : ""}${info.publicUrl ? " · Internet" : ""}`} />}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="meta">Network check</p>
          <button className="btn-ghost px-3 py-1.5" onClick={runChecks} disabled={running} data-testid="run-checks">
            {running ? "Checking…" : checks.length ? "Run again" : "Run check"}
          </button>
        </div>
        {checks.length > 0 ? (
          <ul className="space-y-1">
            {checks.map((c) => (
              <motion.li key={c.id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-start gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5">
                <span className="mt-1.5 grid size-3 place-items-center">{statusIcon(c.status)}</span>
                <span>
                  <span className="block text-label">{c.label}</span>
                  <span className="block text-[12px] leading-snug text-fg-2">{c.detail}</span>
                </span>
              </motion.li>
            ))}
          </ul>
        ) : (
          <p className="text-label font-normal text-fg-3">Tests the server, live connection, direct peer-to-peer paths, relay and permissions, then explains what to fix.</p>
        )}
      </div>

      <div>
        <p className="meta mb-2">Per friend</p>
        {Object.entries(stats).length === 0 && <p className="text-label font-normal text-fg-3">Appears once someone else is in the room.</p>}
        {Object.entries(stats).map(([id, s]) => (
          <div key={id} className="mb-2 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.05]">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-label">{peers[id]?.name ?? "Friend"}</span>
              <span className="stat">{links[id] ?? "new"} · {s.relay ? "relayed" : "direct"}</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <Stat label="RTT" value={s.rtt !== undefined ? `${Math.round(s.rtt)} ms` : "–"} />
              <Stat label="Up" value={`${Math.round(s.outKbps)} kbps`} />
              <Stat label="Down" value={`${Math.round(s.inKbps)} kbps`} />
              <Stat label="Loss" value={`${(s.loss * 100).toFixed(1)}%`} />
            </div>
            {[...s.outbound.map((o) => ({ ...o, dir: "Sending" })), ...s.inbound.map((o) => ({ ...o, dir: "Receiving" }))]
              .filter((v) => v.width)
              .map((v, i) => (
                <p key={i} className="stat mt-1.5">
                  {v.dir} {v.width}×{v.height} @ {Math.round(v.fps ?? 0)} fps · {v.codec ?? "?"}
                  {"limited" in v && v.limited && v.limited !== "none" ? ` · limited by ${v.limited}` : ""}
                </p>
              ))}
          </div>
        ))}
      </div>

      <div>
        <p className="meta mb-2">Server</p>
        <div className="flex gap-2">
          <input className="field" placeholder={d ? "This computer (default)" : "This site's server (default)"} value={server} onChange={(e) => setServer(e.target.value)} />
          <button
            className="btn-ghost shrink-0"
            onClick={() => {
              setCustomServer(server.trim() || null);
              location.href = "/";
            }}
          >
            {server.trim() ? "Use" : "Reset"}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-fg-3">Changing the server leaves this room and returns home.</p>
        {d && (
          <div className="mt-3">
            <Switch
              label="Visible on local network"
              hint="Friends on the same Wi-Fi see “your name's AfterHours” and can join with a room code. Rooms themselves are never listed."
              on={prefs.discoverable}
              set={(v) => {
                setPrefs({ discoverable: v });
                d.setDiscoverable(v, prefs.name || "AfterHours");
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/[0.03] px-3 py-2">
      <p className="meta">{label}</p>
      <p className="stat mt-0.5 truncate !text-[13px] !text-fg">{value}</p>
    </div>
  );
}

export function PrivacyData() {
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-4" data-testid="privacy">
      <p className="text-label font-normal leading-relaxed text-fg-2">
        Your name, avatar, theme, devices and recent rooms are stored only in this {desktop() ? "app" : "browser"}. AfterHours has no analytics, ads or tracking. Chat history for late joiners is a per-room
        setting the host chooses when creating the room; nothing is ever recorded.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          className="btn-ghost justify-start"
          onClick={async () => {
            const { exportLocalData } = await import("@/lib/prefs");
            const blob = new Blob([exportLocalData()], { type: "application/json" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "afterhours-settings.json";
            a.click();
            setMsg("Settings exported (room host keys are left out on purpose).");
          }}
        >
          <Icon name="arrow" size={15} className="rotate-90" /> Export settings
        </button>
        <label className="btn-ghost cursor-pointer justify-start">
          <Icon name="arrow" size={15} className="-rotate-90" /> Import settings
          <input
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const { importLocalData } = await import("@/lib/prefs");
                importLocalData(await f.text());
                setMsg("Settings imported.");
              } catch (err) {
                setMsg((err as Error).message || "That file couldn't be read.");
              }
            }}
          />
        </label>
        <button
          className="btn-ghost justify-start"
          onClick={async () => {
            const { clearRoomHistory } = await import("@/lib/prefs");
            clearRoomHistory();
            setMsg("Recent and favourite rooms cleared.");
          }}
        >
          <Icon name="trash" size={15} /> Clear room history
        </button>
        <button
          className="btn-ghost justify-start"
          onClick={async () => {
            const { localFiles } = await import("./Player");
            localFiles.forEach((u) => URL.revokeObjectURL(u));
            localFiles.clear();
            if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
            setMsg("Cached media and app files removed.");
          }}
        >
          <Icon name="film" size={15} /> Remove cached media
        </button>
      </div>
      <div className="rounded-2xl bg-bad/[0.06] p-3 ring-1 ring-bad/20">
        <p className="text-label">Delete all local data</p>
        <p className="text-[12px] text-fg-2">Removes your profile, preferences, rooms (and host keys), film library and watch progress from this {desktop() ? "app" : "browser"}. Your film files stay. Can't be undone.</p>
        <button
          className={`mt-2 ${confirm ? "btn-danger" : "btn-ghost"} py-2`}
          onClick={async () => {
            if (!confirm) return setConfirm(true);
            const { deleteAllLocalData } = await import("@/lib/prefs");
            setCustomServer(null);
            deleteAllLocalData();
            await (await import("@/lib/library")).deleteLibrary();
            location.href = "/";
          }}
        >
          {confirm ? "Yes, delete everything" : "Delete…"}
        </button>
      </div>
      {msg && <p className="text-label text-ok">{msg}</p>}
    </div>
  );
}
