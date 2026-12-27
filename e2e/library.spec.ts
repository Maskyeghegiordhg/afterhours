import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const clip = join(__dirname, "fixtures/clip.webm");
const shots = process.env.SHOTS_DIR;
const SRT = "1\n00:00:00,100 --> 00:00:29,000\n<i>Hello from the subtitles</i>\n";

/**
 * The folder dialog belongs to the operating system, so tests answer it with a folder from the
 * browser's private file system: real handles, real files, real persistence.
 */
async function fakeFolder(page: Page) {
  await page.route("**/__clip", (r) => r.fulfill({ body: readFileSync(clip), contentType: "video/webm" }));
  await page.evaluate(async (srt) => {
    const blob = await (await fetch("/__clip")).blob();
    const root = await navigator.storage.getDirectory();
    const films = await root.getDirectoryHandle("Films", { create: true });
    const show = await films.getDirectoryHandle("Harbour", { create: true });
    const put = async (d: FileSystemDirectoryHandle, n: string, b: Blob | string) => {
      const w = await (await d.getFileHandle(n, { create: true })).createWritable();
      await w.write(b);
      await w.close();
    };
    await put(films, "The.Long.Dusk.2021.1080p.webm", blob);
    await put(films, "The.Long.Dusk.2021.1080p.en.srt", srt);
    await put(films, "Broken.2020.mkv", "not a film");
    await put(films, "notes.txt", "ignore me");
    await put(show, "Harbour.S01E02.Two.webm", blob);
    await put(show, "Harbour.S01E01.One.webm", blob);
    (window as any).showDirectoryPicker = async () => films;
  }, SRT);
}

test("library: add a folder, posters, search, play, subtitles, resume after reload", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("open-library").click();
  await expect(page.getByTestId("library-empty")).toBeVisible();
  await fakeFolder(page);
  await page.getByRole("button", { name: "Choose a folder" }).click();
  await expect(page.getByText("Added 4 films.")).toBeVisible();
  await expect(page.getByTestId("film-card")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "Harbour", exact: true }).last()).toBeVisible();
  await expect(page.getByText("Format not supported here")).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('[data-testid="film-card"] img')).toHaveCount(3, { timeout: 40_000 });

  await page.getByLabel("Search my films").fill("dusk");
  await expect(page.getByTestId("film-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Play The Long Dusk" }).click();
  const player = page.getByTestId("film-player");
  const video = player.locator("video").first();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.3);
  await expect(page.getByTestId("subtitle")).toHaveText("Hello from the subtitles");
  await page.keyboard.press("c");
  await expect(page.getByTestId("subtitle")).toHaveCount(0);

  // Hovering the timeline shows that moment of the film.
  await page.mouse.move(500, 300);
  const bar = (await page.getByTestId("film-timeline").boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await expect(page.getByTestId("film-preview")).toBeVisible();
  await expect.poll(() => page.locator('[data-testid="film-preview"] video').evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBe(15);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(14);

  // Boost past 100% goes through the audio engine without stopping playback.
  await page.keyboard.press("ArrowUp");
  await expect(player.getByText("110%")).toBeVisible();
  await page.keyboard.press(" ");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(player).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId("hero-play")).toContainText("Resume from 0:1");
  await page.getByTestId("hero-play").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(14);
});

/** Average colour of a spot on the 3D canvas, from a screenshot so it covers what is really drawn. */
async function canvasIsLit(page: Page) {
  const png = await page.locator('[data-testid="theatre-3d"] canvas').screenshot();
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "image/png" })).catch(() => null);
    if (!img) return -1;
    const c = new OffscreenCanvas(16, 9);
    const x = c.getContext("2d")!;
    x.drawImage(img, 0, 0, 16, 9);
    const d = x.getImageData(0, 0, 16, 9).data;
    return Math.max(...d.filter((_, i) => i % 4 !== 3)) - Math.min(...d.filter((_, i) => i % 4 !== 3));
  }, png.toString("base64"));
}

test("watch party from the library: friend gets the picture, both can sit in the 3D cinema", async ({ browser }) => {
  test.setTimeout(150_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await a.goto("/library");
  await a.getByTestId("pick-files").setInputFiles(clip);
  await a.getByRole("button", { name: "Watch clip with friends" }).click();
  await a.getByRole("button", { name: /Stream it from this device/ }).click();
  await a.waitForURL(/\/r\//);
  for (const [p, n] of [[a, "Ana"], [b, "Ben"]] as const) {
    if (p === b) await b.goto(a.url());
    await p.getByPlaceholder("How friends see you").fill(n);
    await p.getByRole("button", { name: "Join room" }).click();
    await expect(p.getByTestId("dock")).toBeVisible({ timeout: 15_000 });
  }
  // The film waits for the host, then stops for good (sound included) when the share is stopped.
  await a.getByTestId("stream-start").click();
  const remote = b.locator('[data-testid="tile-screen-remote"] video');
  await expect.poll(() => remote.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 40_000 }).toBeGreaterThan(0);
  await b.getByTestId("room-hall").click();
  await expect(b.locator('[data-testid="theatre-3d"] canvas')).toBeVisible();
  await expect.poll(() => canvasIsLit(b), { timeout: 40_000 }).toBeGreaterThan(80);
  if (shots) {
    await b.waitForTimeout(4000);
    await b.screenshot({ path: `${shots}/room-3d.png` });
  }
  await b.getByTestId("room-hall").click();
  await expect(b.getByTestId("theatre-3d")).toHaveCount(0);
  await a.evaluate(() => (window as any).__ahSession.stopScreen());
  await expect(remote).toHaveCount(0);
});
