import { defineConfig } from "@playwright/test";

const chromeArgs = [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
  // Headless containers have no working mDNS responder; real browsers do.
  "--disable-features=WebRtcHideLocalIpsWithMdns",
];

/**
 * Projects:
 *  - hosted:     Next.js web app + separate signalling server (the Vercel/Render setup)
 *  - standalone: one AfterHours server process serving the static app (self-hosted / desktop mode)
 *  - desktop:    the Electron app itself (run with `xvfb-run` on Linux CI)
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  // Multi-browser WebRTC tests occasionally stall in headless containers (one browser gathers no
  // ICE candidates). CI retries once; Playwright still reports such a test as "flaky".
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  workers: 1,
  use: {
    viewport: { width: 1440, height: 900 },
    permissions: ["camera", "microphone"],
    storageState: "e2e/state/onboarded.json",
    launchOptions: { executablePath: process.env.CHROME_PATH || undefined, args: chromeArgs },
  },
  projects: [
    { name: "hosted", testMatch: /(room|share|zoom|wizard)\.spec\.ts/, use: { baseURL: "http://localhost:3000" } },
    { name: "standalone", testMatch: /(standalone|library)\.spec\.ts/, use: { baseURL: "http://localhost:8790" } },
    { name: "desktop", testMatch: /desktop\.spec\.ts/ },
  ],
  webServer: [
    {
      command: "npm run dev -w @afterhours/server",
      port: 8787,
      reuseExistingServer: true,
      env: { AH_SECRET: "e2e-secret", ALLOWED_ORIGINS: "http://localhost:3000", STUN_URLS: process.env.E2E_STUN ?? "" },
    },
    { command: "npm run start -w @afterhours/web", port: 3000, reuseExistingServer: true },
    {
      // The self-hosted package: one process, web app + API on one port.
      command: "node apps/server/dist/server.js",
      port: 8790,
      reuseExistingServer: true,
      env: { PORT: "8790", WEB_DIR: "apps/web/out", AH_SECRET: "e2e-secret", STUN_URLS: "" },
    },
  ],
});
