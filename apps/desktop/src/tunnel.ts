/**
 * "Invite friends over the internet" without an account or port forwarding:
 * runs a Cloudflare quick tunnel (cloudflared) that gives this computer's room server a temporary
 * public https://….trycloudflare.com address. Media still flows peer-to-peer; only the web app and
 * signalling go through the tunnel. Quick tunnels have no uptime guarantee and the address changes
 * every time, which suits casual movie nights.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface TunnelState {
  status: "off" | "downloading" | "starting" | "on" | "error";
  url?: string;
  error?: string;
}

function assetName() {
  if (process.platform === "win32") return "cloudflared-windows-amd64.exe"; // runs on ARM64 Windows via emulation
  if (process.platform === "linux") return process.arch === "arm64" ? "cloudflared-linux-arm64" : "cloudflared-linux-amd64";
  return null;
}

export class Tunnel {
  state: TunnelState = { status: "off" };
  private proc: ChildProcess | null = null;

  constructor(
    private dataDir: string,
    private resourcesDir: string,
    private onState: (s: TunnelState) => void,
  ) {}

  private set(s: TunnelState) {
    this.state = s;
    this.onState(s);
  }

  private async binary(): Promise<string> {
    const exe = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
    const bundled = join(this.resourcesDir, "bin", exe);
    if (existsSync(bundled)) return bundled;
    const local = join(this.dataDir, "bin", exe);
    if (existsSync(local)) return local;
    const asset = assetName();
    if (!asset) throw new Error("Internet invites aren't available on this platform yet.");
    this.set({ status: "downloading" });
    const { net } = await import("electron");
    const r = await net.fetch(`https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`);
    if (!r.ok) throw new Error(`Couldn't download the tunnel tool (${r.status}).`);
    mkdirSync(join(this.dataDir, "bin"), { recursive: true });
    writeFileSync(local, Buffer.from(await r.arrayBuffer()));
    if (process.platform !== "win32") chmodSync(local, 0o755);
    return local;
  }

  async start(port: number) {
    if (this.proc) return;
    try {
      const bin = await this.binary();
      this.set({ status: "starting" });
      const proc = spawn(bin, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], { windowsHide: true });
      this.proc = proc;
      const timeout = setTimeout(() => {
        if (this.state.status === "starting") {
          this.stop();
          this.set({ status: "error", error: "The tunnel didn't come up within 40 seconds. Your network may block it." });
        }
      }, 40_000);
      const scan = (buf: Buffer) => {
        const m = buf.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
        if (m && this.state.status !== "on") {
          clearTimeout(timeout);
          this.set({ status: "on", url: m[0] });
        }
      };
      proc.stdout?.on("data", scan);
      proc.stderr?.on("data", scan);
      proc.on("exit", () => {
        clearTimeout(timeout);
        this.proc = null;
        if (this.state.status !== "error") this.set({ status: "off" });
      });
    } catch (e) {
      this.set({ status: "error", error: (e as Error).message });
    }
  }

  stop() {
    this.proc?.kill();
    this.proc = null;
    this.set({ status: "off" });
  }
}
