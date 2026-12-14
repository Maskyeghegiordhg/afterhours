import { test, expect, type Page } from "@playwright/test";

/** Self-hosted mode: the room server serves the app; no Vercel, no build-time server address. */
async function join(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByPlaceholder("How friends see you").fill(name);
  await page.getByRole("button", { name: "Turn camera on" }).click();
  await expect(page.locator("video").first()).toHaveJSProperty("readyState", 4, { timeout: 10_000 });
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page.getByTestId("dock")).toBeVisible({ timeout: 15_000 });
}

test("one server process: create, join by room code, see each other", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await a.goto("/");
  await expect(a.getByText("Online")).toBeVisible();
  expect(await a.evaluate(() => (window as any).__AH_CONFIG__?.mode)).toBe("server");
  await a.getByLabel("Room name").fill("Self-hosted night");
  await a.getByRole("button", { name: "Create room" }).click();
  await a.waitForURL(/\/r\//);
  const roomUrl = a.url();
  await join(a, roomUrl, "Ana");

  // Room code + reachable link in the invite card
  await a.getByTestId("people").click();
  const code = (await a.getByTestId("room-code").textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{3}-[A-Z2-9]{3}$/);

  // Ben joins by typing the code on the home page
  await b.goto("/");
  await b.getByLabel("Invite link").fill(code.toLowerCase().replace("-", " "));
  await b.getByRole("button", { name: "Join", exact: true }).click();
  await b.waitForURL(roomUrl.replace(/\/$/, ""));
  await b.getByPlaceholder("How friends see you").fill("Ben");
  await b.getByRole("button", { name: "Turn camera on" }).click();
  await expect(b.locator("video").first()).toHaveJSProperty("readyState", 4, { timeout: 10_000 });
  await b.getByRole("button", { name: "Join room" }).click();
  await expect(b.getByTestId("dock")).toBeVisible({ timeout: 15_000 });

  for (const p of [a, b]) await expectRemoteVideo(p);

  // /j/CODE short links redirect to the room; unknown codes go home with a notice.
  const c = await (await browser.newContext()).newPage();
  await c.goto(`/j/${code}`);
  await expect(c).toHaveURL(/\/r\//);
  await c.goto(`/j/ZZZ-ZZZ`);
  await expect(c.getByText("didn't match a room")).toBeVisible();
});

/** Wait until a remote camera tile actually renders decoded frames. */
async function expectRemoteVideo(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const v = document.querySelector<HTMLVideoElement>('[data-testid="tile-camera-remote"] video');
          return v ? v.videoWidth : 0;
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0)
    .catch(async (e) => {
      const dbg = await page.evaluate(() => {
        const s = (window as any).__ahSession;
        const st = s.state;
        return {
          links: st.links,
          events: s.debug,
          rtc: s.mesh.log.join(" | "),
          peers: Object.values(st.peers).map((p: any) => ({ id: p.id, cam: p.cam, streams: p.streams })),
          remote: Object.fromEntries(Object.entries(st.remote).map(([k, v]: any) => [k, Object.values(v).map((m: any) => ({ id: m.id, tracks: m.getTracks().map((t: any) => `${t.kind}:${t.readyState}:${t.muted}`) }))])),
          pcs: [...s.mesh.links.values()].map((l: any) => ({ sig: l.pc.signalingState, ice: l.pc.iceConnectionState, tr: l.pc.getTransceivers().map((t: any) => `${t.mid}:${t.direction}:${t.currentDirection}:${t.receiver.track?.kind}`) })),
        };
      });
      console.log("DEBUG", JSON.stringify(dbg, null, 1));
      for (const other of page.context().browser()!.contexts().flatMap((c) => c.pages())) {
        if (other === page) continue;
        console.log("OTHER", await other.evaluate(() => { const s = (window as any).__ahSession; return s ? s.mesh.log.join(" | ") + " ICE=" + [...s.mesh.links.values()].map((l: any) => l.pc.iceConnectionState + "/" + l.pc.signalingState) : "none"; }).catch(() => "err"));
      }
      throw e;
    });
}
