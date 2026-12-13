import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Effects } from "@/components/Effects";
import "./globals.css";

export const metadata: Metadata = {
  title: "AfterHours",
  description: "A private screening room for you and your friends. Watch, talk, share.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "AfterHours", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#080A10",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="atmosphere grain font-sans">
        <Effects />
        {children}
      </body>
    </html>
  );
}
