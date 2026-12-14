import type { NextConfig } from "next";

const signal = process.env.NEXT_PUBLIC_SIGNAL_URL ?? "http://localhost:8787";
const signalWs = signal.replace(/^http/, "ws");
const dev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  // Next.js inlines its bootstrap; the YouTube IFrame API loads from youtube.com.
  `script-src 'self' 'unsafe-inline' ${dev ? "'unsafe-eval'" : ""} https://www.youtube.com https://s.ytimg.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.ytimg.com https://*.ytimg.com",
  "media-src 'self' blob:",
  "font-src 'self'",
  // the default server, plus any custom server a user points the app at
  `connect-src 'self' ${signal} ${signalWs} https: wss:`,
  "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// AH_STATIC=1 builds a static export that the AfterHours server (desktop app / self-hosted) serves itself.
const isStatic = process.env.AH_STATIC === "1";

const config: NextConfig = {
  reactStrictMode: true,
  ...(isStatic ? { output: "export" as const, trailingSlash: true, images: { unoptimized: true } } : {}),
  transpilePackages: ["@afterhours/protocol"],
  poweredByHeader: false,
  // Static exports get the same headers from the AfterHours server instead.
  ...(isStatic ? {} : { headers }),
};

async function headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          // YouTube embeds fail with Error 153 when no referrer is sent; this sends only the site origin cross-site.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), fullscreen=(self), picture-in-picture=(self)" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
}

export default config;
