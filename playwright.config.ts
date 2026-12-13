import { defineConfig } from "@playwright/test";

/**
 * Real two-browser tests: Chrome with fake camera/microphone devices,
 * the real signalling server and the production Next.js build.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    viewport: { width: 1440, height: 900 },
    permissions: ["camera", "microphone"],
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--auto-select-desktop-capture-source=Entire screen",
        "--autoplay-policy=no-user-gesture-required",
        // Headless containers have no working mDNS responder; real browsers do.
        "--disable-features=WebRtcHideLocalIpsWithMdns",
      ],
    },
  },
  webServer: [
    {
      command: "npm run dev -w @afterhours/server",
      port: 8787,
      reuseExistingServer: true,
      env: { AH_SECRET: "e2e-secret", ALLOWED_ORIGINS: "http://localhost:3000", STUN_URLS: process.env.E2E_STUN ?? "" },
    },
    {
      command: "npm run start -w @afterhours/web",
      port: 3000,
      reuseExistingServer: true,
    },
  ],
});
