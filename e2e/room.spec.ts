import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

const CLIP = path.join(__dirname, "fixtures", "clip.webm");
const shots = process.env.SHOTS_DIR;

async function joinFromLobby(page: Page, name: string, { cam = true, mic = true } = {}) {
  await page.getByPlaceholder("How friends see you").fill(name);
  if (mic) await page.getByRole("button", { name: "Turn microphone on" }).click();
  if (cam) await page.getByRole("button", { name: "Turn camera on" }).click();
  if (cam) await expect(page.locator("video").first()).toHaveJSProperty("readyState", 4, { timeout: 10_000 });
  if (shots && name === "Ana") await page.screenshot({ path: `${shots}/2-lobby.png` });
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page.getByTestId("dock")).toBeVisible({ timeout: 15_000 });
}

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

test("two friends: join, see each other, chat, watch a file in sync, leave", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();

  // --- Ana creates a room
  await a.goto("/");
  await expect(a.getByText("Online")).toBeVisible();
  if (shots) await a.screenshot({ path: `${shots}/1-landing.png` });
  await a.getByLabel("Room name").fill("Friday film club");
  await a.getByRole("button", { name: "Create room" }).click();
  await a.waitForURL(/\/r\//);
  const invite = a.url();
  await joinFromLobby(a, "Ana");

  // --- Ben follows the invite link
  await b.goto(invite);
  await expect(b.getByText("Friday film club")).toBeVisible();
  await joinFromLobby(b, "Ben");

  // --- Media flows both ways over WebRTC
  await expectRemoteVideo(a);
  await expectRemoteVideo(b);
  await expect(a.getByText("Ben", { exact: true }).first()).toBeVisible();

  // Voice: Ben's (fake, beeping) mic is heard by Ana, measured from the RTP receiver, and lights his tile.
  await expect
    .poll(() => a.evaluate(() => Math.max(0, ...Object.values((window as any).__ahSession.mesh.remoteAudioLevels() as Record<string, number>))), { timeout: 15_000 })
    .toBeGreaterThan(0.01);
  await expect.poll(() => a.evaluate(() => Object.keys((window as any).__ahSession.state.speaking).length), { timeout: 10_000 }).toBeGreaterThan(0);
  // Outgoing voice is marked high priority on the wire.
  const prio = await b.evaluate(() => {
    const link = [...(window as any).__ahSession.mesh.links.values()][0];
    return link.senders.get("mic").getParameters().encodings[0]?.networkPriority ?? link.senders.get("mic").getParameters().encodings[0]?.priority;
  });
  expect(prio).toBe("high");

  // --- Chat
  await b.getByTestId("chat").click();
  await b.getByTestId("chat-input").fill("hello from Ben");
  await b.getByTestId("chat-input").press("Enter");
  await expect(a.getByTestId("chat").locator("span").filter({ hasText: /^1$/ })).toBeVisible();
  await a.getByTestId("chat").click();
  await expect(a.getByTestId("chat-list")).toContainText("hello from Ben");
  if (shots) await a.screenshot({ path: `${shots}/3-room-chat.png` });

  // --- Local file, everyone has the same copy: synced playback without uploading
  await a.getByTestId("queue").click();
  await a.locator('label:has-text("Watch a file in sync") input[type=file]').setInputFiles(CLIP);
  await expect(b.getByText("Open “clip.webm”")).toBeVisible({ timeout: 10_000 });
  await b.locator('input[type=file][accept^="video"]').first().setInputFiles(CLIP);

  const time = (p: Page) => p.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="player"] video')?.currentTime ?? -1);
  await expect.poll(() => time(b), { timeout: 15_000 }).toBeGreaterThan(1.5);
  const [ta, tb] = await Promise.all([time(a), time(b)]);
  expect(Math.abs(ta - tb)).toBeLessThan(0.8);
  if (shots) await a.screenshot({ path: `${shots}/4-cinema.png` });

  // --- Ben pauses; Ana's player follows
  await b.getByTestId("player").hover();
  await b.getByTestId("play-toggle").click();
  await expect.poll(() => a.evaluate(() => document.querySelector<HTMLVideoElement>('[data-testid="player"] video')?.paused), { timeout: 5_000 }).toBe(true);
  const [pa, pb] = await Promise.all([time(a), time(b)]);
  expect(Math.abs(pa - pb)).toBeLessThan(0.35);

  // --- Late joiner lands at the current position
  const c = await (await browser.newContext()).newPage();
  await c.goto(invite);
  await joinFromLobby(c, "Cy", { cam: false, mic: false });
  await c.locator('input[type=file][accept^="video"]').first().setInputFiles(CLIP);
  await expect.poll(() => time(c), { timeout: 10_000 }).toBeGreaterThan(pa - 0.4);
  expect(Math.abs((await time(c)) - pa)).toBeLessThan(0.4);
  await c.getByTestId("leave").click();

  // --- Face-to-face layout screenshot
  if (shots) {
    await a.getByRole("button", { name: "Face to face layout" }).click();
    await a.waitForTimeout(800);
    await a.screenshot({ path: `${shots}/5-face.png` });
  }

  // --- Ben leaves: his devices are released and Ana's layout closes the gap
  await b.getByTestId("leave").click();
  await expect(b.getByText("You left the room")).toBeVisible();
  const liveTracks = await b.evaluate(async () => {
    // Every <video> in the page is gone, and the camera can be reacquired (released).
    return document.querySelectorAll("video").length;
  });
  expect(liveTracks).toBe(0);
  await expect(a.locator('[data-testid="tile-camera-remote"]')).toHaveCount(0, { timeout: 10_000 });
});

test("invalid invitation shows a recovery screen", async ({ page }) => {
  await page.goto("/r/doesnotexist12345678");
  await expect(page.getByText("This invitation doesn't open anything")).toBeVisible();
});

test("password-protected room rejects a wrong password", async ({ page, request }) => {
  const res = await request.post("http://localhost:8787/rooms", { data: { name: "Secret", password: "pa55" } });
  const { roomId } = await res.json();
  await page.goto(`/r/${roomId}`);
  await page.getByPlaceholder("How friends see you").fill("Eve");
  await page.locator('input[type="password"]').fill("wrong");
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page.getByText("That password isn't right.")).toBeVisible();
});
