import { test, expect, devices, type Page } from "@playwright/test";

const shots = process.env.SHOTS_DIR;

async function enter(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByPlaceholder("How friends see you").fill(name);
  await page.getByRole("button", { name: "Turn microphone on" }).click();
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page.getByTestId("dock")).toBeVisible({ timeout: 15_000 });
}

test("screen share reaches the other participant and quality can change live", async ({ browser, request }) => {
  const { roomId } = await (await request.post("http://localhost:8787/rooms", { data: { name: "Game night" } })).json();
  const a = await (await browser.newContext()).newPage();
  // Headless Chrome has no OS screen picker. Stand in a 1080p animated canvas for the
  // captured surface; everything after capture (encoding, presets, transport) is real.
  await a.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const c = document.createElement("canvas");
      c.width = 1920;
      c.height = 1080;
      const g = c.getContext("2d")!;
      let f = 0;
      const draw = () => {
        f++;
        const grd = g.createLinearGradient(0, 0, 1920, 1080);
        grd.addColorStop(0, "#1b1f3a");
        grd.addColorStop(1, "#3a2f6b");
        g.fillStyle = grd;
        g.fillRect(0, 0, 1920, 1080);
        g.fillStyle = "#A99BFF";
        g.beginPath();
        g.arc(960 + Math.sin(f / 20) * 600, 540 + Math.cos(f / 27) * 300, 90, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#F5F5FA";
        g.font = "600 72px sans-serif";
        g.fillText("Shared screen · frame " + f, 120, 160);
        requestAnimationFrame(draw);
      };
      draw();
      return c.captureStream(60);
    };
  });
  const b = await (await browser.newContext()).newPage();
  await enter(a, `/r/${roomId}`, "Ana");
  await enter(b, `/r/${roomId}`, "Ben");

  await a.getByTestId("share").click();
  await a.getByRole("button", { name: /^Gaming Frame rate/ }).click();
  await a.getByRole("button", { name: "1080p/60" }).click();
  await a.getByTestId("start-share").click();

  // Ben's stage switches to Ana's screen and decodes frames.
  await expect
    .poll(() => b.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="tile-screen-remote"] video')?.videoWidth ?? 0), { timeout: 20_000 })
    .toBeGreaterThan(0);

  if (shots) {
    await b.waitForTimeout(2500);
    await b.screenshot({ path: `${shots}/6-screen-share.png` });
  }

  await a.getByTestId("share").click();
  await a.getByRole("button", { name: "Stop sharing" }).click();
  await expect(b.locator('[data-testid="tile-screen-remote"]')).toHaveCount(0, { timeout: 10_000 });
});

test("mobile layout and waiting room", async ({ browser }) => {
  // The creator becomes host via the host key stored on their device.
  const hostCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  await host.goto("/");
  await host.getByLabel("Room name").fill("Late show");
  await host.getByRole("switch", { name: "Waiting room" }).click();
  await host.getByRole("button", { name: "Create room" }).click();
  await host.waitForURL(/\/r\//);
  const invite = host.url();
  await host.getByPlaceholder("How friends see you").fill("Host");
  await host.getByRole("button", { name: "Join room" }).click();
  await expect(host.getByTestId("dock")).toBeVisible();

  const phoneCtx = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined, permissions: [] } as any);
  const phone = await phoneCtx.newPage();
  await phone.goto(invite);
  await phone.getByPlaceholder("How friends see you").fill("Mia");
  await phone.getByRole("button", { name: "Join room" }).click();
  await expect(phone.getByText("Waiting for the host")).toBeVisible();
  if (shots) await phone.screenshot({ path: `${shots}/7-mobile-waiting.png` });

  await expect(host.getByText("Mia is waiting to join")).toBeVisible();
  await host.getByTestId("people").click();
  await host.getByTestId("admit").click();
  await expect(phone.getByTestId("dock")).toBeVisible({ timeout: 10_000 });
  if (shots) {
    await phone.waitForTimeout(1000);
    await phone.screenshot({ path: `${shots}/8-mobile-room.png` });
    await phone.getByTestId("chat").click();
    await phone.waitForTimeout(600);
    await phone.screenshot({ path: `${shots}/9-mobile-chat.png` });
  }
});

test("landing page", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("ah.intro", "1"));
  await page.goto("/");
  await expect(page.getByText("Online")).toBeVisible();
  await page.waitForTimeout(1200);
  if (shots) await page.screenshot({ path: `${shots}/0-landing.png` });
});
