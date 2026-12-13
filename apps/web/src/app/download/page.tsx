import Link from "next/link";
import { Icon, Logo } from "@/components/Icon";

export const metadata = { title: "Download · AfterHours" };

const REPO = process.env.NEXT_PUBLIC_GITHUB_REPO ?? "";

export default function Download() {
  return (
    <main className="relative z-10 mx-auto max-w-4xl px-5 py-8 safe-t sm:px-8">
      <header className="flex items-center justify-between pb-14">
        <Link href="/" className="flex items-center gap-2.5">
          <Logo size={24} />
          <span className="text-[15px] font-semibold tracking-tight">AfterHours</span>
        </Link>
      </header>
      <h1 className="text-[clamp(2rem,4vw,3rem)] font-semibold leading-tight tracking-[-0.035em]">Get AfterHours</h1>
      <p className="mt-3 max-w-xl text-[17px] text-fg-2">The browser version does almost everything. The apps add system integration where browsers fall short.</p>

      <div className="mt-12 space-y-3">
        <Platform icon="globe" title="Any browser" status="Available">
          <p>Open an invite link in Chrome, Edge, Firefox or Safari. Chrome and Edge on desktop support the most: screen sharing with tab and system audio, and file streaming.</p>
          <p className="mt-3">
            <strong className="font-medium text-fg">Install as an app (PWA):</strong> in Chrome or Edge, use the install icon in the address bar. On Android, use the menu, then <em>Install app</em>.
          </p>
        </Platform>

        <Platform icon="windows" title="Windows" status={REPO ? "Download" : "Build from source"} href={REPO ? `https://github.com/${REPO}/releases/latest` : undefined}>
          <p>
            A native desktop wrapper (Tauri) that adds tray integration, native notifications, window and system-audio capture and auto-updates. Installers are published to GitHub Releases by the release workflow once desktop packaging is
            complete. See <code className="font-mono text-[13px]">docs/ROADMAP.md</code> for status.
          </p>
        </Platform>

        <Platform icon="phone" title="iPhone & iPad" status="Add to Home Screen">
          <p>
            In <strong className="font-medium text-fg">Safari</strong>, open an invite link, tap <em>Share</em>, then <em>Add to Home Screen</em>. You get a full-screen app with voice, camera, chat and synced YouTube.
          </p>
          <p className="mt-3">
            <strong className="font-medium text-fg">What iOS browsers can't do:</strong> share your screen (Apple doesn't expose screen capture to web pages) or stream local files to others. Watching other people's shares works fine.
          </p>
          <p className="mt-3">
            A native iOS app with ReplayKit screen broadcasting is planned. It has to be signed and distributed through Apple: TestFlight or the App Store, which needs an Apple Developer account at $99 a year. An unsigned build from GitHub can't be installed on a normal iPhone.
          </p>
        </Platform>
      </div>
    </main>
  );
}

function Platform({ icon, title, status, href, children }: { icon: any; title: string; status: string; href?: string; children: React.ReactNode }) {
  return (
    <section className="mat-regular grid gap-5 rounded-[24px] p-6 sm:grid-cols-[auto_1fr_auto] sm:items-start">
      <div className="grid size-12 place-items-center rounded-2xl bg-white/[0.05] ring-1 ring-white/[0.06]">
        <Icon name={icon} size={22} />
      </div>
      <div className="text-[15px] leading-relaxed text-fg-2">
        <h2 className="mb-1.5 text-heading text-fg">{title}</h2>
        {children}
      </div>
      {href ? (
        <a href={href} className="btn-primary" rel="noopener noreferrer">
          {status} <Icon name="arrow" size={16} />
        </a>
      ) : (
        <span className="meta self-center whitespace-nowrap">{status}</span>
      )}
    </section>
  );
}
