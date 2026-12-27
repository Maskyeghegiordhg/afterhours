import { test, expect, _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

// Electron is a dependency of apps/desktop only (kept out of the web/server install).
const electronPath = createRequire(join(__dirname, "../apps/desktop/package.json"))("electron") as unknown as string;

const shots = process.env.SHOTS_DIR;

test("desktop app hosts; a friend on the same Wi-Fi joins; shared browser with friend control; host quits", async ({ browser }) => {
  test.setTimeout(180_000);
  // A website to share: one big button that counts clicks in the page title.
  const site = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<!doctype html><title>clicks 0</title><body style="margin:0;background:#123;color:#fff;font:40px sans-serif">
      <button id="b" style="position:fixed;inset:0;font-size:60px" onclick="document.title='clicks '+(++window.n)">Shared page</button>
      <script>window.n=0</script></body>`);
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", () => r()));
  const siteUrl = `http://127.0.0.1:${(site.address() as { port: number }).port}/`;

  const app = await electron.launch({
    executablePath: electronPath,
    args: [".", "--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--disable-features=WebRtcHideLocalIpsWithMdns"],
    cwd: join(__dirname, "../apps/desktop"),
    env: { ...process.env, AH_USER_DATA: mkdtempSync(join(tmpdir(), "ah-desktop-")), AH_LAN_IPS: "127.0.0.1" },
  });
  const host = await app.firstWindow();
  await host.setViewportSize?.({ width: 1360, height: 860 }).catch(() => {});

  // First launch: setup wizard (skip), then create a room hosted on this computer.
  await expect(host.getByTestId("setup")).toBeVisible({ timeout: 15_000 });
  if (shots) {
    await host.waitForTimeout(1200);
    await host.screenshot({ path: `${shots}/desktop-setup.png` });
  }
  await host.getByRole("button", { name: "Skip setup" }).click();
  await expect(host.getByText("Online")).toBeVisible();
  await host.getByLabel("Room name").fill("Desktop night");
  await host.getByRole("button", { name: "Create room" }).click();
  await host.waitForURL(/\/r\//);
  const roomId = host.url().match(/\/r\/([\w-]+)/)![1]!;
  await host.getByPlaceholder("How friends see you").fill("Host");
  await host.getByRole("button", { name: "Turn camera on" }).click();
  await expect(host.locator("video").first()).toHaveJSProperty("readyState", 4, { timeout: 10_000 });
  await host.getByRole("button", { name: "Join room" }).click();
  await expect(host.getByTestId("dock")).toBeVisible({ timeout: 15_000 });

  // The invite card only offers links friends can reach: here the LAN https link + app deep link.
  await host.getByTestId("people").click();
  await expect(host.getByTestId("invite-card")).toBeVisible();
  await expect(host.getByTestId("copy-lan")).toBeVisible();
  await expect(host.getByTestId("copy-app")).toBeVisible();
  const info = await host.evaluate(() => (window as any).afterhoursDesktop.info());
  expect(info.lanUrls[0]).toMatch(/^https:\/\/127\.0\.0\.1:\d+$/);
  expect(info.lanFingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  if (shots) await host.screenshot({ path: `${shots}/desktop-invite.png` });

  // A friend's phone/laptop browser on the same network opens the LAN link (one-time certificate warning accepted).
  const guestCtx = await browser.newContext({ ignoreHTTPSErrors: true });
  const guest = await guestCtx.newPage();
  await guest.goto(`${info.lanUrls[0]}/r/${roomId}`);
  await guest.getByPlaceholder("How friends see you").fill("Friend");
  await guest.getByRole("button", { name: "Turn camera on" }).click();
  await expect(guest.locator("video").first()).toHaveJSProperty("readyState", 4, { timeout: 10_000 });
  await guest.getByRole("button", { name: "Join room" }).click();
  await expect(guest.getByTestId("dock")).toBeVisible({ timeout: 15_000 });
  for (const p of [host, guest])
    await expect
      .poll(() => p.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="tile-camera-remote"] video')?.videoWidth ?? 0), { timeout: 25_000 })
      .toBeGreaterThan(0)
      .catch(async (e) => {
        for (const [n, q] of [["host", host], ["guest", guest]] as const)
          console.log("DBG", n, JSON.stringify(await q.evaluate(() => { const s = (window as any).__ahSession; return { links: s.state.links, cam: s.state.cam, peers: Object.values(s.state.peers).map((p: any) => [p.name, p.cam, p.streams]), remote: Object.keys(s.state.remote), log: s.mesh.log.slice(-25).join(" | "), ice: [...s.mesh.links.values()].map((l: any) => l.pc.iceConnectionState + "/" + l.pc.iceGatheringState) }; })));
        throw e;
      });

  // Shared browser: the host opens a website; the friend sees it live.
  await host.getByTestId("queue").click();
  await host.getByTestId("browser-url").fill(siteUrl);
  await host.getByTestId("browser-open").click();
  await expect
    .poll(() => guest.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="tile-screen-remote"] video')?.videoWidth ?? 0), { timeout: 25_000 })
    .toBeGreaterThan(0);

  // Host lets friends control it; the friend clicks inside the picture and the real page reacts.
  await host.getByRole("switch", { name: /Let friends control/ }).click();
  await expect(guest.getByTestId("remote-control")).toBeVisible({ timeout: 10_000 });
  const box = (await guest.getByTestId("remote-control").boundingBox())!;
  await guest.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getTitle()).join("|")), { timeout: 10_000 })
    .toContain("clicks 1");
  if (shots) {
    await guest.waitForTimeout(1500);
    await guest.screenshot({ path: `${shots}/desktop-shared-browser-guest.png` });
  }

  // Host quits AfterHours: the friend is told, not left hanging.
  await app.evaluate(({ app }) => app.quit());
  await expect(guest.getByRole("heading", { name: "The host closed AfterHours" })).toBeVisible({ timeout: 15_000 });
  site.close();
});

test("shared browser sends the real page picture (no fake capture devices)", async ({ browser }) => {
  test.setTimeout(120_000);
  const site = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<!doctype html><title>red page</title><body style="margin:0;background:rgb(220,30,40);height:100vh"></body>`);
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", () => r()));
  const siteUrl = `http://127.0.0.1:${(site.address() as { port: number }).port}/`;
  const app = await electron.launch({
    executablePath: electronPath,
    args: [".", "--no-sandbox", "--disable-features=WebRtcHideLocalIpsWithMdns"],
    cwd: join(__dirname, "../apps/desktop"),
    env: { ...process.env, AH_USER_DATA: mkdtempSync(join(tmpdir(), "ah-desktop-")), AH_LAN_IPS: "127.0.0.1" },
  });
  const host = await app.firstWindow();
  await host.getByRole("button", { name: "Skip setup" }).click({ timeout: 15_000 });
  await host.getByLabel("Room name").fill("Real capture");
  await host.getByRole("button", { name: "Create room" }).click();
  await host.waitForURL(/\/r\//);
  const roomId = host.url().match(/\/r\/([\w-]+)/)![1]!;
  await host.getByPlaceholder("How friends see you").fill("Host");
  await host.getByRole("button", { name: "Join room" }).click();
  await expect(host.getByTestId("dock")).toBeVisible({ timeout: 15_000 });
  const info = await host.evaluate(() => (window as any).afterhoursDesktop.info());

  const guest = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  await guest.goto(`${info.lanUrls[0]}/r/${roomId}`);
  await guest.getByPlaceholder("How friends see you").fill("Friend");
  await guest.getByRole("button", { name: "Join room" }).click();
  await expect(guest.getByTestId("dock")).toBeVisible({ timeout: 15_000 });

  await host.getByTestId("queue").click();
  await host.getByTestId("browser-url").fill(siteUrl);
  await host.getByTestId("browser-open").click();

  // Sample the centre pixel of the friend's received video: it must be the page's red.
  await expect
    .poll(
      () =>
        guest.evaluate(() => {
          const v = document.querySelector<HTMLVideoElement>('[data-testid="tile-screen-remote"] video');
          if (!v?.videoWidth) return "none";
          const c = document.createElement("canvas");
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const g = c.getContext("2d")!;
          g.drawImage(v, 0, 0);
          const [r, gg, b] = g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
          return `${r},${gg},${b}`;
        }),
      { timeout: 30_000 },
    )
    .toMatch(/^(2[0-4]\d|19\d),([0-5]?\d),([0-6]?\d)$/);
  if (shots) await guest.screenshot({ path: `${shots}/desktop-real-capture.png` });
  await app.evaluate(({ app }) => app.quit());
  site.close();
});

test("desktop app: a film folder is read without a server or a prompt, and is still there after a restart", async () => {
  const data = mkdtempSync(join(tmpdir(), "ah-desktop-"));
  const launch = () =>
    electron.launch({
      executablePath: electronPath,
      args: [".", "--no-sandbox"],
      cwd: join(__dirname, "../apps/desktop"),
      env: { ...process.env, AH_USER_DATA: data, AH_LAN_IPS: "127.0.0.1" },
    });
  const clip = readFileSync(join(__dirname, "fixtures/clip.webm")).toString("base64");
  let app = await launch();
  let page = await app.firstWindow();
  await page.getByRole("button", { name: "Skip setup" }).click({ timeout: 15_000 });
  await page.getByTestId("open-library").click();
  await expect(page.getByTestId("library-empty")).toBeVisible();
  await page.evaluate(async (b64) => {
    const films = await (await navigator.storage.getDirectory()).getDirectoryHandle("Films", { create: true });
    const w = await (await films.getFileHandle("Night.Train.2022.webm", { create: true })).createWritable();
    await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    await w.close();
    (window as any).showDirectoryPicker = async () => films;
  }, clip);
  await page.getByRole("button", { name: "Choose a folder" }).click();
  await expect(page.locator('[data-testid="film-card"] img')).toHaveCount(1, { timeout: 30_000 });
  await app.evaluate(({ app }) => app.quit()).catch(() => {});
  await app.close().catch(() => {});

  app = await launch();
  page = await app.firstWindow();
  await page.getByTestId("open-library").click({ timeout: 15_000 });
  await page.getByTestId("hero-play").click();
  const v = page.locator('[data-testid="film-player"] video').first();
  await expect.poll(() => v.evaluate((x: HTMLVideoElement) => x.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.3);
  await app.close();
});
